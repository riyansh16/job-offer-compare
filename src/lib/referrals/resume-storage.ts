import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { ClientSecretCredential, DefaultAzureCredential, ManagedIdentityCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';

const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const STORAGE_TIMEOUT_MS = 15_000;
const OBJECT_KEY = /^resumes\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/;
let credential: DefaultAzureCredential | ManagedIdentityCredential | ClientSecretCredential | undefined;

function storage() {
  const account = process.env.REFERRAL_AZURE_STORAGE_ACCOUNT?.trim();
  const container = process.env.REFERRAL_AZURE_STORAGE_CONTAINER?.trim();
  if (!account || !/^[a-z0-9]{3,24}$/.test(account) || !container ||
    !/^[a-z0-9](?:[a-z0-9]|-(?!-)){1,61}[a-z0-9]$/.test(container)) {
    throw new Error('Private resume storage is not configured.');
  }
  if (!credential) {
    const mode = process.env.REFERRAL_AZURE_AUTH_MODE?.trim() || (process.env.NODE_ENV === 'production' ? '' : 'default');
    const clientId = process.env.REFERRAL_AZURE_CLIENT_ID?.trim();
    if (mode === 'managed-identity') {
      credential = clientId ? new ManagedIdentityCredential(clientId) : new ManagedIdentityCredential();
    } else if (mode === 'service-principal') {
      const tenantId = process.env.REFERRAL_AZURE_TENANT_ID?.trim();
      const clientSecret = process.env.REFERRAL_AZURE_CLIENT_SECRET?.trim();
      if (!tenantId || !clientId || !clientSecret) throw new Error('Private resume storage is not configured.');
      credential = new ClientSecretCredential(tenantId, clientId, clientSecret);
    } else if (mode === 'default' && process.env.NODE_ENV !== 'production') {
      credential = new DefaultAzureCredential();
    } else {
      throw new Error('Private resume storage is not configured.');
    }
  }
  return new BlobServiceClient(`https://${account}.blob.core.windows.net`, credential, {
    retryOptions: { maxTries: 2 },
  }).getContainerClient(container);
}

function validateKey(key: string) {
  if (!OBJECT_KEY.test(key)) throw new Error('Invalid resume storage key.');
}

export function createResumeObjectKey(): string {
  return `resumes/${randomUUID()}.pdf`;
}

export async function uploadResume(key: string, buffer: Buffer): Promise<void> {
  validateKey(key);
  if (buffer.length > MAX_RESUME_BYTES || !buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw new Error('Invalid resume PDF.');
  }
  await storage().getBlockBlobClient(key).uploadData(buffer, {
    blobHTTPHeaders: { blobContentType: 'application/pdf', blobCacheControl: 'no-store' },
    conditions: { ifNoneMatch: '*' },
    abortSignal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });
}

export async function downloadResume(key: string): Promise<Buffer> {
  validateKey(key);
  const response = await storage().getBlobClient(key).download(0, undefined, {
    abortSignal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });
  const body = response.readableStreamBody;
  if (!(body instanceof Readable)) {
    throw new Error('Resume could not be read.');
  }
  if (response.contentLength != null && response.contentLength > MAX_RESUME_BYTES) {
    body.destroy();
    throw new Error('Resume is too large.');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of body) {
    const bytes = Buffer.from(chunk);
    length += bytes.length;
    if (length > MAX_RESUME_BYTES) {
      body.destroy();
      throw new Error('Resume is too large.');
    }
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

export async function deleteResume(key: string): Promise<void> {
  validateKey(key);
  await storage().getBlobClient(key).deleteIfExists({
    deleteSnapshots: 'include',
    abortSignal: AbortSignal.timeout(STORAGE_TIMEOUT_MS),
  });
}
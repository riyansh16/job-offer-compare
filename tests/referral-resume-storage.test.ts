import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ upload: vi.fn(), download: vi.fn(), remove: vi.fn(), container: vi.fn(), blob: vi.fn(), blockBlob: vi.fn(), service: vi.fn(), defaultCredential: vi.fn(), managedIdentity: vi.fn(), servicePrincipal: vi.fn() }));
vi.mock('@azure/identity', () => ({
  DefaultAzureCredential: class { constructor() { mocks.defaultCredential(); } },
  ManagedIdentityCredential: class { constructor(...args: unknown[]) { mocks.managedIdentity(...args); } },
  ClientSecretCredential: class { constructor(...args: unknown[]) { mocks.servicePrincipal(...args); } },
}));
vi.mock('@azure/storage-blob', () => ({ BlobServiceClient: class {
  constructor(...args: unknown[]) { mocks.service(...args); }
  getContainerClient = mocks.container;
} }));

import { createResumeObjectKey, deleteResume, downloadResume, uploadResume } from '../src/lib/referrals/resume-storage';

describe('private resume storage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_AZURE_STORAGE_ACCOUNT', 'testaccount');
    vi.stubEnv('REFERRAL_AZURE_STORAGE_CONTAINER', 'private-resumes');
    mocks.container.mockReturnValue({ getBlobClient: mocks.blob, getBlockBlobClient: mocks.blockBlob });
    mocks.blob.mockReturnValue({ download: mocks.download, deleteIfExists: mocks.remove });
    mocks.blockBlob.mockReturnValue({ uploadData: mocks.upload });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('creates opaque keys and uploads without public access settings', async () => {
    const key = createResumeObjectKey();
    const buffer = Buffer.from('%PDF-example');
    mocks.upload.mockResolvedValue({});
    await uploadResume(key, buffer);
    expect(key).toMatch(/^resumes\/[0-9a-f-]+\.pdf$/);
    expect(mocks.container).toHaveBeenCalledWith('private-resumes');
    expect(mocks.blockBlob).toHaveBeenCalledWith(key);
    expect(mocks.upload).toHaveBeenCalledWith(buffer, {
      blobHTTPHeaders: { blobContentType: 'application/pdf', blobCacheControl: 'no-store' },
      conditions: { ifNoneMatch: '*' }, abortSignal: expect.any(AbortSignal),
    });
  });

  it('rejects invalid keys and non-PDF content before storage access', async () => {
    await expect(uploadResume('../other', Buffer.from('%PDF-test'))).rejects.toThrow();
    await expect(uploadResume(createResumeObjectKey(), Buffer.from('not pdf'))).rejects.toThrow();
    expect(mocks.container).not.toHaveBeenCalled();
  });

  it('downloads and deletes using the private object key', async () => {
    const key = createResumeObjectKey();
    mocks.download.mockResolvedValue({ readableStreamBody: Readable.from([Buffer.from('%PDF-test')]), contentLength: 9 });
    mocks.remove.mockResolvedValue({ succeeded: true });
    expect((await downloadResume(key)).toString()).toBe('%PDF-test');
    await deleteResume(key);
    expect(mocks.blob).toHaveBeenCalledWith(key);
    expect(mocks.remove).toHaveBeenCalledWith({ deleteSnapshots: 'include', abortSignal: expect.any(AbortSignal) });
  });

  it('fails closed when storage is unconfigured or an object is oversized', async () => {
    const key = createResumeObjectKey();
    vi.stubEnv('REFERRAL_AZURE_STORAGE_ACCOUNT', '');
    await expect(deleteResume(key)).rejects.toThrow('not configured');
    vi.stubEnv('REFERRAL_AZURE_STORAGE_ACCOUNT', 'testaccount');
    const oversized = Readable.from([Buffer.alloc(10 * 1024 * 1024 + 1)]);
    mocks.download.mockResolvedValue({ readableStreamBody: oversized });
    await expect(downloadResume(key)).rejects.toThrow('too large');
  });

  it('closes an oversized download before reading it', async () => {
    const body = Readable.from([Buffer.from('data')]);
    mocks.download.mockResolvedValue({ readableStreamBody: body, contentLength: 10 * 1024 * 1024 + 1 });
    await expect(downloadResume(createResumeObjectKey())).rejects.toThrow('too large');
    expect(body.destroyed).toBe(true);
  });

  it('requires an explicit production authentication mode', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('REFERRAL_AZURE_AUTH_MODE', '');
    const isolated = await import('../src/lib/referrals/resume-storage');
    await expect(isolated.deleteResume(isolated.createResumeObjectKey())).rejects.toThrow('not configured');
    expect(mocks.service).not.toHaveBeenCalled();
  });

  it('uses and reuses an explicitly configured service principal', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('REFERRAL_AZURE_AUTH_MODE', 'service-principal');
    vi.stubEnv('REFERRAL_AZURE_TENANT_ID', 'tenant-id');
    vi.stubEnv('REFERRAL_AZURE_CLIENT_ID', 'client-id');
    vi.stubEnv('REFERRAL_AZURE_CLIENT_SECRET', 'test-secret');
    mocks.remove.mockResolvedValue({ succeeded: true });
    const isolated = await import('../src/lib/referrals/resume-storage');
    const key = isolated.createResumeObjectKey();
    await isolated.deleteResume(key);
    await isolated.deleteResume(key);
    expect(mocks.servicePrincipal).toHaveBeenCalledOnce();
    expect(mocks.servicePrincipal).toHaveBeenCalledWith('tenant-id', 'client-id', 'test-secret');
    expect(mocks.service.mock.calls[0][0]).toBe('https://testaccount.blob.core.windows.net');
    expect(mocks.defaultCredential).not.toHaveBeenCalled();
  });

  it('fails closed when the service principal secret is missing', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('REFERRAL_AZURE_AUTH_MODE', 'service-principal');
    vi.stubEnv('REFERRAL_AZURE_TENANT_ID', 'tenant-id');
    vi.stubEnv('REFERRAL_AZURE_CLIENT_ID', 'client-id');
    vi.stubEnv('REFERRAL_AZURE_CLIENT_SECRET', '');
    const isolated = await import('../src/lib/referrals/resume-storage');
    await expect(isolated.deleteResume(isolated.createResumeObjectKey())).rejects.toThrow('not configured');
    expect(mocks.servicePrincipal).not.toHaveBeenCalled();
  });
});
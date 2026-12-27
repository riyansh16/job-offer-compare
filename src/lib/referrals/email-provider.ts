import {
  ClientSecretCredential,
  DefaultAzureCredential,
  ManagedIdentityCredential,
} from '@azure/identity';
import { EmailClient, KnownEmailSendStatus } from '@azure/communication-email';

export type ReferralNotificationEmail = {
  recipient: string;
  companyName: string;
  inboxUrl: string;
};

export type ProviderApplicationReviewEmail = {
  recipient: string;
  companyName: string;
  reviewUrl: string;
};

export type CandidateReferredEmail = {
  recipient: string;
  companyName: string;
  jobUrl: string;
  referralsUrl: string;
};

export interface ReferralEmailProvider {
  sendNotification(email: ReferralNotificationEmail): Promise<void>;
}

export class ReferralEmailDeliveryError extends Error {
  constructor(readonly code: string) {
    super('Referral notification email could not be sent.');
    this.name = 'ReferralEmailDeliveryError';
  }
}

function emailConfig() {
  const endpoint = process.env.REFERRAL_ACS_ENDPOINT?.trim();
  const senderAddress = process.env.REFERRAL_ACS_SENDER_ADDRESS?.trim();
  if (!endpoint || !senderAddress) throw new Error('Referral email is not configured.');

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    throw new Error('Referral email is not configured.');
  }
  if (endpointUrl.protocol !== 'https:' || !endpointUrl.hostname.endsWith('.communication.azure.com') ||
      endpointUrl.username || endpointUrl.password || endpointUrl.search || endpointUrl.hash ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderAddress)) {
    throw new Error('Referral email is not configured.');
  }
  return { endpoint: endpointUrl.origin, senderAddress };
}

function credential() {
  const mode = process.env.REFERRAL_AZURE_AUTH_MODE?.trim() ||
    (process.env.NODE_ENV === 'production' ? '' : 'default');
  const clientId = process.env.REFERRAL_AZURE_CLIENT_ID?.trim();
  if (mode === 'managed-identity') {
    return clientId ? new ManagedIdentityCredential(clientId) : new ManagedIdentityCredential();
  }
  if (mode === 'service-principal') {
    const tenantId = process.env.REFERRAL_AZURE_TENANT_ID?.trim();
    const clientSecret = process.env.REFERRAL_AZURE_CLIENT_SECRET?.trim();
    if (!tenantId || !clientId || !clientSecret) throw new Error('Referral email authentication is not configured.');
    return new ClientSecretCredential(tenantId, clientId, clientSecret);
  }
  if (mode === 'default' && process.env.NODE_ENV !== 'production') return new DefaultAzureCredential();
  throw new Error('Referral email authentication is not configured.');
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string') {
    return error.code.slice(0, 100);
  }
  return 'EmailSendFailed';
}

function createEmailTransport() {
  if (process.env.REFERRAL_EMAIL_PROVIDER?.trim() !== 'azure-communication-services') {
    throw new Error('Referral email provider is not configured.');
  }
  const { endpoint, senderAddress } = emailConfig();
  return { senderAddress, client: new EmailClient(endpoint, credential()) };
}

async function sendEmail(
  client: EmailClient,
  senderAddress: string,
  recipient: string,
  subject: string,
  plainText: string,
): Promise<void> {
  const message = {
    senderAddress,
    content: { subject, plainText },
    recipients: { to: [{ address: recipient }] },
  };

  try {
    const poller = await client.beginSend(message);
    const result = await poller.pollUntilDone();
    if (result.status !== KnownEmailSendStatus.Succeeded) {
      throw new ReferralEmailDeliveryError(result.error?.code ?? 'EmailSendFailed');
    }
  } catch (error) {
    if (error instanceof ReferralEmailDeliveryError) throw error;
    throw new ReferralEmailDeliveryError(errorCode(error));
  }
}

export function createReferralEmailProvider(): ReferralEmailProvider {
  const { senderAddress, client } = createEmailTransport();

  return {
    async sendNotification(email) {
      await sendEmail(
        client,
        senderAddress,
        email.recipient,
        `New referral opportunities for ${email.companyName}`,
        `New referral opportunities are available for ${email.companyName}. Sign in to OfferLens to review them: ${email.inboxUrl}\n\nCandidate information is only available after you sign in.`,
      );
    },
  };
}

export async function sendCandidateReferredEmail(email: CandidateReferredEmail): Promise<void> {
  const { senderAddress, client } = createEmailTransport();
  await sendEmail(
    client,
    senderAddress,
    email.recipient,
    `You have been referred at ${email.companyName}`,
    `A referrer at ${email.companyName} marked you as referred for this role: ${email.jobUrl}\n\nSee your referral requests on OfferLens: ${email.referralsUrl}`,
  );
}

export async function sendProviderApplicationReviewEmail(email: ProviderApplicationReviewEmail): Promise<void> {
  const { senderAddress, client } = createEmailTransport();
  await sendEmail(
    client,
    senderAddress,
    email.recipient,
    `New referral provider application for ${email.companyName}`,
    `A new application to offer referrals at ${email.companyName} is waiting for review. Review it in the OfferLens admin panel: ${email.reviewUrl}`,
  );
}
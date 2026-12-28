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
  providerName: string;
  companyName: string;
  jobUrl: string;
  referralsUrl: string;
};

export type ProviderApprovedEmail = {
  recipient: string;
  providerName: string;
  companyName: string;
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

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatEmailHtml(title: string, body: string, actionLabel: string, actionUrl: string, footnote: string): string {
  const safeTitle = escapeHtml(title);
  const safeBody = escapeHtml(body).replaceAll('\n', '<br />');
  const safeActionLabel = escapeHtml(actionLabel);
  const safeActionUrl = escapeHtml(actionUrl);
  const safeFootnote = escapeHtml(footnote);
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,sans-serif;color:#172033">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px">
      <tr><td style="padding:24px 32px;border-bottom:1px solid #e2e8f0;font-size:20px;font-weight:700;color:#2539a8">OfferLens</td></tr>
      <tr><td style="padding:32px">
        <h1 style="margin:0 0 16px;font-size:24px;line-height:32px;color:#172033">${safeTitle}</h1>
        <p style="margin:0 0 24px;font-size:16px;line-height:24px;color:#374151">${safeBody}</p>
        <table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="border-radius:6px;background:#4f46e5">
          <a href="${safeActionUrl}" style="display:inline-block;padding:12px 18px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none">${safeActionLabel}</a>
        </td></tr></table>
      </td></tr>
      <tr><td style="padding:20px 32px;border-top:1px solid #e2e8f0;font-size:13px;line-height:20px;color:#64748b">${safeFootnote}</td></tr>
    </table>
  </body>
</html>`;
}

async function sendEmail(
  client: EmailClient,
  senderAddress: string,
  recipient: string,
  subject: string,
  plainText: string,
  html: string,
): Promise<void> {
  const message = {
    senderAddress,
    content: { subject, plainText, html },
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
        `New referral requests for ${email.companyName} from OfferLens`,
        `A candidate submitted a likely-fit role at ${email.companyName}. Open OfferLens at ${email.inboxUrl} to review details and refer.`,
        formatEmailHtml(
          `New referral request at ${email.companyName}`,
          `A candidate submitted a likely-fit role at ${email.companyName}. Open OfferLens to review details and refer.`,
          'Open provider inbox',
          email.inboxUrl,
          'OfferLens only shows candidate information to approved providers. You can withdraw your approval or deactivate your provider account at any time.',
        ),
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
    `Your ${email.companyName} referral has been submitted via OfferLens`,
    `${email.providerName} at ${email.companyName}, from OfferLens, marked your referral as submitted.\n\nRole: ${email.jobUrl}\n\nView your referral requests in OfferLens: ${email.referralsUrl}\n\nThis status means the referrer submitted the referral. It does not guarantee an interview or offer.`,
    formatEmailHtml(
      `Referral submitted at ${email.companyName}`,
      `${email.providerName} at ${email.companyName}, from OfferLens, marked your referral as submitted.\n\nRole: ${email.jobUrl}`,
      'View my referrals',
      email.referralsUrl,
      'Being marked as referred does not guarantee an interview, hiring decision or offer.',
    ),
  );
}

export async function sendProviderApprovedEmail(email: ProviderApprovedEmail): Promise<void> {
  const { senderAddress, client } = createEmailTransport();
  await sendEmail(
    client,
    senderAddress,
    email.recipient,
    `Your referral provider application at ${email.companyName} was accepted via OfferLens`,
    `Hi ${email.providerName},\n\nYour application to offer referrals at ${email.companyName} was accepted via OfferLens. Open OfferLens at ${email.referralsUrl} to view requests for your company.`,
    formatEmailHtml(
      `Application accepted at ${email.companyName}`,
      `Hi ${email.providerName}, your application to offer referrals at ${email.companyName} was accepted via OfferLens.`,
      'Open OfferLens referrals',
      email.referralsUrl,
      'OfferLens provider applications are for employees or eligible representatives of the company listed in the application.',
    ),
  );
}

export async function sendProviderApplicationReviewEmail(email: ProviderApplicationReviewEmail): Promise<void> {
  const { senderAddress, client } = createEmailTransport();
  await sendEmail(
    client,
    senderAddress,
    email.recipient,
    `Review a new provider application at ${email.companyName}`,
    `A new application to offer referrals at ${email.companyName} is waiting for review.\n\nOpen the admin review panel: ${email.reviewUrl}`,
    formatEmailHtml(
      `New referral provider application`,
      `Someone applied to offer referrals at ${email.companyName}. The application is waiting for admin review.`,
      'Review application',
      email.reviewUrl,
      'This email is for OfferLens administrators. Do not forward it or share the review link.',
    ),
  );
}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  EmailClient: vi.fn(), beginSend: vi.fn(), pollUntilDone: vi.fn(),
  ClientSecretCredential: vi.fn(), DefaultAzureCredential: vi.fn(), ManagedIdentityCredential: vi.fn(),
}));

vi.mock('@azure/communication-email', () => ({
  EmailClient: mocks.EmailClient,
  KnownEmailSendStatus: { Succeeded: 'Succeeded' },
}));
vi.mock('@azure/identity', () => ({
  ClientSecretCredential: mocks.ClientSecretCredential,
  DefaultAzureCredential: mocks.DefaultAzureCredential,
  ManagedIdentityCredential: mocks.ManagedIdentityCredential,
}));

import {
  createReferralEmailProvider,
  sendCandidateReferredEmail,
  sendProviderApplicationReviewEmail,
  sendProviderApprovedEmail,
} from '@/lib/referrals/email-provider';

describe('referral email provider', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_ACS_ENDPOINT', 'https://offerlens.communication.azure.com');
    vi.stubEnv('REFERRAL_ACS_SENDER_ADDRESS', 'referrals@example.azurecomm.net');
    vi.stubEnv('REFERRAL_EMAIL_PROVIDER', 'azure-communication-services');
    vi.stubEnv('REFERRAL_AZURE_AUTH_MODE', 'service-principal');
    vi.stubEnv('REFERRAL_AZURE_TENANT_ID', 'tenant-id');
    vi.stubEnv('REFERRAL_AZURE_CLIENT_ID', 'client-id');
    vi.stubEnv('REFERRAL_AZURE_CLIENT_SECRET', 'client-secret');
    mocks.EmailClient.mockImplementation(function () {
      return { beginSend: mocks.beginSend };
    });
    mocks.beginSend.mockResolvedValue({ pollUntilDone: mocks.pollUntilDone });
    mocks.pollUntilDone.mockResolvedValue({ status: 'Succeeded' });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('sends a privacy-preserving provider inbox notification with Entra credentials', async () => {
    const provider = createReferralEmailProvider();
    await provider.sendNotification({
      recipient: 'provider@example.com',
      companyName: 'Example Co',
      inboxUrl: 'https://offerlens.in/referrals/providers/inbox',
    });

    expect(mocks.ClientSecretCredential).toHaveBeenCalledWith('tenant-id', 'client-id', 'client-secret');
    expect(mocks.EmailClient).toHaveBeenCalledWith('https://offerlens.communication.azure.com', expect.anything());
    const [message] = mocks.beginSend.mock.calls[0];
    expect(message.senderAddress).toBe('referrals@example.azurecomm.net');
    expect(message.recipients.to).toEqual([{ address: 'provider@example.com' }]);
    expect(message.content.subject).toBe('New referral requests for Example Co from OfferLens');
    expect(message.content.plainText).toContain('Open OfferLens');
    expect(message.content.plainText).toContain('https://offerlens.in/referrals/providers/inbox');
    expect(message.content.html).toContain('<h1');
    expect(message.content.html).toContain('Open provider inbox');
    expect(message.content.html).toContain('https://offerlens.in/referrals/providers/inbox');
    expect(message.content.plainText).not.toContain('resume');
    expect(mocks.pollUntilDone).toHaveBeenCalledOnce();
  });

  it('sends an admin review alert without applicant contact details', async () => {
    await sendProviderApplicationReviewEmail({
      recipient: 'admin@example.com',
      companyName: 'Example Co',
      reviewUrl: 'http://localhost:3000/admin/referral-providers',
    });

    const [message] = mocks.beginSend.mock.calls[0];
    expect(message.content.subject).toContain('Example Co');
    expect(message.content.subject).toContain('provider application');
    expect(message.content.plainText).toContain('http://localhost:3000/admin/referral-providers');
    expect(message.content.html).toContain('Review application');
    expect(message.content.plainText).not.toContain('Jane Doe');
    expect(message.recipients.to).toEqual([{ address: 'admin@example.com' }]);
  });

  it('sends a branded candidate referral confirmation', async () => {
    await sendCandidateReferredEmail({
      recipient: 'candidate@example.com',
      companyName: 'Example Co',
      jobUrl: 'https://example.com/job',
      referralsUrl: 'https://offerlens.in/referrals',
    });

    const [message] = mocks.beginSend.mock.calls[0];
    expect(message.recipients.to).toEqual([{ address: 'candidate@example.com' }]);
    expect(message.content.subject).toBe('Your Example Co referral has been submitted via OfferLens');
    expect(message.content.plainText).toContain('An approved Example Co referrer on OfferLens');
    expect(message.content.html).toContain('An approved Example Co referrer on OfferLens');
    expect(message.content.plainText).toContain('does not guarantee an interview or offer');
    expect(message.content.plainText).toContain('https://example.com/job');
    expect(message.content.html).toContain('View my referrals');
  });

  it('sends an accepted-provider confirmation', async () => {
    await sendProviderApprovedEmail({
      recipient: 'provider@example.com',
      providerName: 'Jane Doe',
      companyName: 'Example Co',
      referralsUrl: 'https://offerlens.in/referrals',
    });

    const [message] = mocks.beginSend.mock.calls[0];
    expect(message.recipients.to).toEqual([{ address: 'provider@example.com' }]);
    expect(message.content.subject).toBe('Your referral provider application at Example Co was accepted via OfferLens');
    expect(message.content.plainText).toContain('Hi Jane Doe');
    expect(message.content.plainText).toContain('OfferLens');
    expect(message.content.html).toContain('Open OfferLens referrals');
  });

  it('does not construct a client when sender configuration is invalid', () => {
    vi.stubEnv('REFERRAL_ACS_ENDPOINT', 'http://offerlens.communication.azure.com');
    expect(() => createReferralEmailProvider()).toThrow('Referral email is not configured.');
    expect(mocks.EmailClient).not.toHaveBeenCalled();
  });

  it('treats a non-success send status as retryable failure without exposing provider details', async () => {
    mocks.pollUntilDone.mockResolvedValue({ status: 'Failed', error: { code: 'Forbidden', message: 'private detail' } });
    const provider = createReferralEmailProvider();
    await expect(provider.sendNotification({
      recipient: 'provider@example.com', companyName: 'Example Co', inboxUrl: 'https://offerlens.in/referrals/providers/inbox',
    })).rejects.toMatchObject({ code: 'Forbidden', message: 'Referral notification email could not be sent.' });
  });
});
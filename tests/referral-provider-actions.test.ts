import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  user: { findUnique: vi.fn() },
  company: { findUnique: vi.fn() },
  application: { create: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
  transaction: vi.fn(),
  lockUser: vi.fn(),
  sendAdminEmail: vi.fn(),
  sendApprovedEmail: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: {
  user: mocks.user,
  company: mocks.company,
  referralProviderApplication: mocks.application,
  $transaction: mocks.transaction,
} }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock('@/lib/referrals/email-provider', () => ({
  sendProviderApplicationReviewEmail: mocks.sendAdminEmail,
  sendProviderApprovedEmail: mocks.sendApprovedEmail,
}));

import { applyToRefer, deactivateReferralProvider } from '../src/lib/referrals/provider-actions';
import { reviewReferralProvider } from '../src/app/admin/referral-providers/actions';

function applicationForm(consent = true) {
  const form = new FormData();
  form.set('companySlug', 'company');
  form.set('name', 'Jane Doe');
  form.set('linkedinUrl', 'https://linkedin.com/in/jane');
  if (consent) form.set('consent', 'on');
  return form;
}

function reviewForm(status: 'APPROVED' | 'REVOKED') {
  const form = new FormData();
  form.set('applicationId', 'application-id');
  form.set('companySlug', 'company');
  form.set('email', 'provider@example.com');
  form.set('linkedinUrl', 'https://linkedin.com/in/provider');
  form.set('expectedStatus', 'PENDING');
  form.set('expectedUpdatedAt', '2026-12-27T00:00:00.000Z');
  form.set('status', status);
  return form;
}

describe('referral provider actions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: 'user-id', email: 'JANE@example.com' } });
    mocks.user.findUnique.mockResolvedValue({ email: 'jane@example.com' });
    mocks.company.findUnique.mockResolvedValue({ id: 'company-id', name: 'Example Co' });
    mocks.application.create.mockResolvedValue({ id: 'application-id' });
    mocks.sendAdminEmail.mockResolvedValue(undefined);
    mocks.sendApprovedEmail.mockResolvedValue(undefined);
    mocks.application.findFirst.mockResolvedValue(null);
    mocks.application.findUnique.mockResolvedValue(null);
    mocks.lockUser.mockResolvedValue([]);
    mocks.transaction.mockImplementation((callback) => callback({
      $queryRaw: mocks.lockUser,
      referralProviderApplication: mocks.application,
    }));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('creates a pending application using the authenticated email', async () => {
    expect(await applyToRefer({}, applicationForm())).toEqual({ success: true });
    expect(mocks.application.create).toHaveBeenCalledWith({ data: {
      userId: 'user-id', companyId: 'company-id', email: 'jane@example.com', name: 'Jane Doe', linkedinUrl: 'https://linkedin.com/in/jane',
    } });
    expect(mocks.sendAdminEmail).not.toHaveBeenCalled();
  });

  it('emails the configured admin after a successful application when enabled', async () => {
    vi.stubEnv('REFERRAL_PROVIDER_APPLICATION_EMAIL_ENABLED', 'true');
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');

    expect(await applyToRefer({}, applicationForm())).toEqual({ success: true });
    expect(mocks.sendAdminEmail).toHaveBeenCalledWith({
      recipient: 'admin@example.com',
      companyName: 'Example Co',
      reviewUrl: expect.stringMatching(/\/admin\/referral-providers$/),
    });
  });

  it('requires authentication and consent', async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await applyToRefer({}, applicationForm())).error).toMatch(/sign in/i);
    expect((await applyToRefer({}, applicationForm(false))).error).toMatch(/privacy/i);
    expect(mocks.application.create).not.toHaveBeenCalled();
  });

  it('rejects an account email that does not match the stored account', async () => {
    mocks.user.findUnique.mockResolvedValue({ email: 'other@example.com' });
    expect((await applyToRefer({}, applicationForm())).error).toMatch(/could not be verified/i);
    expect(mocks.application.create).not.toHaveBeenCalled();
  });

  it('does not replace an existing application after a concurrent submission', async () => {
    mocks.application.findUnique.mockResolvedValue({ id: 'existing-id', status: 'PENDING' });
    expect((await applyToRefer({}, applicationForm())).error).toMatch(/already have/i);
    expect(mocks.application.create).not.toHaveBeenCalled();
  });

  it('requires removing an active provider listing before applying to another company', async () => {
    mocks.application.findFirst.mockResolvedValue({ company: { name: 'Previous Co' } });
    expect(await applyToRefer({}, applicationForm())).toEqual({
      error: 'Remove your current referral listing at Previous Co before applying to another company.',
    });
    expect(mocks.application.create).not.toHaveBeenCalled();
  });

  it('lets an inactive provider reapply only with fresh consent', async () => {
    mocks.application.create.mockRejectedValue(new Error('duplicate'));
    mocks.application.findUnique.mockResolvedValue({ id: 'existing-id', status: 'REVOKED' });
    mocks.application.updateMany.mockResolvedValue({ count: 1 });
    expect(await applyToRefer({}, applicationForm())).toEqual({ success: true });
    expect(mocks.application.updateMany).toHaveBeenCalledWith({
      where: { id: 'existing-id', userId: 'user-id', status: 'REVOKED' },
      data: { email: 'jane@example.com', name: 'Jane Doe', linkedinUrl: 'https://linkedin.com/in/jane', status: 'PENDING', reviewedAt: null },
    });
  });

  it('deactivates only the signed-in user and requested company', async () => {
    await deactivateReferralProvider('company');
    expect(mocks.application.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-id', company: { slug: 'company' }, status: { in: ['PENDING', 'APPROVED'] } },
      data: { status: 'REVOKED', reviewedAt: expect.any(Date) },
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/referrals');
  });

  it.each([
    ['approves', 'APPROVED'],
    ['declines', 'REVOKED'],
  ] as const)('allows an admin to %s a pending provider application', async (_label, status) => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');
    vi.stubEnv('REFERRAL_PROVIDER_APPLICATION_EMAIL_ENABLED', 'true');
    mocks.auth.mockResolvedValueOnce({ user: { email: 'admin@example.com' } });
    mocks.application.updateMany.mockResolvedValue({ count: 1 });
    mocks.application.findUnique.mockResolvedValue(status === 'APPROVED'
      ? { name: 'Jane Doe', email: 'provider@example.com', company: { name: 'Example Co' } }
      : null);

    await reviewReferralProvider(reviewForm(status));

    expect(mocks.application.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'application-id',
        company: { slug: 'company' },
        email: 'provider@example.com',
        linkedinUrl: 'https://linkedin.com/in/provider',
        status: 'PENDING',
        updatedAt: new Date('2026-12-27T00:00:00.000Z'),
      },
      data: { status, reviewedAt: expect.any(Date) },
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith('/admin/referral-providers');
    if (status === 'APPROVED') {
      expect(mocks.sendApprovedEmail).toHaveBeenCalledWith({
        recipient: 'provider@example.com',
        providerName: 'Jane Doe',
        companyName: 'Example Co',
        referralsUrl: expect.stringMatching(/\/referrals$/),
      });
    } else {
      expect(mocks.sendApprovedEmail).not.toHaveBeenCalled();
    }
  });
});
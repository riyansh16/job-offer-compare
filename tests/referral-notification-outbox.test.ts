import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(),
  createProvider: vi.fn(), sendNotification: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: {
  referralNotificationOutbox: {
    findMany: mocks.findMany,
    updateMany: mocks.updateMany,
    findUnique: mocks.findUnique,
  },
} }));
vi.mock('@/lib/referrals/email-provider', () => ({
  createReferralEmailProvider: mocks.createProvider,
  ReferralEmailDeliveryError: class ReferralEmailDeliveryError extends Error {
    constructor(readonly code: string) { super('Referral notification email could not be sent.'); }
  },
}));

import { processReferralNotificationBatch } from '@/lib/referrals/notification-outbox';

const now = new Date('2026-12-27T12:00:00.000Z');

function notification(overrides: Record<string, unknown> = {}) {
  return {
    attempts: 1,
    request: {
      status: 'OPEN',
      expiresAt: new Date(now.getTime() + 60_000),
      company: { name: 'Example Co' },
    },
    providerApplication: { email: 'provider@example.com', status: 'APPROVED' },
    ...overrides,
  };
}

describe('referral notification outbox', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://offerlens.in');
    mocks.findMany.mockResolvedValue([{ id: 'notice', status: 'PENDING', attempts: 0 }]);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findUnique.mockResolvedValue(notification());
    mocks.sendNotification.mockResolvedValue(undefined);
    mocks.createProvider.mockReturnValue({ sendNotification: mocks.sendNotification });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('leases due work, rechecks approval, sends, and marks the item sent', async () => {
    await expect(processReferralNotificationBatch(now)).resolves.toEqual({
      claimed: 1, sent: 1, cancelled: 0, retry: 0, failed: 0,
    });
    expect(mocks.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'notice', OR: [
        { status: 'PENDING', attempts: { lt: 8 }, nextAttemptAt: { lte: now } },
        { status: 'PROCESSING', attempts: { lt: 8 }, lockedUntil: { lte: now } },
      ] },
      data: { status: 'PROCESSING', attempts: { increment: 1 } },
    });
    expect(mocks.sendNotification).toHaveBeenCalledWith({
      recipient: 'provider@example.com',
      companyName: 'Example Co',
      inboxUrl: 'https://offerlens.in/referrals/providers/inbox',
    });
    expect(mocks.updateMany.mock.calls[1][0]).toMatchObject({
      where: { id: 'notice', status: 'PROCESSING' },
      data: { status: 'SENT', sentAt: now, lockedUntil: null },
    });
  });

  it('can be limited to one request', async () => {
    await processReferralNotificationBatch(now, 'request');
    expect(mocks.findMany.mock.calls[0][0].where.requestId).toBe('request');
  });

  it('cancels notifications for revoked providers or closed requests', async () => {
    mocks.findUnique.mockResolvedValueOnce(notification({ providerApplication: { email: 'provider@example.com', status: 'REVOKED' } }));
    await expect(processReferralNotificationBatch(now)).resolves.toMatchObject({ cancelled: 1, sent: 0 });
    expect(mocks.sendNotification).not.toHaveBeenCalled();
    expect(mocks.updateMany.mock.calls[1][0].data).toMatchObject({ status: 'CANCELLED', lockedUntil: null });
  });

  it('schedules a retry with a sanitized error code', async () => {
    mocks.sendNotification.mockRejectedValueOnce(new Error('private credential detail'));
    await expect(processReferralNotificationBatch(now)).resolves.toMatchObject({ retry: 1, failed: 0 });
    expect(mocks.updateMany.mock.calls[1][0].data).toMatchObject({
      status: 'PENDING',
      nextAttemptAt: new Date(now.getTime() + 60_000),
      lockedUntil: null,
      lastErrorCode: 'EmailProviderUnavailable',
    });
    expect(JSON.stringify(mocks.updateMany.mock.calls)).not.toContain('private credential detail');
  });

  it('stops retrying after the maximum attempt count', async () => {
    mocks.findUnique.mockResolvedValueOnce(notification({ attempts: 8 }));
    mocks.sendNotification.mockRejectedValueOnce(new Error('send failed'));
    await expect(processReferralNotificationBatch(now)).resolves.toMatchObject({ failed: 1, retry: 0 });
    expect(mocks.updateMany.mock.calls[1][0].data).toMatchObject({ status: 'FAILED', lastErrorCode: 'EmailProviderUnavailable' });
  });

  it('marks an expired final-attempt lease failed after a worker crash', async () => {
    mocks.findMany.mockResolvedValueOnce([{ id: 'notice', status: 'PROCESSING', attempts: 8 }]);
    await expect(processReferralNotificationBatch(now)).resolves.toMatchObject({ claimed: 0, failed: 1 });
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: 'notice', status: 'PROCESSING', attempts: { gte: 8 }, lockedUntil: { lte: now } },
      data: { status: 'FAILED', lockedUntil: null, lastErrorCode: 'AttemptLimitExceeded' },
    });
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});
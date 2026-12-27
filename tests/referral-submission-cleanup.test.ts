import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), update: vi.fn(), find: vi.fn(), batch: vi.fn(), jobs: vi.fn(), delete: vi.fn() }));
vi.mock('@/lib/db', () => ({ prisma: { $transaction: mocks.transaction, referralRequest: { updateMany: mocks.update, findMany: mocks.batch } } }));
vi.mock('@/lib/referrals/resume-storage', () => ({ deleteResume: mocks.delete }));
import { cleanupReferralBatch, cleanupReferralRequest } from '../src/lib/referrals/request-cleanup';

describe('staged submission cleanup', () => {
  const now = new Date('2026-12-27T12:00:00Z');
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation((callback) => callback({ referralRequest: { updateMany: mocks.update, findFirst: mocks.find }, referralJob: { updateMany: mocks.jobs } }));
    mocks.update.mockResolvedValue({ count: 0 });
    mocks.find.mockResolvedValue(null);
  });

  it('excludes unexpired staging from deletion and batch retries', async () => {
    expect(await cleanupReferralRequest('request', now)).toBe('not-due');
    expect(mocks.update.mock.calls[0][0].where).toEqual({ id: 'request', status: { in: ['OPEN', 'STAGING'] }, expiresAt: { lte: now } });
    expect(mocks.find.mock.calls[0][0].where.NOT).toEqual({ status: 'STAGING' });
    expect(mocks.delete).not.toHaveBeenCalled();
    mocks.batch.mockResolvedValue([]);
    await cleanupReferralBatch(now);
    expect(mocks.batch.mock.calls[0][0].where.OR).toEqual([
      { status: { in: ['OPEN', 'STAGING'] }, expiresAt: { lte: now } },
      { status: { not: 'OPEN' }, NOT: { status: 'STAGING' }, resumeObjectKey: { not: null } },
    ]);
  });

  it('expires abandoned staging and keeps its key if deletion fails', async () => {
    mocks.update.mockResolvedValueOnce({ count: 1 });
    mocks.find.mockResolvedValue({ resumeObjectKey: 'key' });
    mocks.delete.mockRejectedValue(new Error('unavailable'));
    expect(await cleanupReferralRequest('request', now)).toBe('retry');
    expect(mocks.update.mock.calls[0][0].data).toEqual({ status: 'EXPIRED' });
    expect(mocks.delete).toHaveBeenCalledWith('key');
    expect(mocks.update.mock.calls[1][0].data).toEqual({ cleanupLastAttemptAt: now });
  });
});
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  updateRequest: vi.fn(),
  findRequest: vi.fn(),
  findRequests: vi.fn(),
  updateJob: vi.fn(),
  deleteResume: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ prisma: {
  $transaction: mocks.transaction,
  referralRequest: { updateMany: mocks.updateRequest, findMany: mocks.findRequests },
} }));
vi.mock('@/lib/referrals/resume-storage', () => ({ deleteResume: mocks.deleteResume }));

import { cleanupReferralBatch, cleanupReferralRequest, withdrawReferralRequest } from '../src/lib/referrals/request-cleanup';

describe('referral request cleanup', () => {
  const now = new Date('2026-12-27T12:00:00Z');

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation((callback) => callback({
      referralRequest: { updateMany: mocks.updateRequest, findFirst: mocks.findRequest },
      referralJob: { updateMany: mocks.updateJob },
    }));
    mocks.updateRequest.mockResolvedValue({ count: 0 });
    mocks.findRequest.mockResolvedValue(null);
  });

  it('does not delete an open and unexpired request', async () => {
    expect(await cleanupReferralRequest('request', now)).toBe('not-due');
    expect(mocks.deleteResume).not.toHaveBeenCalled();
  });

  it('expires open jobs before deleting the private object', async () => {
    mocks.updateRequest.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 });
    mocks.findRequest.mockResolvedValue({ resumeObjectKey: 'key' });
    expect(await cleanupReferralRequest('request', now)).toBe('deleted');
    expect(mocks.updateJob).toHaveBeenCalledWith({
      where: { requestId: 'request', status: 'OPEN' },
      data: { status: 'EXPIRED', activeJobUrl: null, claimedById: null, claimExpiresAt: null },
    });
    expect(mocks.deleteResume).toHaveBeenCalledWith('key');
    expect(mocks.updateRequest.mock.calls[1][0]).toEqual({
      where: { id: 'request', status: { not: 'OPEN' }, resumeObjectKey: 'key' },
      data: { resumeObjectKey: null },
    });
  });

  it('keeps the object key for retry when deletion fails', async () => {
    mocks.findRequest.mockResolvedValue({ resumeObjectKey: 'key' });
    mocks.deleteResume.mockRejectedValue(new Error('storage unavailable'));
    expect(await cleanupReferralRequest('request', now)).toBe('retry');
    expect(mocks.updateRequest.mock.calls[1][0]).toEqual({
      where: { id: 'request', status: { not: 'OPEN' }, resumeObjectKey: 'key' },
      data: { cleanupLastAttemptAt: now },
    });
  });

  it('withdraws only the candidate\'s own request and closes its jobs', async () => {
    mocks.updateRequest.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });
    expect(await withdrawReferralRequest('candidate', 'request')).toBe(true);
    expect(mocks.updateRequest.mock.calls[0][0]).toEqual({ where: { id: 'request', candidateId: 'candidate', status: 'OPEN' }, data: { status: 'WITHDRAWN' } });
    expect(mocks.updateJob).toHaveBeenCalledWith({
      where: { requestId: 'request', status: 'OPEN' },
      data: { status: 'WITHDRAWN', activeJobUrl: null, claimedById: null, claimExpiresAt: null },
    });
  });

  it('does not alter another candidate\'s request', async () => {
    expect(await withdrawReferralRequest('candidate', 'other')).toBe(false);
    expect(mocks.updateJob).not.toHaveBeenCalled();
    expect(mocks.deleteResume).not.toHaveBeenCalled();
  });

  it('continues a bounded batch after a storage deletion fails', async () => {
    mocks.findRequests.mockResolvedValue([{ id: 'first' }, { id: 'second' }]);
    mocks.findRequest.mockResolvedValueOnce({ resumeObjectKey: 'key-1' }).mockResolvedValueOnce({ resumeObjectKey: 'key-2' });
    mocks.deleteResume.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(undefined);
    expect(await cleanupReferralBatch(now)).toEqual({ processed: 2, retry: 1 });
    expect(mocks.findRequests.mock.calls[0][0]).toMatchObject({
      take: 5,
      orderBy: [{ cleanupLastAttemptAt: { sort: 'asc', nulls: 'first' } }, { expiresAt: 'asc' }],
    });
    expect(mocks.deleteResume).toHaveBeenCalledTimes(2);
  });
});
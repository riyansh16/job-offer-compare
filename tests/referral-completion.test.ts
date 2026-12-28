import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(), lock: vi.fn(), updateJob: vi.fn(), count: vi.fn(),
  updateRequest: vi.fn(), cleanup: vi.fn(), findJob: vi.fn(), findReferred: vi.fn(), findProvider: vi.fn(), sendReferred: vi.fn(),
}));
vi.mock('@/lib/db', () => ({ prisma: {
  $transaction: mocks.transaction,
  referralJob: { findFirst: mocks.findJob, findUnique: mocks.findReferred },
  referralProviderApplication: { findUnique: mocks.findProvider },
} }));
vi.mock('@/lib/referrals/email-provider', () => ({ sendCandidateReferredEmail: mocks.sendReferred }));
vi.mock('@/lib/referrals/request-cleanup', () => ({ cleanupReferralRequest: mocks.cleanup }));

import { completeReferralJob, getProviderResumeObjectKey, notifyCandidateReferred } from '../src/lib/referrals/provider-jobs';

describe('referral authorization and completion', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.transaction.mockImplementation(async (callback) => callback({
      $queryRaw: mocks.lock,
      referralJob: { updateMany: mocks.updateJob, count: mocks.count },
      referralRequest: { updateMany: mocks.updateRequest },
    }));
    mocks.lock.mockResolvedValue([{ id: 'request' }]);
    mocks.updateJob.mockResolvedValue({ count: 1 });
    mocks.count.mockResolvedValue(0);
    mocks.updateRequest.mockResolvedValue({ count: 1 });
    mocks.cleanup.mockResolvedValue('deleted');
  });

  it('looks up a resume only for an open job and approved company membership', async () => {
    const now = new Date('2026-12-27T12:00:00Z');
    mocks.findJob.mockResolvedValue({ request: { resumeObjectKey: 'private-key' } });
    expect(await getProviderResumeObjectKey('provider', 'job', now)).toBe('private-key');
    expect(mocks.findJob).toHaveBeenCalledWith({
      where: {
        id: 'job', status: 'OPEN',
        request: {
          status: 'OPEN', candidateId: { not: 'provider' }, expiresAt: { gt: now },
          resumeObjectKey: { not: null },
          company: { referralProviderApplications: { some: { userId: 'provider', status: 'APPROVED' } } },
        },
      },
      select: { request: { select: { resumeObjectKey: true } } },
    });
    mocks.findJob.mockResolvedValue(null);
    expect(await getProviderResumeObjectKey('provider', 'job', now)).toBeNull();
  });

  it('locks the request and approval, conditionally refers, then cleans up after commit', async () => {
    const events: string[] = [];
    mocks.transaction.mockImplementation(async (callback) => {
      const result = await callback({ $queryRaw: mocks.lock, referralJob: { updateMany: mocks.updateJob, count: mocks.count }, referralRequest: { updateMany: mocks.updateRequest } });
      events.push('commit');
      return result;
    });
    mocks.cleanup.mockImplementation(async () => { events.push('cleanup'); return 'deleted'; });
    expect(await completeReferralJob('provider', 'job')).toBe(true);
    expect(mocks.lock.mock.calls[0][0].join('?')).toContain('FOR UPDATE OF request, approval');
    expect(mocks.lock.mock.calls[0].slice(1)).toEqual(['provider', 'job']);
    expect(mocks.updateJob.mock.calls[0][0]).toMatchObject({
      where: {
        id: 'job', requestId: 'request', status: 'OPEN',
        request: {
          status: 'OPEN', candidateId: { not: 'provider' }, expiresAt: { gt: expect.any(Date) },
          resumeObjectKey: { not: null },
          company: { referralProviderApplications: { some: { userId: 'provider', status: 'APPROVED' } } },
        },
      },
      data: { status: 'REFERRED', referredAt: expect.any(Date) },
    });
    expect(mocks.updateJob.mock.calls[0][0].data).not.toHaveProperty('activeJobUrl');
    expect(mocks.updateRequest).toHaveBeenCalledWith({ where: { id: 'request', status: 'OPEN' }, data: { status: 'COMPLETED' } });
    expect(mocks.cleanup).toHaveBeenCalledWith('request');
    expect(events).toEqual(['commit', 'cleanup']);
  });

  it('emails the candidate who owns the referred job', async () => {
    mocks.findReferred.mockResolvedValue({
      url: 'https://example.com/job',
      request: { candidate: { email: 'candidate@example.com' }, company: { id: 'company', name: 'Example Co' } },
    });
    mocks.findProvider.mockResolvedValue({ name: 'Jane Doe' });
    await notifyCandidateReferred('provider', 'job');
    expect(mocks.findProvider).toHaveBeenCalledWith({
      where: { userId_companyId: { userId: 'provider', companyId: 'company' } },
      select: { name: true },
    });
    expect(mocks.sendReferred).toHaveBeenCalledWith({
      recipient: 'candidate@example.com', providerName: 'Jane Doe', companyName: 'Example Co', jobUrl: 'https://example.com/job',
      referralsUrl: expect.stringMatching(/\/referrals$/),
    });
  });

  it('does not complete or clean a request while other jobs are open', async () => {
    mocks.count.mockResolvedValue(1);
    expect(await completeReferralJob('provider', 'job')).toBe(true);
    expect(mocks.updateRequest).not.toHaveBeenCalled();
    expect(mocks.cleanup).not.toHaveBeenCalled();
  });

  it('fails closed when approval is revoked or another provider refers first', async () => {
    mocks.lock.mockResolvedValueOnce([]);
    expect(await completeReferralJob('provider', 'job')).toBe(false);
    expect(mocks.updateJob).not.toHaveBeenCalled();
    mocks.updateJob.mockResolvedValueOnce({ count: 0 });
    expect(await completeReferralJob('provider', 'job')).toBe(false);
    expect(mocks.count).not.toHaveBeenCalled();
    expect(mocks.cleanup).not.toHaveBeenCalled();
  });

  it('keeps a completed request retryable when cleanup fails', async () => {
    mocks.cleanup.mockRejectedValueOnce(new Error('storage unavailable'));
    expect(await completeReferralJob('provider', 'job')).toBe(true);
    expect(mocks.updateRequest).toHaveBeenCalledWith({ where: { id: 'request', status: 'OPEN' }, data: { status: 'COMPLETED' } });
  });
});
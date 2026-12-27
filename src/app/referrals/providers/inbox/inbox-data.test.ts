import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  approval: vi.fn(),
  jobs: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: {
  referralProviderApplication: { findFirst: mocks.approval },
  referralJob: { findMany: mocks.jobs },
} }));

import { getProviderInbox } from './inbox-data';

describe('provider inbox', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'true');
    mocks.auth.mockResolvedValue({ user: { id: 'provider' } });
    mocks.approval.mockResolvedValue({ id: 'approval' });
    mocks.jobs.mockResolvedValue([]);
  });

  afterEach(() => vi.unstubAllEnvs());

  it('does not access authentication or data while disabled', async () => {
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'false');
    expect(await getProviderInbox()).toEqual({ status: 'disabled' });
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.approval).not.toHaveBeenCalled();
  });

  it('requires a signed-in, approved provider', async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect(await getProviderInbox()).toEqual({ status: 'unauthenticated' });
    mocks.approval.mockResolvedValueOnce(null);
    expect(await getProviderInbox()).toEqual({ status: 'no-access' });
    expect(mocks.jobs).not.toHaveBeenCalled();
  });

  it('only selects URLs for eligible jobs at approved companies', async () => {
    mocks.jobs.mockResolvedValue([{
      id: 'job',
      url: 'https://example.com/job',
      request: { company: { name: 'Example Co' } },
    }]);
    expect(await getProviderInbox()).toEqual({ status: 'ready', jobs: [{
      id: 'job', url: 'https://example.com/job', companyName: 'Example Co',
    }] });
    expect(mocks.jobs).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        status: 'OPEN',
        request: expect.objectContaining({
          status: 'OPEN', candidateId: { not: 'provider' }, resumeObjectKey: { not: null },
          company: { referralProviderApplications: { some: { userId: 'provider', status: 'APPROVED' } } },
        }),
      }),
      select: {
        id: true,
        url: true,
        request: { select: { company: { select: { name: true } } } },
      },
    }));
  });

  it('handles a database where the new tables are not configured', async () => {
    mocks.approval.mockRejectedValueOnce({ code: 'P2021' });
    expect(await getProviderInbox()).toEqual({ status: 'unavailable' });
  });
});
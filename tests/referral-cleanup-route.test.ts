import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const cleanupBatch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/referrals/request-cleanup', () => ({ cleanupReferralBatch: cleanupBatch }));

import { POST } from '../src/app/api/cron/referrals-cleanup/route';

function request(authorization?: string) {
  return new Request('http://localhost/api/cron/referrals-cleanup', {
    method: 'POST', headers: authorization ? { authorization } : {},
  });
}

describe('referral cleanup endpoint', () => {
  beforeEach(() => {
    cleanupBatch.mockReset();
    vi.stubEnv('CRON_SECRET', 'test-secret');
    vi.stubEnv('REFERRAL_CLEANUP_ENABLED', 'true');
    cleanupBatch.mockResolvedValue({ processed: 1, retry: 0 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('requires the cron secret', async () => {
    expect((await POST(request())).status).toBe(401);
    expect((await POST(request('Bearer wrong'))).status).toBe(401);
    expect(cleanupBatch).not.toHaveBeenCalled();
  });

  it('does not run while disabled', async () => {
    vi.stubEnv('REFERRAL_CLEANUP_ENABLED', 'false');
    expect(await (await POST(request('Bearer test-secret'))).json()).toEqual({ enabled: false });
    expect(cleanupBatch).not.toHaveBeenCalled();
  });

  it('reports retryable deletion failures to the scheduler', async () => {
    cleanupBatch.mockResolvedValue({ processed: 1, retry: 1 });
    expect((await POST(request('Bearer test-secret'))).status).toBe(503);
  });
});
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const processBatch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/referrals/notification-outbox', () => ({ processReferralNotificationBatch: processBatch }));

import { POST } from '../src/app/api/cron/referrals-notifications/route';

function request(authorization?: string) {
  return new Request('http://localhost/api/cron/referrals-notifications', {
    method: 'POST', headers: authorization ? { authorization } : {},
  });
}

describe('referral notifications endpoint', () => {
  beforeEach(() => {
    processBatch.mockReset();
    vi.stubEnv('CRON_SECRET', 'test-secret');
    vi.stubEnv('REFERRAL_NOTIFICATIONS_ENABLED', 'true');
    processBatch.mockResolvedValue({ claimed: 1, sent: 1, cancelled: 0, retry: 0, failed: 0 });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('requires the cron bearer secret', async () => {
    expect((await POST(request())).status).toBe(401);
    expect((await POST(request('Bearer wrong'))).status).toBe(401);
    expect(processBatch).not.toHaveBeenCalled();
  });

  it('does not process queued email while disabled', async () => {
    vi.stubEnv('REFERRAL_NOTIFICATIONS_ENABLED', 'false');
    expect(await (await POST(request('Bearer test-secret'))).json()).toEqual({ enabled: false });
    expect(processBatch).not.toHaveBeenCalled();
  });

  it('returns retryable failures to the scheduler', async () => {
    processBatch.mockResolvedValue({ claimed: 1, sent: 0, cancelled: 0, retry: 1, failed: 0 });
    expect((await POST(request('Bearer test-secret'))).status).toBe(503);
  });

  it('returns successful processing counts', async () => {
    const response = await POST(request('Bearer test-secret'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ claimed: 1, sent: 1, cancelled: 0, retry: 0, failed: 0 });
  });
});
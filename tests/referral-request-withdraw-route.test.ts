import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), withdraw: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/referrals/request-cleanup', () => ({ withdrawReferralRequest: mocks.withdraw }));

import { POST } from '../src/app/api/referrals/requests/[requestId]/withdraw/route';

function request() {
  return new Request('http://localhost/api/referrals/requests/request-id/withdraw', { method: 'POST' });
}

const context = { params: Promise.resolve({ requestId: 'request-id' }) };

describe('referral request withdrawal route', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: 'candidate' } });
    mocks.withdraw.mockResolvedValue(true);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('requires authentication and does not call withdrawal for anonymous requests', async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await POST(request(), context)).status).toBe(401);
    expect(mocks.withdraw).not.toHaveBeenCalled();
  });

  it('withdraws only the signed-in candidate request using the cleanup service', async () => {
    const response = await POST(request(), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ withdrawn: true });
    expect(mocks.withdraw).toHaveBeenCalledWith('candidate', 'request-id');
  });

  it('does not disclose whether another candidate owns the request', async () => {
    mocks.withdraw.mockResolvedValueOnce(false);
    const response = await POST(request(), context);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Referral request not found or no longer open.' });
  });

  it('returns a retryable failure if cleanup or persistence fails', async () => {
    mocks.withdraw.mockRejectedValueOnce(new Error('database unavailable'));
    expect((await POST(request(), context)).status).toBe(503);
  });
});

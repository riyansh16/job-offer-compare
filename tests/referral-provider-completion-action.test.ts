import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), complete: vi.fn(), notify: vi.fn(), revalidate: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/referrals/provider-jobs', () => ({ completeReferralJob: mocks.complete, notifyCandidateReferred: mocks.notify }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));

import { markInboxJobReferred } from '../src/app/referrals/providers/inbox/actions';

describe('mark referred action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'true');
    mocks.auth.mockResolvedValue({ user: { id: 'provider' } });
    mocks.complete.mockResolvedValue(true);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('rejects disabled, anonymous and invalid requests', async () => {
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'false');
    expect(await markInboxJobReferred('job')).toHaveProperty('error');
    expect(mocks.auth).not.toHaveBeenCalled();
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'true');
    mocks.auth.mockResolvedValueOnce(null);
    expect(await markInboxJobReferred('job')).toHaveProperty('error');
    expect(await markInboxJobReferred('')).toHaveProperty('error');
    expect(mocks.complete).not.toHaveBeenCalled();
  });

  it('uses the authenticated identity and refreshes the inbox', async () => {
    expect(await markInboxJobReferred('job')).toEqual({ success: true });
    expect(mocks.complete).toHaveBeenCalledWith('provider', 'job');
    expect(mocks.revalidate).toHaveBeenCalledWith('/referrals/providers/inbox');
  });

  it('emails the candidate only after a successful referral and tolerates email failure', async () => {
    vi.stubEnv('REFERRAL_NOTIFICATIONS_ENABLED', 'false');
    await markInboxJobReferred('job');
    vi.stubEnv('REFERRAL_NOTIFICATIONS_ENABLED', 'true');
    mocks.complete.mockResolvedValueOnce(false);
    await markInboxJobReferred('job');
    expect(mocks.notify).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.notify.mockRejectedValueOnce(new Error('email unavailable'));
    expect(await markInboxJobReferred('job')).toEqual({ success: true });
    expect(mocks.notify).toHaveBeenCalledWith('provider', 'job');
  });

  it('reports an unavailable job when authorization changes', async () => {
    mocks.complete.mockResolvedValueOnce(false);
    expect(await markInboxJobReferred('job')).toHaveProperty('error');
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});
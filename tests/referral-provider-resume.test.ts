import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), key: vi.fn(), download: vi.fn() }));
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/referrals/provider-jobs', () => ({ getProviderResumeObjectKey: mocks.key }));
vi.mock('@/lib/referrals/resume-storage', () => ({ downloadResume: mocks.download }));

import { GET } from '../src/app/api/referrals/jobs/[jobId]/resume/route';

describe('provider resume download', () => {
  const request = new Request('https://example.test/api/referrals/jobs/job/resume');
  const params = { params: { jobId: 'job' } };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'true');
    mocks.auth.mockResolvedValue({ user: { id: 'provider' } });
    mocks.key.mockResolvedValue('private-key');
    mocks.download.mockResolvedValue(Buffer.from('%PDF-test'));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('rejects disabled and anonymous requests before accessing storage', async () => {
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'false');
    expect((await GET(request, params)).status).toBe(404);
    expect(mocks.auth).not.toHaveBeenCalled();
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'true');
    mocks.auth.mockResolvedValueOnce(null);
    expect((await GET(request, params)).status).toBe(401);
    expect(mocks.key).not.toHaveBeenCalled();
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('does not fetch a referred, expired, self-owned or unapproved job', async () => {
    mocks.key.mockResolvedValueOnce(null);
    const response = await GET(request, params);
    expect(response.status).toBe(404);
    expect(mocks.key).toHaveBeenCalledWith('provider', 'job');
    expect(mocks.download).not.toHaveBeenCalled();
    expect(await response.text()).toBe('');
  });

  it('returns a private PDF attachment after rechecking authorization', async () => {
    const response = await GET(request, params);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toBe('attachment; filename="resume.pdf"');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.text()).toBe('%PDF-test');
    expect(mocks.key).toHaveBeenCalledTimes(2);
    expect(mocks.download).toHaveBeenCalledWith('private-key');
    expect(JSON.stringify([...response.headers])).not.toContain('private-key');
  });

  it.each([null, 'replacement-key'])('discards the PDF if authorization or the object changes during download', async (newKey) => {
    mocks.key.mockResolvedValueOnce('private-key').mockResolvedValueOnce(newKey);
    const response = await GET(request, params);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('discards the PDF if the provider session changes during download', async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: 'provider' } }).mockResolvedValueOnce({ user: { id: 'other' } });
    const response = await GET(request, params);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
  });

  it('does not leak storage errors or keys', async () => {
    mocks.download.mockRejectedValueOnce(new Error('private-key'));
    const response = await GET(request, params);
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
  });
});
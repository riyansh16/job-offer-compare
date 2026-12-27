import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findCompany: vi.fn(),
  consumeQuota: vi.fn(),
  extractResume: vi.fn(),
  fetchJob: vi.fn(),
  assessJob: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: { company: { findUnique: mocks.findCompany } } }));
vi.mock('@/lib/referrals/assessment-quota', () => ({ consumeAssessmentQuota: mocks.consumeQuota }));
vi.mock('@/lib/referrals/resume', () => ({ extractResumeText: mocks.extractResume }));
vi.mock('@/lib/referrals/job-posting', () => ({ fetchJobPosting: mocks.fetchJob }));
vi.mock('@/lib/referrals/assessment', () => ({ assessReferralJob: mocks.assessJob }));

import { POST } from '../src/app/api/referrals/assess/route';

function request(options: { consent?: boolean; links?: string[] } = {}): Request {
  const form = new FormData();
  form.set('companySlug', 'example');
  form.set('resume', new File(['%PDF-test'], 'resume.pdf', { type: 'application/pdf' }));
  if (options.consent !== false) form.set('aiConsent', 'on');
  for (const link of options.links ?? ['https://example.com/job']) form.append('jobLink', link);
  return new Request('http://localhost/api/referrals/assess', { method: 'POST', body: form });
}

describe('referral assessment endpoint', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_ASSESSMENT_ENABLED', 'true');
    vi.stubEnv('AZURE_OPENAI_ENDPOINT', 'https://example.openai.azure.com');
    vi.stubEnv('AZURE_OPENAI_API_KEY', 'test-key');
    vi.stubEnv('AZURE_OPENAI_DEPLOYMENT', 'test-model');
    mocks.auth.mockResolvedValue({ user: { id: 'candidate' } });
    mocks.findCompany.mockResolvedValue({ name: 'Example', referralProviderApplications: [{ id: 'provider' }] });
    mocks.consumeQuota.mockResolvedValue(true);
    mocks.extractResume.mockResolvedValue({ ok: true, text: 'private resume text' });
    mocks.fetchJob.mockResolvedValue({ ok: true, text: 'job text' });
    mocks.assessJob.mockResolvedValue({ status: 'LIKELY_FIT', matches: [], gaps: [] });
  });

  afterEach(() => vi.unstubAllEnvs());

  it('requires sign-in and is disabled by default', async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await POST(request())).status).toBe(401);
    vi.stubEnv('REFERRAL_ASSESSMENT_ENABLED', 'false');
    expect((await POST(request())).status).toBe(503);
    expect(mocks.findCompany).not.toHaveBeenCalled();
  });

  it('requires consent and validates job links', async () => {
    expect((await POST(request({ consent: false }))).status).toBe(400);
    expect((await POST(request({ links: ['http://example.com/job'] }))).status).toBe(400);
    expect(mocks.findCompany).not.toHaveBeenCalled();
  });

  it('does not assess without an approved provider or quota', async () => {
    mocks.findCompany.mockResolvedValueOnce({ name: 'Example', referralProviderApplications: [] });
    expect((await POST(request())).status).toBe(409);
    mocks.consumeQuota.mockResolvedValueOnce(false);
    expect((await POST(request())).status).toBe(429);
    expect(mocks.extractResume).not.toHaveBeenCalled();
  });

  it('exempts only the configured admin from the daily limit', async () => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');
    mocks.consumeQuota.mockResolvedValue(false);
    mocks.auth.mockResolvedValueOnce({ user: { id: 'admin', email: 'Admin@example.com' } });
    expect((await POST(request())).status).toBe(200);
    expect(mocks.consumeQuota).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValueOnce({ user: { id: 'candidate', email: 'candidate@example.com' } });
    expect((await POST(request())).status).toBe(429);
  });

  it('returns an unverified result for inaccessible jobs without sending the resume to AI', async () => {
    mocks.fetchJob.mockResolvedValueOnce({ ok: false });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ results: [{ url: 'https://example.com/job', assessment: { status: 'UNVERIFIED', matches: [], gaps: [] } }], submissionAvailable: false });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mocks.assessJob).not.toHaveBeenCalled();
  });

  it('assesses readable jobs without returning the full resume', async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(mocks.assessJob).toHaveBeenCalledWith('Example', 'job text', 'private resume text');
    expect(JSON.stringify(await response.json())).not.toContain('private resume text');
  });

  it('rejects oversized request bodies before parsing', async () => {
    const oversized = new Request('http://localhost/api/referrals/assess', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=test', 'content-length': '12000000' },
      body: 'test',
    });
    expect((await POST(oversized)).status).toBe(413);
    expect(mocks.findCompany).not.toHaveBeenCalled();
  });
});
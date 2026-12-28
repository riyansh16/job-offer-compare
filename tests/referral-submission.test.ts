import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), company: vi.fn(), quota: vi.fn(), extract: vi.fn(), fetch: vi.fn(), assess: vi.fn(),
  key: vi.fn(), upload: vi.fn(), deleteResume: vi.fn(), create: vi.fn(), transaction: vi.fn(), providers: vi.fn(),
  update: vi.fn(), cleanupUpdate: vi.fn(), jobs: vi.fn(), notifications: vi.fn(), notify: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: {
  company: { findUnique: mocks.company }, referralRequest: { create: mocks.create, updateMany: mocks.cleanupUpdate }, $transaction: mocks.transaction,
} }));
vi.mock('@/lib/referrals/assessment-quota', () => ({ consumeAssessmentQuota: mocks.quota }));
vi.mock('@/lib/referrals/resume', () => ({ extractResumeText: mocks.extract }));
vi.mock('@/lib/referrals/job-posting', () => ({ fetchJobPosting: mocks.fetch }));
vi.mock('@/lib/referrals/assessment', () => ({ assessReferralJob: mocks.assess }));
vi.mock('@/lib/referrals/notification-outbox', () => ({ processReferralNotificationBatch: mocks.notify }));
vi.mock('@/lib/referrals/resume-storage', () => ({ createResumeObjectKey: mocks.key, uploadResume: mocks.upload, deleteResume: mocks.deleteResume }));

import { POST } from '../src/app/api/referrals/submit/route';

function request(options: { ai?: boolean; sharing?: boolean; links?: string[]; tamper?: boolean; file?: File } = {}): Request {
  const form = new FormData();
  form.set('companySlug', 'example');
  form.set('resume', options.file ?? new File(['%PDF-test'], 'resume.pdf', { type: 'application/pdf' }));
  if (options.ai !== false) form.set('aiConsent', 'on');
  if (options.sharing !== false) form.set('sharingConsent', 'on');
  for (const link of options.links ?? ['https://example.com/job']) form.append('jobLink', link);
  if (options.tamper) {
    form.set('status', 'OPEN');
    form.set('assessment', JSON.stringify({ status: 'LIKELY_FIT' }));
    form.set('candidateId', 'someone-else');
    form.set('companyId', 'someone-else');
  }
  return new Request('http://localhost/api/referrals/submit', { method: 'POST', body: form });
}

describe('referral submission', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_REQUESTS_ENABLED', 'true');
    vi.stubEnv('AZURE_OPENAI_ENDPOINT', 'https://example.openai.azure.com');
    vi.stubEnv('AZURE_OPENAI_API_KEY', 'test-key');
    vi.stubEnv('AZURE_OPENAI_DEPLOYMENT', 'test-model');
    mocks.auth.mockResolvedValue({ user: { id: 'candidate' } });
    mocks.company.mockResolvedValue({ id: 'company', name: 'Example', referralProviderApplications: [{ id: 'provider' }] });
    mocks.quota.mockResolvedValue(true);
    mocks.extract.mockResolvedValue({ ok: true, text: 'private resume text' });
    mocks.fetch.mockResolvedValue({ ok: true, text: 'job text' });
    mocks.assess.mockResolvedValue({ status: 'LIKELY_FIT', reasons: [] });
    mocks.key.mockReturnValue('resumes/key.pdf');
    mocks.create.mockResolvedValue({ id: 'request' });
    mocks.upload.mockResolvedValue(undefined);
    mocks.deleteResume.mockResolvedValue(undefined);
    mocks.providers.mockResolvedValue([{ id: 'provider' }]);
    mocks.update.mockResolvedValue({ count: 1 });
    mocks.cleanupUpdate.mockResolvedValue({ count: 1 });
    mocks.jobs.mockResolvedValue({ count: 1 });
    mocks.notifications.mockResolvedValue({ count: 1 });
    mocks.transaction.mockImplementation((callback) => callback({
      $queryRaw: mocks.providers, referralRequest: { updateMany: mocks.update }, referralJob: { createMany: mocks.jobs },
      referralNotificationOutbox: { createMany: mocks.notifications },
    }));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('requires authentication and defaults to disabled', async () => {
    mocks.auth.mockResolvedValueOnce(null);
    expect((await POST(request())).status).toBe(401);
    vi.stubEnv('REFERRAL_REQUESTS_ENABLED', '');
    expect((await POST(request())).status).toBe(503);
    expect(mocks.company).not.toHaveBeenCalled();
  });

  it('requires both explicit consents and rejects invalid links and uploads', async () => {
    expect((await POST(request({ ai: false }))).status).toBe(400);
    expect((await POST(request({ sharing: false }))).status).toBe(400);
    expect((await POST(request({ links: ['http://example.com'] }))).status).toBe(400);
    expect((await POST(request({ links: ['https://example.com/a', 'https://example.com/a#other'] }))).status).toBe(400);
    expect((await POST(request({ links: Array.from({ length: 4 }, (_, index) => `https://example.com/${index}`) }))).status).toBe(400);
    expect((await POST(request({ file: new File(['text'], 'resume.txt', { type: 'text/plain' }) }))).status).toBe(400);
    expect(mocks.company).not.toHaveBeenCalled();
  });

  it('bounds actual and declared multipart bodies', async () => {
    const declared = new Request('http://localhost/api/referrals/submit', { method: 'POST', headers: {
      'content-type': 'multipart/form-data; boundary=test', 'content-length': '12000000',
    }, body: 'test' });
    const actual = new Request('http://localhost/api/referrals/submit', { method: 'POST', headers: {
      'content-type': 'multipart/form-data; boundary=test',
    }, body: Buffer.alloc(10 * 1024 * 1024 + 64 * 1024 + 1) });
    expect((await POST(declared)).status).toBe(413);
    expect((await POST(actual)).status).toBe(413);
    expect(mocks.company).not.toHaveBeenCalled();
  });

  it('requires another approved provider and available assessment quota', async () => {
    mocks.company.mockResolvedValueOnce({ id: 'company', name: 'Example', referralProviderApplications: [] });
    expect((await POST(request())).status).toBe(409);
    expect(mocks.company.mock.calls[0][0].select.referralProviderApplications.where).toEqual({ status: 'APPROVED', userId: { not: 'candidate' } });
    mocks.quota.mockResolvedValueOnce(false);
    expect((await POST(request())).status).toBe(429);
    expect(mocks.extract).not.toHaveBeenCalled();
  });

  it('exempts only the configured admin from the daily limit', async () => {
    vi.stubEnv('ADMIN_EMAIL', 'admin@example.com');
    mocks.quota.mockResolvedValue(false);
    mocks.auth.mockResolvedValueOnce({ user: { id: 'admin', email: 'admin@example.com' } });
    expect((await POST(request())).status).toBe(201);
    expect(mocks.quota).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValueOnce({ user: { id: 'candidate', email: 'candidate@example.com' } });
    expect((await POST(request())).status).toBe(429);
  });

  it('does not trust client verdicts and rejects zero server-side matches', async () => {
    mocks.assess.mockResolvedValue({ status: 'NOT_LIKELY_FIT', reasons: ['8+ years in sales'] });
    const response = await POST(request({ tamper: true }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ requestId: null, results: [
      { url: 'https://example.com/job', outcome: 'NOT_FIT', reasons: ['8+ years in sales'] },
    ] });
    expect(mocks.assess).toHaveBeenCalledWith('Example', 'job text', 'private resume text');
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('only submits independently assessed likely fits and stages before upload', async () => {
    mocks.assess.mockResolvedValueOnce({ status: 'LIKELY_FIT', reasons: [] }).mockResolvedValueOnce({ status: 'NOT_LIKELY_FIT', reasons: ['PhD'] });
    mocks.providers.mockResolvedValueOnce([{ id: 'provider' }, { id: 'provider-2' }]);
    const before = Date.now();
    const response = await POST(request({ tamper: true, links: ['https://example.com/one', 'https://example.com/two'] }));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ requestId: 'request', results: [
      { url: 'https://example.com/one', outcome: 'ACCEPTED', reasons: [] },
      { url: 'https://example.com/two', outcome: 'NOT_FIT', reasons: ['PhD'] },
    ] });
    expect(response.headers.get('cache-control')).toBe('no-store');
    const staged = mocks.create.mock.calls[0][0].data;
    expect(staged).toMatchObject({ candidateId: 'candidate', companyId: 'company', status: 'STAGING', resumeObjectKey: 'resumes/key.pdf' });
    expect(staged.expiresAt.getTime() - staged.consentedAt.getTime()).toBe(30 * 60 * 1000);
    expect(staged.consentedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(mocks.create.mock.invocationCallOrder[0]).toBeLessThan(mocks.upload.mock.invocationCallOrder[0]);
    expect(mocks.upload.mock.invocationCallOrder[0]).toBeLessThan(mocks.transaction.mock.invocationCallOrder[0]);
    expect(mocks.providers.mock.calls[0][0].join('?')).toContain('FOR SHARE');
    expect(mocks.providers.mock.calls[0].slice(1)).toEqual(['company', 'candidate']);
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ where: { status: 'STAGING', resumeObjectKey: 'resumes/key.pdf' }, data: { status: 'OPEN' } });
    expect(mocks.update.mock.calls[0][0].data.expiresAt.getTime() - mocks.update.mock.calls[0][0].where.expiresAt.gt.getTime()).toBe(30 * 24 * 60 * 60 * 1000);
    expect(mocks.jobs).toHaveBeenCalledWith({ data: [{ requestId: 'request', candidateId: 'candidate', companyId: 'company', url: 'https://example.com/one', activeJobUrl: 'https://example.com/one' }] });
    expect(mocks.notifications).toHaveBeenCalledWith({ data: [
      { requestId: 'request', providerApplicationId: 'provider', nextAttemptAt: expect.any(Date) },
      { requestId: 'request', providerApplicationId: 'provider-2', nextAttemptAt: expect.any(Date) },
    ] });
    expect(JSON.stringify(mocks.create.mock.calls)).not.toContain('private resume text');
    expect(JSON.stringify(mocks.jobs.mock.calls)).not.toContain('private resume text');
  });

  it('emails providers for the new request only when enabled, without failing the submission', async () => {
    vi.stubEnv('REFERRAL_NOTIFICATIONS_ENABLED', 'false');
    expect((await POST(request())).status).toBe(201);
    expect(mocks.notify).not.toHaveBeenCalled();
    vi.stubEnv('REFERRAL_NOTIFICATIONS_ENABLED', 'true');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.notify.mockRejectedValueOnce(new Error('email unavailable'));
    expect((await POST(request())).status).toBe(201);
    expect(mocks.notify).toHaveBeenCalledWith(expect.any(Date), 'request');
  });

  it('does not assess an unreadable job or create a request', async () => {
    mocks.fetch.mockResolvedValue({ ok: false });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ requestId: null, results: [{ outcome: 'NOT_CHECKED' }] });
    expect(mocks.assess).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('rejects invalid PDFs before storing anything', async () => {
    mocks.extract.mockResolvedValue({ ok: false, message: 'Invalid PDF' });
    expect((await POST(request())).status).toBe(422);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('leaves the staged row for cleanup after an ambiguous upload failure', async () => {
    mocks.upload.mockRejectedValue(new Error('timeout'));
    expect((await POST(request())).status).toBe(503);
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it('does not upload when staging cannot be recorded', async () => {
    mocks.create.mockRejectedValue(new Error('database unavailable'));
    expect((await POST(request())).status).toBe(503);
    expect(mocks.upload).not.toHaveBeenCalled();
  });

  it('leaves the uploaded request staged when approval is revoked or staging expired', async () => {
    mocks.providers.mockResolvedValueOnce([]);
    expect((await POST(request())).status).toBe(409);
    expect(mocks.deleteResume).toHaveBeenCalledWith('resumes/key.pdf');
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.cleanupUpdate).toHaveBeenCalledWith({
      where: { id: 'request', status: { not: 'OPEN' }, resumeObjectKey: 'resumes/key.pdf' },
      data: { resumeObjectKey: null },
    });
    mocks.update.mockResolvedValueOnce({ count: 0 });
    expect((await POST(request())).status).toBe(409);
    expect(mocks.cleanupUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.jobs).not.toHaveBeenCalled();
  });

  it('requeues the uploaded object key if an unopened upload cannot be deleted', async () => {
    mocks.update.mockResolvedValueOnce({ count: 0 });
    mocks.deleteResume.mockRejectedValueOnce(new Error('storage unavailable'));
    expect((await POST(request())).status).toBe(409);
    expect(mocks.cleanupUpdate).toHaveBeenCalledWith({
      where: { id: 'request', status: { not: 'OPEN' } },
      data: { resumeObjectKey: 'resumes/key.pdf', cleanupLastAttemptAt: null },
    });
  });

  it('reports concurrent unique conflicts and other transaction failures', async () => {
    mocks.jobs.mockRejectedValueOnce({ code: 'P2002' });
    expect((await POST(request())).status).toBe(409);
    mocks.jobs.mockRejectedValueOnce(new Error('database unavailable'));
    expect((await POST(request())).status).toBe(503);
  });
});
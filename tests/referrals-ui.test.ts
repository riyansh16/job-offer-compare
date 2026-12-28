import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), findMany: vi.fn(), companies: vi.fn(), companyBySlug: vi.fn(), providerApplications: vi.fn(), providerInbox: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock('react-dom', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-dom')>();
  return {
    ...actual,
    useFormState: () => [{}, vi.fn()],
    useFormStatus: () => ({ pending: false }),
  };
});
vi.mock('@/lib/auth', () => ({ auth: mocks.auth }));
vi.mock('@/lib/db', () => ({ prisma: {
  referralRequest: { findMany: mocks.findMany },
  company: { findMany: mocks.companies, findUnique: mocks.companyBySlug },
  referralProviderApplication: { findMany: mocks.providerApplications },
} }));
vi.mock('../src/app/referrals/providers/inbox/inbox-data', () => ({ getProviderInbox: mocks.providerInbox }));

import { ReferralRequestList } from '../src/components/ReferralRequestList';
import { ReferralProviderForm } from '../src/components/ReferralProviderForm';
import ReferralsPage from '../src/app/referrals/page';
import ReferralRequestFormPage from '../src/app/referrals/request/page';
import CompanyReferralRequestPage from '../src/app/referrals/request/[slug]/page';

describe('referrals hub', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('REFERRAL_REQUESTS_ENABLED', 'false');
    vi.stubEnv('REFERRAL_PROVIDER_PORTAL_ENABLED', 'false');
    mocks.auth.mockResolvedValue({ user: { id: 'candidate' } });
    mocks.findMany.mockResolvedValue([]);
    mocks.providerApplications.mockResolvedValue([]);
    mocks.providerInbox.mockResolvedValue({ status: 'disabled' });
    mocks.companyBySlug.mockResolvedValue({
      name: 'Microsoft', slug: 'microsoft', referralProviderApplications: [],
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('offers a direct company-selection entry and keeps referral requests unavailable while listing an empty history', async () => {
    const markup = renderToStaticMarkup(await ReferralsPage());
    expect(markup).toContain('Request a referral');
    expect(markup).toMatch(/<button[^>]*disabled[^>]*>Request a referral<\/button>/);
    expect(markup).toContain('Coming soon');
    expect(markup).toContain('href="/referrals/providers/apply"');
    expect(markup).toContain('Apply to offer referrals');
    expect(markup).toContain('Offer referrals');
    expect(markup).toContain('My referral requests');
    expect(markup).toContain('No referral requests yet.');
    expect(markup).toContain('Requests for your companies');
    expect(markup).toContain('Company requests are currently unavailable.');
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { candidateId: 'candidate' } }));
  });

  it('links enabled referral requests to the general request form', async () => {
    vi.stubEnv('REFERRAL_REQUESTS_ENABLED', 'true');
    const markup = renderToStaticMarkup(await ReferralsPage());
    expect(markup).toContain('href="/referrals/request"');
  });

  it('routes the request entry to a form listing only companies with approved providers', async () => {
    vi.stubEnv('REFERRAL_REQUESTS_ENABLED', 'true');
    mocks.companies.mockResolvedValue([{ name: 'Microsoft', slug: 'microsoft' }]);
    const markup = renderToStaticMarkup(await ReferralRequestFormPage());

    expect(markup).toContain('Request a referral');
    expect(markup).toContain('Company <span aria-hidden="true">*</span>');
    expect(markup).toContain('<option value="microsoft">Microsoft</option>');
    expect(markup).toContain('Submit referral request');
    expect(markup).not.toMatch(/assess/i);
    expect(markup).toContain('Only companies with an approved referral provider are listed.');
    expect(markup).toContain('href="/referrals/providers/apply"');
    expect(mocks.companies).toHaveBeenCalledWith({
      where: { referralProviderApplications: { some: { status: 'APPROVED' } } },
      orderBy: { name: 'asc' },
      select: { name: true, slug: true },
    });
  });

  it('links provider applications when no companies have approved providers', async () => {
    vi.stubEnv('REFERRAL_REQUESTS_ENABLED', 'true');
    mocks.companies.mockResolvedValue([]);
    const markup = renderToStaticMarkup(await ReferralRequestFormPage());
    expect(markup).toContain('No referral providers available');
    expect(markup).toContain('href="/referrals/providers/apply"');
  });

  it('links to a company-specific provider application when that company has no approved provider', async () => {
    vi.stubEnv('REFERRAL_REQUESTS_ENABLED', 'true');
    const markup = renderToStaticMarkup(await CompanyReferralRequestPage({
      params: Promise.resolve({ slug: 'microsoft' }),
    }));
    expect(markup).toContain('No referral provider is currently available for this company.');
    expect(markup).toContain('href="/referrals/providers/apply/microsoft"');
  });

  it('shows incoming requests from approved companies with company labels', async () => {
    mocks.providerInbox.mockResolvedValue({ status: 'ready', jobs: [
      { id: 'incoming-job', url: 'https://example.com/job', companyName: 'Acme' },
    ] });
    const markup = renderToStaticMarkup(await ReferralsPage());
    expect(markup).toContain('Requests for your companies');
    expect(markup).toContain('Acme');
    expect(markup).toContain('https://example.com/job');
  });

  it('renders company, name, account email, and LinkedIn fields on provider application form', () => {
    const markup = renderToStaticMarkup(createElement(ReferralProviderForm, {
      companies: [{ name: 'Acme', slug: 'acme' }],
      email: 'jane@example.com',
      name: 'Jane Doe',
    }));
    expect(markup).toContain('Company');
    expect(markup).toContain('name="companySlug"');
    expect(markup).toContain('name="name"');
    expect(markup).toContain('jane@example.com');
    expect(markup).toContain('name="linkedinUrl"');
  });

  it('renders only the supplied candidate request details and an open-request withdrawal control', () => {
    const markup = renderToStaticMarkup(createElement(ReferralRequestList, { requests: [{
      id: 'request',
      status: 'OPEN',
      createdAt: '2026-12-27T00:00:00.000Z',
      expiresAt: '2027-01-26T00:00:00.000Z',
      company: { name: 'Example Co', slug: 'example-co' },
      jobs: [{ id: 'job', url: 'https://example.com/job', status: 'OPEN' }],
    }] }));
    expect(markup).toContain('Example Co');
    expect(markup).toContain('Awaiting provider');
    expect(markup).toContain('Withdraw request');
    expect(markup).not.toContain('resumeObjectKey');
  });
});
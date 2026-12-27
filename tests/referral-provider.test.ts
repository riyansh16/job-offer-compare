import { describe, expect, it } from 'vitest';
import { linkedInProfile, providerApplicationSchema, providerDecisionsSchema } from '../src/lib/referrals/provider-validation';

describe('referral provider application validation', () => {
  it('accepts a LinkedIn profile and trims the name', () => {
    expect(providerApplicationSchema.parse({ name: '  Jane Doe  ', linkedinUrl: 'https://www.linkedin.com/in/jane-doe' }).name).toBe('Jane Doe');
  });

  it.each([
    'https://linkedin.com.evil.example/in/name',
    'https://linkedin.com@evil.example/in/name',
    'http://www.linkedin.com/in/name',
    'https://www.linkedin.com/company/example',
    'https://www.linkedin.com/in/name?redirect=example',
  ])('rejects invalid profile URL %s', (url) => {
    expect(linkedInProfile.safeParse(url).success).toBe(false);
  });

  it('rejects duplicate decisions and pending status', () => {
    const decision = { applicationId: 'id', companySlug: 'company', email: 'person@example.com', linkedinUrl: 'https://linkedin.com/in/person', expectedStatus: 'PENDING', expectedUpdatedAt: '2026-12-27T00:00:00.000Z', status: 'APPROVED' };
    expect(providerDecisionsSchema.safeParse([decision, decision]).success).toBe(false);
    expect(providerDecisionsSchema.safeParse([{ ...decision, status: 'PENDING' }]).success).toBe(false);
    expect(providerDecisionsSchema.safeParse([decision]).success).toBe(true);
    expect(providerDecisionsSchema.safeParse([{ ...decision, expectedUpdatedAt: 'yesterday' }]).success).toBe(false);
  });
});
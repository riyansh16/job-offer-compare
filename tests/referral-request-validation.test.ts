import { describe, expect, it } from 'vitest';
import { referralJobLinksSchema } from '../src/lib/referrals/request-validation';

describe('referral job links', () => {
  it('accepts and normalizes one to three HTTPS links', () => {
    expect(referralJobLinksSchema.parse(['  https://EXAMPLE.com/jobs/1#details  '])).toEqual(['https://example.com/jobs/1']);
    expect(referralJobLinksSchema.safeParse(['https://example.com/1', 'https://example.com/2', 'https://example.com/3']).success).toBe(true);
  });

  it('rejects no links, more than three links, and duplicate links', () => {
    expect(referralJobLinksSchema.safeParse([]).success).toBe(false);
    expect(referralJobLinksSchema.safeParse(['https://example.com/1', 'https://example.com/2', 'https://example.com/3', 'https://example.com/4']).success).toBe(false);
    expect(referralJobLinksSchema.safeParse(['https://example.com/job#one', 'https://EXAMPLE.com/job#two']).success).toBe(false);
  });

  it.each(['http://example.com/job', 'https://user:password@example.com/job', 'https://example.com:8443/job', 'not a url'])('rejects invalid URL %s', (url) => {
    expect(referralJobLinksSchema.safeParse([url]).success).toBe(false);
  });

  it('rejects URLs that become too long after normalization', () => {
    expect(referralJobLinksSchema.safeParse([`https://example.com/${'é'.repeat(500)}`]).success).toBe(false);
  });
});
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('openai', () => ({
  default: class { static APIError = class extends Error {}; chat = { completions: { create } }; },
}));

import { assessReferralJob, validateAssessment } from '../src/lib/referrals/assessment';

describe('referral assessment quote correction', () => {
  const job = 'Example Corp is hiring. Required Qualifications: 3 years of TypeScript experience. Preferred Qualifications: GraphQL.';
  const resume = 'Worked with TypeScript for 4 years.';
  const reply = (evidence: string) => ({ choices: [{ message: { content: JSON.stringify({
    status: 'LIKELY_FIT', matches: [{ requirement: '3 years of TypeScript experience', evidence: [evidence] }], gaps: [],
  }) } }] });

  beforeEach(() => {
    create.mockReset();
    vi.stubEnv('AZURE_OPENAI_ENDPOINT', 'https://example.openai.azure.com');
    vi.stubEnv('AZURE_OPENAI_API_KEY', 'test-key');
    vi.stubEnv('AZURE_OPENAI_DEPLOYMENT', 'test-model');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('does not ask again when every quote is exact', async () => {
    create.mockResolvedValue(reply('TypeScript for 4 years'));
    expect((await assessReferralJob('Example Corp', job, resume)).status).toBe('LIKELY_FIT');
    expect(create).toHaveBeenCalledOnce();
  });

  it('asks once for exact quotes and accepts the corrected answer', async () => {
    create.mockResolvedValueOnce(reply('Four years using TypeScript')).mockResolvedValueOnce(reply('TypeScript for 4 years'));
    expect((await assessReferralJob('Example Corp', job, resume)).status).toBe('LIKELY_FIT');
    expect(create.mock.calls[1][0].messages.at(-1).content).toContain('Four years using TypeScript');
  });

  it('stays unverified after one failed correction', async () => {
    create.mockResolvedValue(reply('Four years using TypeScript'));
    expect((await assessReferralJob('Example Corp', job, resume)).status).toBe('UNVERIFIED');
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe('referral assessment validation', () => {
  const company = 'Example Corp';
  const job = 'Example Corp is hiring. Required Qualifications: Requires 3 years of TypeScript experience. Preferred Qualifications: GraphQL experience.';
  const resume = 'Worked with TypeScript for 4 years.';
  const match = { requirement: '3 years of TypeScript experience', evidence: ['TypeScript for 4 years'] };

  it('matches quotes despite PDF bullets, hyphens, ligatures and line breaks', () => {
    const pdfText = '• Built an event\u2010driven plat- form in TypeScript • Re\uFB01ned caching work\uFB02ows for 4 years';
    const evidence = ['Built an event-driven platform in TypeScript', 'Refined caching workflows for 4 years'];
    const result = validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, evidence }], gaps: [] }, company, job, pdfText);
    expect(result.status).toBe('LIKELY_FIT');
    expect(result.matches[0].evidence).toBe(evidence.join(' … '));
  });

  it('accepts many quotes, shows only the first few, and still checks all of them', () => {
    const evidence = Array.from({ length: 9 }, () => 'TypeScript for 4 years');
    const result = validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, evidence }], gaps: [] }, company, job, resume);
    expect(result.status).toBe('LIKELY_FIT');
    expect(result.matches[0].evidence.split(' … ')).toHaveLength(4);
    const invented = [...evidence, 'Led a team of 20 engineers'];
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, evidence: invented }], gaps: [] }, company, job, resume).status).toBe('UNVERIFIED');
  });

  it('never reports a likely fit while a required qualification is missing', () => {
    const twoRequirements = job.replace(' Preferred', ' 2+ years providing technical leadership. Preferred');
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [match], gaps: [] }, company, twoRequirements, resume).status).toBe('UNVERIFIED');
    const result = validateAssessment({ status: 'LIKELY_FIT', matches: [match], gaps: ['Degree in Computer Science'] }, company, job, resume);
    expect(result.status).toBe('NOT_LIKELY_FIT');
    expect(result.gaps).toEqual(['Degree in Computer Science']);
  });

  it('does not let one match cover two separately listed requirements', () => {
    const listed = 'Example Corp Required Qualifications:\n3 years of TypeScript experience\n2+ years providing technical leadership\nPreferred Qualifications: GraphQL';
    const requirement = '3 years of TypeScript experience 2+ years providing technical leadership';
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, requirement }], gaps: [] }, company, listed, resume).status).toBe('UNVERIFIED');
  });

  it('ignores blank quotes when a real quote remains', () => {
    const result = validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, evidence: [...match.evidence, ''] }], gaps: [] }, company, job, resume);
    expect(result.matches[0].evidence).toBe('TypeScript for 4 years');
  });

  it('rejects a match when any one of its quotes is not in the resume', () => {
    const evidence = ['TypeScript for 4 years', 'Led a team of 20 engineers'];
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, evidence }], gaps: [] }, company, job, resume).status).toBe('UNVERIFIED');
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, evidence: [' '] }], gaps: [] }, company, job, resume).status).toBe('UNVERIFIED');
  });

  it('accepts a likely match only when both quotations are present', () => {
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [match], gaps: [] }, company, job, resume).status).toBe('LIKELY_FIT');
  });

  it('fails closed for missing evidence, unsupported claims, and missing employer', () => {
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [], gaps: [] }, company, job, resume).status).toBe('UNVERIFIED');
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [{ ...match, evidence: ['10 years'] }], gaps: [] }, company, job, resume).status).toBe('UNVERIFIED');
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [match], gaps: [] }, 'Different Corp', job, resume).status).toBe('UNVERIFIED');
  });

  it('accepts only citations from the required section, never preferred qualifications', () => {
    expect(validateAssessment({
      status: 'LIKELY_FIT',
      matches: [{ requirement: 'GraphQL experience', evidence: ['TypeScript for 4 years'] }],
      gaps: [],
    }, company, job, resume).status).toBe('UNVERIFIED');
  });

  it('fails closed when the posting has no clear required-qualifications section', () => {
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: [match], gaps: [] }, company,
      'Example Corp is hiring. Requires 3 years of TypeScript experience.', resume).status).toBe('UNVERIFIED');
  });

  it('fails closed for invalid model output', () => {
    expect(validateAssessment({ status: 'LIKELY_FIT', matches: 'yes', gaps: [] }, company, job, resume).status).toBe('UNVERIFIED');
    expect(validateAssessment(null, company, job, resume).status).toBe('UNVERIFIED');
  });
});
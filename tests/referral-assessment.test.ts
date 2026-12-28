import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.hoisted(() => vi.fn());
vi.mock('openai', () => ({
  default: class { static APIError = class extends Error {}; chat = { completions: { create } }; },
}));

import { assessReferralJob, validateAssessment } from '../src/lib/referrals/assessment';

const company = 'Example Corp';
const resume = 'Worked with TypeScript for 4 years. Mentored 3 engineers. Jan 2020 – Dec 2023';
const workPeriods = [{ start: '2020-01', end: '2023-12' }];
const twoItems = 'Example Corp\nQualifications Required Qualifications:\n3 years of TypeScript experience\nStrong communication skills\nPreferred Qualifications:\nGraphQL';
const met = (item: number, ...evidence: string[]) => ({ item, verdict: 'MET', evidence });
const notMet = (item: number) => ({ item, verdict: 'NOT_MET', evidence: [] });
const notCheckable = (item: number) => ({ item, verdict: 'NOT_CHECKABLE', evidence: [] });
const validate = (job: string, results: unknown[], text = resume) => validateAssessment({ workPeriods, results }, company, job, text);

describe('referral assessment correction', () => {
  const reply = (...results: unknown[]) => ({ choices: [{ message: { content: JSON.stringify({ workPeriods, results }) } }] });

  beforeEach(() => {
    create.mockReset();
    vi.stubEnv('AZURE_OPENAI_ENDPOINT', 'https://example.openai.azure.com');
    vi.stubEnv('AZURE_OPENAI_API_KEY', 'test-key');
    vi.stubEnv('AZURE_OPENAI_DEPLOYMENT', 'test-model');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('does not ask again when the answer is complete and exact', async () => {
    create.mockResolvedValue(reply(met(1, 'TypeScript for 4 years'), notCheckable(2)));
    expect((await assessReferralJob(company, twoItems, resume)).status).toBe('LIKELY_FIT');
    expect(create).toHaveBeenCalledOnce();
  });

  it('asks once to fix inexact quotes and missing items', async () => {
    create.mockResolvedValueOnce(reply(met(1, 'Four years using TypeScript')))
      .mockResolvedValueOnce(reply(met(1, 'TypeScript for 4 years'), notCheckable(2)));
    expect((await assessReferralJob(company, twoItems, resume)).status).toBe('LIKELY_FIT');
    const correction = create.mock.calls[1][0].messages.at(-1).content;
    expect(correction).toContain('Four years using TypeScript');
    expect(correction).toContain('no result: 2');
  });

  it('treats a quote that is still wrong as a gap instead of discarding the assessment', async () => {
    create.mockResolvedValue(reply(met(1, 'Four years using TypeScript'), notCheckable(2)));
    const result = await assessReferralJob(company, twoItems, resume);
    expect(result).toMatchObject({ status: 'NOT_LIKELY_FIT', reasons: ['3 years of TypeScript experience'] });
    expect(create).toHaveBeenCalledTimes(2);
  });
});

describe('referral assessment validation', () => {
  it('does not hold unprovable requirements against the candidate', () => {
    expect(validate(twoItems, [met(1, 'TypeScript for 4 years'), notCheckable(2)])).toEqual({ status: 'LIKELY_FIT', reasons: [] });
  });

  it('accepts a role with only smaller gaps', () => {
    const quote = 'TypeScript for 4 years';
    for (const results of [
      [met(1, quote), notMet(2)],
      [met(1, quote)],
      [met(1, quote), notCheckable(2), notMet(2)],
      [met(1, quote), met(2)],
      [met(1, quote), met(2, 'Led a team of 20 engineers')],
    ]) expect(validate(twoItems, results)).toEqual({ status: 'LIKELY_FIT', reasons: [] });
  });

  it('blocks when a degree or experience requirement is unmet, skipped or called uncheckable', () => {
    const job = 'Example Corp Required Qualifications:\nBachelor\'s Degree in Computer Science\nExperience with TypeScript\nPreferred Qualifications:\nMBA';
    const skill = met(2, 'TypeScript for 4 years');
    for (const results of [[notMet(1), skill], [skill], [notCheckable(1), skill]]) {
      expect(validate(job, results)).toMatchObject({ status: 'NOT_LIKELY_FIT', reasons: ["Bachelor's Degree in Computer Science"] });
    }
  });

  it('blocks on any gap when the posting states no degree or years', () => {
    const job = 'Example Corp Required Qualifications:\nExperience with TypeScript\nExperience with Kubernetes\nPreferred Qualifications:\nMBA';
    expect(validate(job, [met(1, 'TypeScript for 4 years'), notMet(2)]).status).toBe('NOT_LIKELY_FIT');
  });

  it('checks required years against the resume dates instead of trusting the model', () => {
    const status = (requirement: string, periods: { start: string; end: string }[]) => validateAssessment(
      { workPeriods: periods, results: [met(1, 'Mentored 3 engineers')] }, company,
      `Example Corp Required Qualifications:\n${requirement}\nPreferred Qualifications:\nMBA`, resume, new Date('2024-06-15T00:00:00Z'),
    ).status;
    expect(status('Degree AND 4+ years coding OR equivalent experience', workPeriods)).toBe('LIKELY_FIT');
    expect(status('Degree AND 5+ years coding OR equivalent experience', workPeriods)).toBe('NOT_LIKELY_FIT');
    expect(status("Bachelor's Degree AND 8+ years coding OR Master's Degree AND 3+ years coding", workPeriods)).toBe('LIKELY_FIT');
    expect(status('5+ years coding', [...workPeriods, ...workPeriods])).toBe('NOT_LIKELY_FIT');
    expect(status('4+ years coding', [{ start: '2010-01', end: 'Present' }])).toBe('NOT_LIKELY_FIT');
    expect(status('4+ years coding', [{ start: '2020-01', end: 'Present' }])).toBe('LIKELY_FIT');
  });

  it('accepts real quotes despite PDF formatting and rejects invented ones', () => {
    const pdfText = '\u2022 Built an event\u2010driven plat- form in TypeScript \u2022 Re\uFB01ned caching work\uFB02ows 2020 2023';
    for (const quote of ['Built an event-driven platform in TypeScript', 'Refined caching workflows']) {
      expect(validate(twoItems, [met(1, 'Invented quote here', quote), notCheckable(2)], pdfText).status).toBe('LIKELY_FIT');
    }
    expect(validate(twoItems, [met(1, 'Invented quote here'), notCheckable(2)], pdfText).status).toBe('NOT_LIKELY_FIT');
  });

  it('is unverified only when nothing can be checked, the employer differs, or the output is invalid', () => {
    expect(validate(twoItems, [met(1, 'Invented quote here'), notCheckable(2)]).status).toBe('NOT_LIKELY_FIT');
    expect(validate(twoItems.replace('3 years of ', ''), [notCheckable(1), notCheckable(2)]).status).toBe('UNVERIFIED');
    expect(validateAssessment({ workPeriods, results: [met(1, 'TypeScript for 4 years')] }, 'Other Corp', twoItems, resume).status).toBe('UNVERIFIED');
    expect(validateAssessment({ results: 'yes' }, company, twoItems, resume).status).toBe('UNVERIFIED');
    expect(validate('Example Corp is hiring. Requires TypeScript.', [met(1, 'TypeScript')]).status).toBe('UNVERIFIED');
  });
});

describe('required qualification sections', () => {
  const items = (job: string) => validate(job, []).reasons;

  it('reads a plain Qualifications heading and leaves out optional items', () => {
    expect(items('Example Corp Responsibilities\nBuild services\nQualifications\nDegree in Computer Science OR equivalent experience\n3+ years shipping cloud applications\nExperience with Azure is preferred\nOpen source experience is a plus\nThis position will be open for a minimum of 5 days'))
      .toEqual(['Degree in Computer Science OR equivalent experience', '3+ years shipping cloud applications']);
  });

  it('keeps an alternative with its requirement', () => {
    expect(items('Example Corp Required Qualifications:\n8+ years in partner management\nOR equivalent experience\nPreferred Qualifications:\nMBA'))
      .toEqual(['8+ years in partner management OR equivalent experience']);
  });

  it('does not end a section at an ordinary word such as responsibilities', () => {
    expect(items('Example Corp Required/Minimum Qualifications:\n5+ years with budget responsibilities.\n2+ years of sales experience\nAdditional or preferred qualifications\nMBA'))
      .toEqual(['5+ years with budget responsibilities.', '2+ years of sales experience']);
  });
});

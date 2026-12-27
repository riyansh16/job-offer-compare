import { z } from 'zod';

export const linkedInProfile = z.string().trim().max(500).url().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      !url.username && !url.password && !url.port &&
      ['linkedin.com', 'www.linkedin.com'].includes(url.hostname.toLowerCase()) &&
      /^\/in\/[^/]+\/?$/.test(url.pathname) && !url.search && !url.hash;
  } catch {
    return false;
  }
}, 'Enter a LinkedIn profile URL, such as https://www.linkedin.com/in/name.');

export const providerApplicationSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(120),
  linkedinUrl: linkedInProfile,
});

export const providerDecisionsSchema = z.array(z.object({
  applicationId: z.string().min(1),
  companySlug: z.string().min(1),
  email: z.string().trim().email(),
  linkedinUrl: linkedInProfile,
  expectedStatus: z.enum(['PENDING', 'APPROVED', 'REVOKED']),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  status: z.enum(['APPROVED', 'REVOKED']),
})).min(1).refine(
  (decisions) => new Set(decisions.map((decision) => decision.applicationId)).size === decisions.length,
  'Each application may appear only once.',
);
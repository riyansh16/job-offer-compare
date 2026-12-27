import { z } from 'zod';

const jobUrlSchema = z.string().trim().min(1).max(2048).transform((value, context) => {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !url.hostname) {
      throw new Error('Invalid job URL');
    }
    url.hash = '';
    const normalized = url.toString();
    if (normalized.length > 2048) throw new Error('Job URL is too long');
    return normalized;
  } catch {
    context.addIssue({ code: 'custom', message: 'Enter a valid HTTPS job link without credentials.' });
    return z.NEVER;
  }
});

export const referralJobLinksSchema = z.array(jobUrlSchema).min(1).max(3).refine(
  (links) => new Set(links).size === links.length,
  'Enter a different link for each job.',
);
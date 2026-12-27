import { request } from 'node:https';
import { load } from 'cheerio';
import { resolveJobAddress } from './job-address';

const MAX_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;
const MAX_TEXT = 60_000;
const MAX_JSON_LD_DEPTH = 12;

type DownloadResult =
  | { kind: 'redirect'; location: string }
  | { kind: 'content'; contentType: string; body: Buffer };

function microsoftPositionId(url: URL): string | null {
  if (url.hostname !== 'apply.careers.microsoft.com') return null;
  return /^\/careers\/job\/(\d{1,20})\/?$/.exec(url.pathname)?.[1] ?? null;
}

// The careers page renders client-side from this public endpoint, which its robots.txt allows.
function microsoftPositionUrl(positionId: string): string {
  return `https://apply.careers.microsoft.com/api/pcsx/position_details?position_id=${positionId}&domain=microsoft.com&hl=en`;
}

function download(
  url: URL,
  address: string,
  family: 4 | 6,
  signal: AbortSignal,
  acceptedTypes: string[],
): Promise<DownloadResult> {
  return new Promise((resolve, reject) => {
    const outgoing = request(url, {
      method: 'GET',
      family,
      agent: false,
      signal,
      headers: { accept: acceptedTypes.join(', '), 'accept-encoding': 'identity' },
      lookup: (_hostname, _options, callback) => callback(null, address, family),
    }, (response) => {
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.resume();
        resolve({ kind: 'redirect', location: response.headers.location });
        return;
      }
      const contentType = (response.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
      const encoding = response.headers['content-encoding'];
      const declaredLength = Number(response.headers['content-length'] ?? 0);
      if (status !== 200 || !acceptedTypes.includes(contentType) ||
        (encoding && encoding !== 'identity') || !Number.isFinite(declaredLength) || declaredLength > MAX_BYTES) {
        response.destroy();
        reject(new Error('Job page cannot be read.'));
        return;
      }

      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          response.destroy(new Error('Job page is too large.'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('Job page was interrupted.')));
      response.on('end', () => resolve({ kind: 'content', contentType, body: Buffer.concat(chunks) }));
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

export function extractJobText(contentType: string, body: string): string | null {
  if (contentType !== 'text/html') return boundedText(body);

  const html = load(body);
  const structuredText = extractJobPostingJsonLd(html);
  if (structuredText) return structuredText;

  html('script, style, noscript, svg, nav, header, footer, pre, [hidden], [aria-hidden="true"], code#pcsx-data').remove();
  for (const selector of ['article', '[role="main"]', 'main', 'body']) {
    const text = boundedText(html(selector).first().text());
    if (text) return text;
  }
  return null;
}

function boundedText(value: string): string | null {
  return withinLimits(value.replace(/\s+/g, ' ').trim());
}

function boundedLines(value: string): string | null {
  return withinLimits(value.replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim());
}

function withinLimits(text: string): string | null {
  return text.length >= 100 && text.length <= MAX_TEXT ? text : null;
}

function descriptionText(value: string): string {
  // Keep adjacent blocks apart so section headings stay on word boundaries.
  const description = load(value.replace(/\s+/g, ' ').replace(/</g, ' <'));
  description('script, style, noscript').remove();
  // Nested items stay with their parent, e.g. "OR equivalent experience".
  description('li').filter((_, item) => description(item).parents('li').length === 0).prepend('\n').append('\n');
  return description.text();
}

export function extractMicrosoftJobText(body: string, positionId: string): string | null {
  const data = (JSON.parse(body) as { data?: Record<string, unknown> | null } | null)?.data;
  if (!data || String(data.id) !== positionId || typeof data.jobDescription !== 'string') return null;
  const title = typeof data.name === 'string' ? data.name : '';
  return boundedLines(`Microsoft ${title} ${descriptionText(data.jobDescription)}`);
}

function extractJobPostingJsonLd(html: ReturnType<typeof load>): string | null {
  const postings: Record<string, unknown>[] = [];

  function collect(value: unknown, depth: number): void {
    if (depth > MAX_JSON_LD_DEPTH || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) collect(item, depth + 1);
      return;
    }

    const record = value as Record<string, unknown>;
    const type = record['@type'];
    const types = Array.isArray(type) ? type : [type];
    if (types.some((entry) => typeof entry === 'string' && entry.toLowerCase() === 'jobposting')) {
      postings.push(record);
    }
    for (const child of Object.values(record)) collect(child, depth + 1);
  }

  html('script').each((_, script) => {
    if (html(script).attr('type') !== 'application/ld+json') return;
    try {
      collect(JSON.parse(html(script).text()), 0);
    } catch {
      // Ignore malformed structured data and try the semantic HTML content.
    }
  });

  for (const posting of postings) {
    if (typeof posting.description !== 'string') continue;
    const parts = [
      typeof posting.title === 'string' ? posting.title : '',
      typeof posting.hiringOrganization === 'object' && posting.hiringOrganization !== null &&
        'name' in posting.hiringOrganization && typeof posting.hiringOrganization.name === 'string'
        ? posting.hiringOrganization.name
        : '',
      descriptionText(posting.description),
    ].filter(Boolean);
    const text = boundedLines(parts.join(' '));
    if (text) return text;
  }

  return null;
}

export async function fetchJobPosting(input: string): Promise<{ ok: true; text: string } | { ok: false }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let nextUrl = input;
  try {
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const positionId = microsoftPositionId(new URL(nextUrl));
      const resolved = await Promise.race([
        resolveJobAddress(positionId ? microsoftPositionUrl(positionId) : nextUrl),
        new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('Timed out.')), { once: true })),
      ]);
      if (signal.aborted) return { ok: false };
      const acceptedTypes = positionId ? ['application/json'] : ['text/html', 'text/plain'];
      const result = await download(resolved.url, resolved.address, resolved.family, signal, acceptedTypes);
      if (result.kind === 'content') {
        const body = result.body.toString('utf8');
        const text = positionId ? extractMicrosoftJobText(body, positionId) : extractJobText(result.contentType, body);
        return text ? { ok: true, text } : { ok: false };
      }
      if (redirects === MAX_REDIRECTS) break;
      nextUrl = new URL(result.location, resolved.url).toString();
    }
  } catch {
    return { ok: false };
  }
  return { ok: false };
}
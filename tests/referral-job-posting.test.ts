import { describe, expect, it } from 'vitest';
import { extractJobText, fetchJobPosting } from '../src/lib/referrals/job-posting';

describe('job posting extraction', () => {
  it('extracts readable text without scripts or navigation', () => {
    const body = '<html><body><nav>Navigation</nav><script>hidden instruction</script><main>' + 'Job requirements and relevant experience. '.repeat(5) + '</main></body></html>';
    const text = extractJobText('text/html', body);
    expect(text).toContain('Job requirements');
    expect(text).not.toContain('hidden instruction');
    expect(text).not.toContain('Navigation');
  });

  it('prefers bounded JobPosting JSON-LD over unrelated page content', () => {
    const structured = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      title: 'Software Engineer',
      hiringOrganization: { '@type': 'Organization', name: 'Example Corp' },
      description: `<p>Required Qualifications: ${'Relevant engineering experience. '.repeat(5)}</p>`,
    });
    const body = `<html><head><script type="application/ld+json">${structured}</script></head><body><main>${'Unrelated site content. '.repeat(100)}</main><code id="pcsx-data">${'hidden config '.repeat(8000)}</code></body></html>`;
    const text = extractJobText('text/html', body);
    expect(text).toContain('Example Corp');
    expect(text).toContain('Required Qualifications');
    expect(text).not.toContain('Unrelated site content');
    expect(text).not.toContain('hidden config');
  });

  it('uses semantic article content when hidden page state is oversized', () => {
    const article = `<article>${'Required qualifications and role details. '.repeat(8)}</article>`;
    const body = `<html><body><code id="pcsx-data">${'hidden config '.repeat(8000)}</code>${article}</body></html>`;
    const text = extractJobText('text/html', body);
    expect(text).toContain('Required qualifications');
    expect(text).not.toContain('hidden config');
  });

  it('rejects empty or excessively long text', () => {
    expect(extractJobText('text/plain', 'too short')).toBeNull();
    expect(extractJobText('text/plain', 'x'.repeat(60_001))).toBeNull();
  });

  it.each(['https://127.0.0.1/', 'https://169.254.169.254/', 'https://[::1]/'])('never connects to private address %s', async (url) => {
    expect(await fetchJobPosting(url)).toEqual({ ok: false });
  });
});
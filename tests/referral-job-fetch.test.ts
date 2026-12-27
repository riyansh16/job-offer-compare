import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));

vi.mock('node:dns/promises', () => ({ lookup: mocks.lookup }));
vi.mock('node:https', () => ({ request: mocks.request }));

import { fetchJobPosting } from '../src/lib/referrals/job-posting';

type ResponseSpec = { status: number; headers: Record<string, string>; body?: string };

function respondWith(...responses: ResponseSpec[]) {
  mocks.request.mockImplementation((_url, _options, callback) => {
    const outgoing = new EventEmitter() as EventEmitter & { end: () => void };
    outgoing.end = () => queueMicrotask(() => {
      const spec = responses.shift();
      if (!spec) throw new Error('Unexpected request');
      const response = new PassThrough() as PassThrough & { statusCode: number; headers: Record<string, string> };
      response.statusCode = spec.status;
      response.headers = spec.headers;
      callback(response);
      response.end(spec.body ?? '');
    });
    return outgoing;
  });
}

describe('guarded job page fetching', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.lookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }]);
  });

  it('pins the connection to the validated IP address', async () => {
    respondWith({ status: 200, headers: { 'content-type': 'text/plain' }, body: 'Job requirements and experience. '.repeat(5) });
    expect((await fetchJobPosting('https://example.com/job')).ok).toBe(true);
    const options = mocks.request.mock.calls[0][1];
    const callback = vi.fn();
    options.lookup('example.com', {}, callback);
    expect(callback).toHaveBeenCalledWith(null, '8.8.8.8', 4);
    expect(options.family).toBe(4);
  });

  it('reads Microsoft postings from the public careers endpoint', async () => {
    const jobDescription = `<b>Required Qualifications:</b><ul><li>${'3+ years building production software. '.repeat(4)}<ul><li>OR equivalent experience</li></ul></li><li>2+ years of leadership</li></ul><b>Preferred Qualifications:</b><p>Distributed systems</p>`;
    respondWith({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: { id: 1970393557041948, name: 'Software Engineer II', jobDescription } }),
    });
    const result = await fetchJobPosting('https://apply.careers.microsoft.com/careers/job/1970393557041948?domain=microsoft.com&hl=en');
    expect(result).toEqual({ ok: true, text: expect.stringMatching(/^Microsoft Software Engineer II Required Qualifications:\n3\+ years .+ OR equivalent experience\n2\+ years of leadership\nPreferred Qualifications:/) });
    expect(String(mocks.request.mock.calls[0][0])).toBe('https://apply.careers.microsoft.com/api/pcsx/position_details?position_id=1970393557041948&domain=microsoft.com&hl=en');
  });

  it('rejects a Microsoft response for a different job', async () => {
    respondWith({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: { id: 1, name: 'Other', jobDescription: 'Required Qualifications: experience. '.repeat(5) } }),
    });
    expect(await fetchJobPosting('https://apply.careers.microsoft.com/careers/job/1970393557041948')).toEqual({ ok: false });
  });

  it('does not accept JSON from other hosts', async () => {
    respondWith({ status: 200, headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(await fetchJobPosting('https://example.com/careers/job/123')).toEqual({ ok: false });
  });

  it('rechecks redirects and never connects to an internal address', async () => {
    respondWith({ status: 302, headers: { location: 'https://127.0.0.1/admin' } });
    expect(await fetchJobPosting('https://example.com/job')).toEqual({ ok: false });
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });

  it('rejects mixed DNS answers before connecting', async () => {
    mocks.lookup.mockResolvedValue([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.1', family: 4 }]);
    expect(await fetchJobPosting('https://example.com/job')).toEqual({ ok: false });
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it('rejects too many redirects and oversized responses', async () => {
    respondWith(...Array.from({ length: 4 }, () => ({ status: 302, headers: { location: '/next' } })));
    expect(await fetchJobPosting('https://example.com/job')).toEqual({ ok: false });
    expect(mocks.request).toHaveBeenCalledTimes(4);
    respondWith({ status: 200, headers: { 'content-type': 'text/plain', 'content-length': '1048577' } });
    expect(await fetchJobPosting('https://example.com/job')).toEqual({ ok: false });
  });
});
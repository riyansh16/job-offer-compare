import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDocumentProxy: vi.fn(),
  extractText: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('unpdf', () => ({ getDocumentProxy: mocks.getDocumentProxy, extractText: mocks.extractText }));

import { extractResumeText } from '../src/lib/referrals/resume';

describe('resume extraction', () => {
  const pdf = Buffer.from('%PDF-1.7 example');

  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getDocumentProxy.mockResolvedValue({ numPages: 2, destroy: mocks.destroy });
    mocks.extractText.mockResolvedValue({ text: 'Relevant experience and skills '.repeat(3) });
  });

  it('extracts readable text locally and releases the document', async () => {
    expect(await extractResumeText(pdf, 'application/pdf')).toEqual({ ok: true, text: 'Relevant experience and skills '.repeat(3).trim() });
    expect(mocks.destroy).toHaveBeenCalledOnce();
  });

  it('rejects invalid file types, signatures, and oversized files', async () => {
    expect((await extractResumeText(pdf, 'image/png')).ok).toBe(false);
    expect((await extractResumeText(Buffer.from('not a PDF'), 'application/pdf')).ok).toBe(false);
    const largePdf = Buffer.alloc(10 * 1024 * 1024 + 1);
    pdf.copy(largePdf);
    expect((await extractResumeText(largePdf, 'application/pdf')).ok).toBe(false);
    expect(mocks.getDocumentProxy).not.toHaveBeenCalled();
  });

  it('rejects scans, excessive text, and excessive pages', async () => {
    mocks.extractText.mockResolvedValueOnce({ text: 'short' }).mockResolvedValueOnce({ text: 'x'.repeat(60_001) });
    expect((await extractResumeText(pdf, 'application/pdf')).ok).toBe(false);
    expect((await extractResumeText(pdf, 'application/pdf')).ok).toBe(false);
    mocks.getDocumentProxy.mockResolvedValueOnce({ numPages: 21, destroy: mocks.destroy });
    expect((await extractResumeText(pdf, 'application/pdf')).ok).toBe(false);
    expect(mocks.destroy).toHaveBeenCalledTimes(3);
  });

  it('handles damaged or encrypted PDFs without exposing parser errors', async () => {
    mocks.getDocumentProxy.mockRejectedValue(new Error('sensitive parser details'));
    const result = await extractResumeText(pdf, 'application/pdf');
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('sensitive parser details');
  });
});
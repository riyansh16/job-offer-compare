import { extractText, getDocumentProxy } from 'unpdf';

const MAX_RESUME_BYTES = 10 * 1024 * 1024;
const MAX_RESUME_PAGES = 20;
const MIN_RESUME_TEXT = 40;
const MAX_RESUME_TEXT = 60_000;

export type ResumeExtraction =
  | { ok: true; text: string }
  | { ok: false; message: string };

export async function extractResumeText(buffer: Buffer, mimeType: string): Promise<ResumeExtraction> {
  if (mimeType !== 'application/pdf' || !buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    return { ok: false, message: 'Upload a valid PDF resume.' };
  }
  if (buffer.length > MAX_RESUME_BYTES) {
    return { ok: false, message: 'The resume must be 10 MB or smaller.' };
  }

  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    try {
      if (pdf.numPages > MAX_RESUME_PAGES) {
        return { ok: false, message: 'The resume must be 20 pages or fewer.' };
      }
      const result = await extractText(pdf, { mergePages: true });
      const text = (Array.isArray(result.text) ? result.text.join('\n') : result.text).trim();
      if (text.length < MIN_RESUME_TEXT) {
        return { ok: false, message: 'This PDF has no selectable text. Upload a text-based PDF; scanned image-only PDFs are not supported.' };
      }
      if (text.length > MAX_RESUME_TEXT) {
        return { ok: false, message: 'The resume contains too much text to assess.' };
      }
      return { ok: true, text };
    } finally {
      await pdf.destroy();
    }
  } catch {
    return { ok: false, message: 'Could not read the PDF. Check that it is not damaged or password-protected.' };
  }
}
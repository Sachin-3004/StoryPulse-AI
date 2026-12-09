import mammoth from 'mammoth';
import { extractText } from 'unpdf';

const ALLOWED_EXTENSIONS = new Set(['txt', 'pdf', 'docx']);
export const MAX_SCRIPT_BYTES = 10 * 1024 * 1024; // 10 MB

export function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

export async function extractScriptTextFromBuffer(
  buffer: Buffer,
  fileName: string
): Promise<{ fileType: 'txt' | 'pdf' | 'docx'; text: string; wordCount: number }> {
  const ext = getFileExtension(fileName);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error('Unsupported script file type. Allowed formats: TXT, PDF, and DOCX.');
  }
  if (buffer.length === 0) {
    throw new Error('Uploaded script file is empty.');
  }
  if (buffer.length > MAX_SCRIPT_BYTES) {
    throw new Error('Uploaded script file exceeds the 10 MB limit.');
  }

  let extracted = '';

  if (ext === 'txt') {
    extracted = buffer.toString('utf8');
  } else if (ext === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    extracted = result.value || '';
  } else if (ext === 'pdf') {
    const uint8 = new Uint8Array(buffer);
    const pdfResult = await extractText(uint8, { mergePages: true });
    extracted = Array.isArray(pdfResult.text) ? pdfResult.text.join('\n') : String(pdfResult.text || '');
  }

  const normalized = extracted.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
  if (normalized.length < 20) {
    throw new Error(
      'Unable to extract enough readable script text from this file. Please check that the document contains selectable text.'
    );
  }

  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  return {
    fileType: ext as 'txt' | 'pdf' | 'docx',
    text: normalized,
    wordCount,
  };
}

import mammoth from 'mammoth';
import { extractText } from 'unpdf';

const ALLOWED_EXTENSIONS = new Set(['txt', 'pdf', 'docx']);
export const MAX_SCRIPT_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_SCRIPT_CHARS_FOR_AI = 28000;

export interface ScriptValidationMeta {
  status: 'valid' | 'warning';
  notes: string | null;
  wordCount: number;
  charCount: number;
  lineCount: number;
  estimatedDurationSeconds: number;
  hasTimestamps: boolean;
  hasDialogueMarkers: boolean;
}

export function getFileExtension(fileName: string): string {
  const parts = fileName.toLowerCase().split('.');
  return parts.length > 1 ? parts[parts.length - 1] : '';
}

/**
 * Validates extracted or pasted screenplay text and derives deterministic metadata
 * (word count, estimated vertical-microdrama runtime, formatting warnings).
 */
export function validateScriptText(rawText: string): ScriptValidationMeta {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
  const wordCount = normalized.split(/\s+/).filter(Boolean).length;
  const charCount = normalized.length;
  const lineCount = normalized ? normalized.split('\n').length : 0;

  // Vertical microdrama pacing averages ~140-150 spoken + action words per minute
  const estimatedDurationSeconds = Math.max(15, Math.round((wordCount / 145) * 60));
  const hasTimestamps = /\[\d{1,2}:\d{2}\]|\b\d{1,2}:\d{2}\b/.test(normalized);
  const hasDialogueMarkers = /^[A-Z][A-Z0-9\s]{1,24}(\s*\([^)]+\))?\s*:/m.test(normalized) ||
    /"[^"]{4,}"/.test(normalized);

  const warnings: string[] = [];
  if (wordCount < 40) {
    warnings.push(
      `Short script (${wordCount} words): Story AI editorial scores may have limited structural context.`
    );
  }
  if (charCount > MAX_SCRIPT_CHARS_FOR_AI) {
    warnings.push(
      `Script length (${charCount.toLocaleString()} chars) exceeds the single-episode analysis window; the first ${MAX_SCRIPT_CHARS_FOR_AI.toLocaleString()} characters will be evaluated.`
    );
  }
  if (!hasDialogueMarkers && wordCount >= 40) {
    warnings.push(
      'Few explicit dialogue cues detected — Dialogue Quality evaluation may reflect synopsis prose rather than spoken lines.'
    );
  }

  return {
    status: warnings.length > 0 ? 'warning' : 'valid',
    notes: warnings.length > 0 ? warnings.join(' ') : null,
    wordCount,
    charCount,
    lineCount,
    estimatedDurationSeconds,
    hasTimestamps,
    hasDialogueMarkers,
  };
}

export async function extractScriptTextFromBuffer(
  buffer: Buffer,
  fileName: string
): Promise<{
  fileType: 'txt' | 'pdf' | 'docx';
  text: string;
  wordCount: number;
  validation: ScriptValidationMeta;
}> {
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

  const validation = validateScriptText(normalized);
  return {
    fileType: ext as 'txt' | 'pdf' | 'docx',
    text: normalized,
    wordCount: validation.wordCount,
    validation,
  };
}

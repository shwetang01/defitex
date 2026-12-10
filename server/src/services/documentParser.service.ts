import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { AppError } from '../utils/appError.js';

export interface ExtractedPage {
  pageNumber: number | null;
  text: string;
}

export interface ParsedDocumentResult {
  pages: ExtractedPage[];
  pageCount: number | null;
  normalizedType: 'pdf' | 'docx' | 'txt';
}

export const MAX_DOCUMENT_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\0')
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectExtension(filename: string): 'pdf' | 'docx' | 'txt' | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.docx')) return 'docx';
  if (lower.endsWith('.txt')) return 'txt';
  return null;
}

export async function parseUploadedDocument(
  buffer: Buffer,
  originalName: string,
  mimeType: string,
): Promise<ParsedDocumentResult> {
  if (!buffer || buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded document is empty.');
  }

  if (buffer.length > MAX_DOCUMENT_SIZE_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Document exceeds the 5 MB size limit.');
  }

  const ext = detectExtension(originalName);
  if (!ext) {
    throw new AppError(
      400,
      'UNSUPPORTED_FILE_TYPE',
      'Only PDF (.pdf), Word (.docx), and plain text (.txt) files are supported.',
    );
  }

  if (ext === 'pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw new AppError(
        400,
        'INVALID_FILE_CONTENT',
        'File extension is .pdf but file content does not have a valid PDF signature.',
      );
    }

    let extracted: { totalPages: number; text: string[] };
    try {
      extracted = await extractText(new Uint8Array(buffer), { mergePages: false });
    } catch {
      throw new AppError(400, 'PDF_PARSE_FAILED', 'Unable to extract text from this PDF file.');
    }

    const pages: ExtractedPage[] = extracted.text
      .map((pageText, idx) => ({
        pageNumber: idx + 1,
        text: normalizeExtractedText(pageText),
      }))
      .filter((p) => p.text.length > 0);

    const totalChars = pages.reduce((acc, p) => acc + p.text.replace(/\s+/g, '').length, 0);
    if (totalChars < 20) {
      throw new AppError(
        400,
        'SCANNED_PDF_UNSUPPORTED',
        'No extractable text was found in this PDF. Scanned or image-only PDFs without embedded text are not supported.',
      );
    }

    return {
      pages,
      pageCount: extracted.totalPages,
      normalizedType: 'pdf',
    };
  }

  if (ext === 'docx') {
    // DOCX is a ZIP container starting with PK\x03\x04
    if (
      buffer.length < 4 ||
      buffer[0] !== 0x50 ||
      buffer[1] !== 0x4b ||
      buffer[2] !== 0x03 ||
      buffer[3] !== 0x04
    ) {
      throw new AppError(
        400,
        'INVALID_FILE_CONTENT',
        'File extension is .docx but content is not a valid DOCX archive.',
      );
    }

    let rawText = '';
    try {
      const result = await mammoth.extractRawText({ buffer });
      rawText = normalizeExtractedText(result.value);
    } catch {
      throw new AppError(400, 'DOCX_PARSE_FAILED', 'Unable to extract text from this DOCX file.');
    }

    if (rawText.replace(/\s+/g, '').length < 10) {
      throw new AppError(400, 'EMPTY_DOCUMENT', 'The DOCX document contains no readable text.');
    }

    return {
      pages: [{ pageNumber: null, text: rawText }],
      pageCount: null,
      normalizedType: 'docx',
    };
  }

  // TXT validation: reject binary files containing null bytes
  if (buffer.includes(0x00)) {
    throw new AppError(
      400,
      'INVALID_FILE_CONTENT',
      'TXT file appears to contain binary data and cannot be processed safely.',
    );
  }

  if (
    mimeType &&
    !mimeType.startsWith('text/') &&
    mimeType !== 'application/octet-stream' &&
    mimeType !== 'application/txt'
  ) {
    throw new AppError(400, 'INVALID_FILE_TYPE', `Unsupported MIME type for .txt file: ${mimeType}`);
  }

  const text = normalizeExtractedText(buffer.toString('utf8'));
  if (text.replace(/\s+/g, '').length < 10) {
    throw new AppError(400, 'EMPTY_DOCUMENT', 'The text document contains no readable content.');
  }

  return {
    pages: [{ pageNumber: null, text }],
    pageCount: null,
    normalizedType: 'txt',
  };
}

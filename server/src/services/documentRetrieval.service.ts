import mongoose, { Types } from 'mongoose';
import { DocumentChunkModel } from '../models/documentChunk.model.js';
import { PolicyDocumentModel } from '../models/document.model.js';
import type { AuthUser } from '../types/auth.js';
import type { ExtractedPage } from './documentParser.service.js';
import { escapeRegex } from '../utils/regex.js';

const STOPWORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'can',
  'do',
  'for',
  'from',
  'how',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'our',
  'that',
  'the',
  'this',
  'to',
  'what',
  'when',
  'where',
  'which',
  'who',
  'with',
]);

export interface DocumentChunkDraft {
  chunkIndex: number;
  heading: string | null;
  pageNumber: number | null;
  content: string;
  keywords: string[];
}

export interface RetrievedPolicyChunk {
  chunkId: string;
  documentId: string;
  documentName: string;
  heading: string | null;
  pageNumber: number | null;
  content: string;
  score: number;
}

export function extractKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  return Array.from(new Set(words)).slice(0, 40);
}

function detectHeading(paragraph: string): string | null {
  const firstLine = paragraph.split('\n')[0]?.trim() ?? '';
  if (!firstLine || firstLine.length > 100) return null;

  if (/^#{1,4}\s+.+/.test(firstLine)) {
    return firstLine.replace(/^#{1,4}\s+/, '').trim();
  }

  if (/^\d+(\.\d+)*[.)]\s+[A-Za-z].+/.test(firstLine) && !firstLine.endsWith('.')) {
    return firstLine;
  }

  if (
    firstLine.length >= 4 &&
    firstLine.length <= 65 &&
    !firstLine.endsWith('.') &&
    firstLine === firstLine.toUpperCase() &&
    /[A-Z]/.test(firstLine)
  ) {
    return firstLine;
  }

  return null;
}

export function chunkDocumentPages(
  pages: ExtractedPage[],
  maxChunkChars = 750,
  overlapChars = 100,
): DocumentChunkDraft[] {
  const chunks: DocumentChunkDraft[] = [];
  let chunkIndex = 0;
  let activeHeading: string | null = null;

  for (const page of pages) {
    const paragraphs = page.text
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    let buffer = '';
    let bufferHeading: string | null = activeHeading;

    const flushBuffer = () => {
      const trimmed = buffer.trim();
      if (!trimmed) return;
      chunks.push({
        chunkIndex,
        heading: bufferHeading,
        pageNumber: page.pageNumber,
        content: trimmed,
        keywords: extractKeywords(`${bufferHeading ?? ''} ${trimmed}`),
      });
      chunkIndex += 1;
    };

    for (const para of paragraphs) {
      const maybeHeading = detectHeading(para);
      if (maybeHeading) {
        if (buffer.trim().length > 0) {
          flushBuffer();
          buffer = '';
        }
        activeHeading = maybeHeading;
        bufferHeading = maybeHeading;
        // If paragraph has body text after the heading line, include it
        const lines = para.split('\n');
        if (lines.length > 1) {
          buffer = lines.slice(1).join('\n').trim();
        }
        continue;
      }

      if (buffer.length > 0 && buffer.length + para.length + 2 > maxChunkChars) {
        const previousText = buffer.trim();
        flushBuffer();
        const overlap =
          overlapChars > 0 && previousText.length > overlapChars
            ? previousText.slice(-overlapChars).trim()
            : '';
        buffer = overlap ? `${overlap}\n\n${para}` : para;
        bufferHeading = activeHeading;
      } else {
        buffer = buffer ? `${buffer}\n\n${para}` : para;
        if (!bufferHeading) bufferHeading = activeHeading;
      }
    }

    flushBuffer();
  }

  return chunks;
}

export async function searchPolicyChunks({
  user,
  query,
  limit = 5,
}: {
  user: AuthUser;
  query: string;
  limit?: number;
}): Promise<RetrievedPolicyChunk[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const permittedDocs = await PolicyDocumentModel.find({
    allowedRoles: user.role,
  })
    .select('_id')
    .lean();

  if (permittedDocs.length === 0) return [];
  const permittedDocIds = permittedDocs.map((d) => d._id);

  const queryKeywords = extractKeywords(cleanQuery);

  // Primary retrieval: MongoDB full-text search (wrapped with mongoose.trusted since sanitizeFilter is enabled globally)
  const textHits = await DocumentChunkModel.find(
    {
      documentId: mongoose.trusted({ $in: permittedDocIds }),
      $text: mongoose.trusted({ $search: cleanQuery }),
    },
    { score: { $meta: 'textScore' } },
  )
    .sort({ score: { $meta: 'textScore' } })
    .limit(limit * 3)
    .lean();

  // Secondary keyword overlap fallback for short phrases or numeric terms (e.g. "15 days")
  const regexTerms = queryKeywords.slice(0, 6).map((kw) => new RegExp(escapeRegex(kw), 'i'));
  const fallbackHits =
    regexTerms.length > 0
      ? await DocumentChunkModel.find({
          documentId: mongoose.trusted({ $in: permittedDocIds }),
          $or: [
            { content: mongoose.trusted({ $in: regexTerms }) },
            { heading: mongoose.trusted({ $in: regexTerms }) },
          ],
        })
          .limit(limit * 3)
          .lean()
      : [];

  const merged = new Map<
    string,
    {
      chunkId: string;
      documentId: Types.ObjectId;
      documentName: string;
      heading: string | null;
      pageNumber: number | null;
      content: string;
      textScore: number;
    }
  >();

  for (const hit of textHits) {
    const id = hit._id.toString();
    merged.set(id, {
      chunkId: id,
      documentId: hit.documentId,
      documentName: hit.documentName,
      heading: hit.heading,
      pageNumber: hit.pageNumber,
      content: hit.content,
      textScore: (hit as unknown as { score?: number }).score ?? 0.5,
    });
  }

  for (const hit of fallbackHits) {
    const id = hit._id.toString();
    if (!merged.has(id)) {
      merged.set(id, {
        chunkId: id,
        documentId: hit.documentId,
        documentName: hit.documentName,
        heading: hit.heading,
        pageNumber: hit.pageNumber,
        content: hit.content,
        textScore: 0.25,
      });
    }
  }

  const scored: RetrievedPolicyChunk[] = [];
  for (const item of merged.values()) {
    const haystack = `${item.heading ?? ''} ${item.content}`.toLowerCase();
    const matchedKeywords = queryKeywords.filter((kw) => haystack.includes(kw));
    const keywordOverlap =
      queryKeywords.length > 0 ? matchedKeywords.length / queryKeywords.length : 0;

    const combinedScore = Math.round((item.textScore * 0.6 + keywordOverlap * 2.0) * 100) / 100;

    // Relevance threshold: require at least one query keyword match or strong text score
    if (matchedKeywords.length === 0 && item.textScore < 0.9) {
      continue;
    }

    scored.push({
      chunkId: item.chunkId,
      documentId: item.documentId.toString(),
      documentName: item.documentName,
      heading: item.heading,
      pageNumber: item.pageNumber,
      content: item.content,
      score: combinedScore,
    });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

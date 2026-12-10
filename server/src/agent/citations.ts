import type { CitationSource } from './types.js';

const SOURCE_ID_BRACKET_REGEX = /\[((?:cand|job|doc|stat):[^\]]+)\]/g;

export function validateAndBuildCitations(
  rawReply: string,
  retrievedSources: Map<string, CitationSource>,
): { cleanedReply: string; citations: CitationSource[] } {
  const citedIds = new Set<string>();

  const cleanedReply = rawReply.replace(SOURCE_ID_BRACKET_REGEX, (fullMatch, id: string) => {
    if (retrievedSources.has(id)) {
      citedIds.add(id);
      return fullMatch;
    }
    // Strip hallucinated source IDs that were never returned by backend tools
    return '';
  });

  const isInsufficientEvidenceReply =
    /couldn't find this information|could not find this information|do not have enough information/i.test(
      cleanedReply,
    );

  if (citedIds.size > 0) {
    const verified = Array.from(citedIds)
      .map((id) => retrievedSources.get(id)!)
      .filter(Boolean);
    return { cleanedReply: cleanedReply.trim(), citations: verified };
  }

  if (isInsufficientEvidenceReply || retrievedSources.size === 0) {
    return { cleanedReply: cleanedReply.trim(), citations: [] };
  }

  // Fallback: include actually retrieved sources from tool executions (bounded to 6)
  return {
    cleanedReply: cleanedReply.trim(),
    citations: Array.from(retrievedSources.values()).slice(0, 6),
  };
}

import type { Citation } from "./schemas";

export const EMBEDDING_DIMENSIONS = 768;
export const RAG_MAX_CHUNK_CHARS = 900;
export const RAG_CHUNK_OVERLAP = 120;
export const RAG_DEFAULT_MIN_SCORE = 0.25;

export type DocChunk = {
  sourcePath: string;
  chunkIndex: number;
  heading: string;
  content: string;
};

const STOPWORDS = new Set([
  "a","an","and","are","as","at","be","by","for","from","has","have","how","in","is","it","its",
  "of","on","or","that","the","this","to","was","were","what","when","where","which","who","why",
  "will","with","does","do","can","could","should","would","about","into","than","then","there",
  "their","them","they","you","your","we","our","i","me","my","if","but","not","no","yes","use",
  "using","used","also","more","most","such","via","per",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^[-_]+|[-_]+$/g, ""))
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

function normalizeWhitespace(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function fnv1a(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Deterministic hashed lexical embedding (unigrams + bigrams, L2-normalized).
 * Used for reproducible offline retrieval evaluation and tests. Production
 * RAG uses Gemini embeddings stored in Convex vector search.
 */
export function lexicalEmbedding(text: string, dimensions = 256): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  const tokens = tokenize(text);
  const features = [...tokens];
  for (let i = 0; i < tokens.length - 1; i += 1) {
    features.push(`${tokens[i]}_${tokens[i + 1]}`);
  }
  for (const feature of features) {
    const hash = fnv1a(feature);
    const index = hash % dimensions;
    const sign = (hash & 0x80000000) !== 0 ? -1 : 1;
    // Bigrams get a smaller weight so unigrams dominate exact term matches.
    const weight = feature.includes("_") ? 0.35 : 1;
    vector[index] += sign * weight;
  }
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function splitLongText(text: string, maxChars: number, overlap: number): string[] {
  const pieces: string[] = [];
  const words = text.split(/\s+/).filter(Boolean);
  let current: string[] = [];
  let currentLength = 0;
  for (const word of words) {
    if (currentLength + word.length + 1 > maxChars && current.length > 0) {
      pieces.push(current.join(" "));
      // Keep a small word overlap so context is not lost at boundaries.
      const overlapWords: string[] = [];
      let overlapLength = 0;
      for (let i = current.length - 1; i >= 0 && overlapLength < overlap; i -= 1) {
        overlapWords.unshift(current[i]);
        overlapLength += current[i].length + 1;
      }
      current = overlapWords;
      currentLength = overlapLength;
    }
    current.push(word);
    currentLength += word.length + 1;
  }
  if (current.length > 0) pieces.push(current.join(" "));
  return pieces;
}

/**
 * Markdown-aware chunker. Splits on headings, then packs paragraphs up to
 * maxChars, with a word overlap for oversized sections.
 */
export function chunkMarkdown(
  content: string,
  options: { sourcePath: string; maxChars?: number; overlap?: number } = { sourcePath: "" },
): DocChunk[] {
  const maxChars = options.maxChars ?? RAG_MAX_CHUNK_CHARS;
  const overlap = options.overlap ?? RAG_CHUNK_OVERLAP;
  const normalized = content.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const sections: Array<{ heading: string; body: string }> = [];
  let headingStack: Array<{ level: number; title: string }> = [];
  let currentHeading = "Introduction";
  let buffer: string[] = [];

  const flush = () => {
    const body = buffer.join("\n").trim();
    if (body) sections.push({ heading: currentHeading, body });
    buffer = [];
  };

  for (const line of lines) {
    const match = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (match) {
      flush();
      const level = match[1].length;
      const title = match[2].replace(/[#*`]/g, "").trim();
      headingStack = headingStack.filter((item) => item.level < level);
      headingStack.push({ level, title });
      currentHeading = headingStack.map((item) => item.title).join(" > ");
      buffer.push(line);
    } else {
      buffer.push(line);
    }
  }
  flush();

  const chunks: DocChunk[] = [];
  let chunkIndex = 0;
  for (const section of sections) {
    const paragraphs = section.body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let current = "";
    const pushCurrent = () => {
      const trimmed = current.trim();
      if (trimmed && trimmed.replace(/^#+\s.*$/gm, "").trim().length >= 20) {
        chunks.push({
          sourcePath: options.sourcePath,
          chunkIndex,
          heading: section.heading,
          content: trimmed,
        });
        chunkIndex += 1;
      }
      current = "";
    };

    for (const paragraph of paragraphs) {
      if (paragraph.length > maxChars) {
        pushCurrent();
        const pieces = splitLongText(paragraph, maxChars, overlap);
        for (const piece of pieces) {
          chunks.push({
            sourcePath: options.sourcePath,
            chunkIndex,
            heading: section.heading,
            content: piece,
          });
          chunkIndex += 1;
        }
        continue;
      }
      if (current.length + paragraph.length + 2 > maxChars && current) pushCurrent();
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
    pushCurrent();
  }
  return chunks;
}

export type RankedChunk<T extends { content: string }> = {
  item: T;
  score: number;
};

export function rankChunks<T extends { content: string; embedding: number[] }>(
  queryEmbedding: number[],
  chunks: T[],
  options: { topK?: number; minScore?: number } = {},
): Array<RankedChunk<T>> {
  const topK = options.topK ?? 5;
  const minScore = options.minScore ?? RAG_DEFAULT_MIN_SCORE;
  return chunks
    .map((item) => ({ item, score: cosineSimilarity(queryEmbedding, item.embedding) }))
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export type RetrievedSource = {
  sourcePath: string;
  chunkIndex: number;
  content: string;
  heading: string;
};

export function verifyCitations(
  citations: Citation[],
  retrieved: RetrievedSource[],
): { valid: Citation[]; rejected: Citation[] } {
  const valid: Citation[] = [];
  const rejected: Citation[] = [];
  const seen = new Set<string>();

  for (const citation of citations) {
    const match = retrieved.find(
      (source) =>
        source.sourcePath === citation.sourcePath && source.chunkIndex === citation.chunkIndex,
    );
    if (!match) {
      rejected.push(citation);
      continue;
    }
    const quote = citation.quote?.trim() ?? "";
    if (quote) {
      const normalizedChunk = normalizeWhitespace(match.content);
      const normalizedQuote = normalizeWhitespace(quote);
      if (normalizedQuote.length >= 8 && !normalizedChunk.includes(normalizedQuote)) {
        // Quote may span whitespace/punctuation differences; still require the
        // cited source and chunk to exist, but drop the unsupported quote.
        rejected.push(citation);
        continue;
      }
    }
    const key = `${citation.sourcePath}#${citation.chunkIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push({ sourcePath: citation.sourcePath, chunkIndex: citation.chunkIndex, quote });
  }
  return { valid, rejected };
}

export function buildRagContextSources(sources: RetrievedSource[]): string {
  return sources
    .map(
      (source, index) =>
        `[S${index + 1}] sourcePath=${source.sourcePath} chunkIndex=${source.chunkIndex} heading="${source.heading}"\n${source.content}`,
    )
    .join("\n\n---\n\n");
}

export const DECLINE_MESSAGE =
  "I could not find supporting information in the indexed documentation. I only answer from the documentation you indexed.";

export function buildDeclineResult(reason: string): {
  answered: false;
  answer: string;
  citations: [];
  declineReason: string;
} {
  return {
    answered: false,
    answer: DECLINE_MESSAGE,
    citations: [],
    declineReason: reason,
  };
}

/** Document selection for repository documentation ingestion. */
export function isDocumentationPath(path: string): boolean {
  const lower = path.toLowerCase();
  if (/(^|\/)(node_modules|dist|build|coverage|\.git|vendor)(\/|$)/.test(lower)) return false;
  if (lower === "readme.md" || /(^|\/)readme(\.[a-z]+)?\.md$/.test(lower)) return true;
  if (lower.startsWith("docs/") && /\.(md|mdx|txt)$/.test(lower)) return true;
  if (/(^|\/)(architecture|design|overview|contributing|adr)[^/]*\.(md|mdx|txt)$/.test(lower)) {
    return true;
  }
  return false;
}

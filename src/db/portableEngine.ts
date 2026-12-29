import type {
  CompactEntry,
  CrawlProfile,
  EntryInput,
  FolioDatabase,
  IndexedEntry,
  SearchFilters,
  SearchResultItem,
  SourceType,
} from '../types';

export const FOLIO_FORMAT = 'foliodb' as const;
export const FOLIO_VERSION = '1.0.0' as const;

export const FIELD_MASK = {
  TITLE: 1,
  TAGS: 2,
  AUTHOR: 4,
  DESCRIPTION: 8,
  URL: 16,
} as const;

const FIELD_WEIGHTS = {
  [FIELD_MASK.TITLE]: 4.5,
  [FIELD_MASK.TAGS]: 3.2,
  [FIELD_MASK.AUTHOR]: 2.2,
  [FIELD_MASK.DESCRIPTION]: 1.1,
  [FIELD_MASK.URL]: 0.8,
} as const;

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
  'will', 'with',
]);

/**
 * Normalizes a string into lowercase alphanumeric search tokens.
 * Preserves hyphenated terms both joined and split for better archival recall.
 */
export function tokenize(input: string, dropStopWords = true): string[] {
  if (!input) return [];
  const raw = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .match(/[a-z0-9]+(?:-[a-z0-9]+)*/g);
  if (!raw) return [];

  const tokens = new Set<string>();
  for (const token of raw) {
    if (token.length < 2 && !/^\d+$/.test(token)) continue;
    if (!dropStopWords || !STOP_WORDS.has(token)) {
      tokens.add(token);
    }
    if (token.includes('-')) {
      for (const part of token.split('-')) {
        if (part.length >= 2 && (!dropStopWords || !STOP_WORDS.has(part))) {
          tokens.add(part);
        }
      }
    }
  }
  return Array.from(tokens);
}

/**
 * Deterministic 32-bit FNV-1a checksum encoded as 8 lowercase hex characters.
 * Works identically in Node.js, modern browsers, and offline file:// readers.
 */
export function computeChecksum(payload: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function extractDomain(rawUrl: string): string {
  try {
    if (/^https?:\/\//i.test(rawUrl)) {
      return new URL(rawUrl).hostname.toLowerCase();
    }
    if (rawUrl.startsWith('/')) {
      return 'local-archive';
    }
  } catch {
    // Fallback below
  }
  return 'local-file';
}

export function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/\s+/g, '-');
}

/**
 * Canonicalizes entry URL for deduplication (strips hash fragments and trailing slashes).
 */
export function canonicalEntryUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const u = new URL(trimmed);
      u.hash = '';
      if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
        u.pathname = u.pathname.slice(0, -1);
      }
      return u.toString();
    }
  } catch {
    // Keep trimmed
  }
  return trimmed.split('#')[0];
}

function canonicalPayloadForChecksum(entries: CompactEntry[], dictionaries: FolioDatabase['dictionaries']): string {
  const sorted = [...entries].sort((a, b) => a.url.localeCompare(b.url));
  return JSON.stringify({ dictionaries, entries: sorted });
}

/**
 * Builds a complete, portable FolioDatabase with deduplicated dictionaries,
 * sorted entries, inverted index posting lists, and integrity checksum.
 */
export function buildDatabase(
  inputs: EntryInput[],
  options: {
    id?: string;
    name?: string;
    description?: string;
    createdAt?: string;
    profiles?: CrawlProfile[];
  } = {}
): FolioDatabase {
  const now = new Date().toISOString();

  // Deduplicate by canonical URL, preferring richer metadata when merging duplicates
  const byUrl = new Map<string, EntryInput>();
  for (const item of inputs) {
    const key = canonicalEntryUrl(item.url);
    if (!key) continue;
    const cleanedTags = Array.from(
      new Set((item.tags || []).map(normalizeTag).filter(Boolean))
    ).sort();

    const normalized: EntryInput = {
      ...item,
      url: key,
      title: (item.title || '').trim() || key,
      description: (item.description || '').trim(),
      author: (item.author || '').trim(),
      domain: (item.domain || extractDomain(key)).trim().toLowerCase(),
      tags: cleanedTags,
      updatedAt: item.updatedAt || now,
    };

    const existing = byUrl.get(key);
    if (!existing) {
      byUrl.set(key, normalized);
    } else {
      const mergedTags = Array.from(new Set([...existing.tags, ...normalized.tags])).sort();
      const mergedExtra = { ...(existing.extra || {}), ...(normalized.extra || {}) };
      byUrl.set(key, {
        ...existing,
        title: normalized.title && normalized.title !== key ? normalized.title : existing.title,
        description:
          normalized.description.length >= existing.description.length
            ? normalized.description
            : existing.description,
        author: normalized.author || existing.author,
        publishedAt: normalized.publishedAt || existing.publishedAt,
        wordCount: normalized.wordCount ?? existing.wordCount,
        status: normalized.status || existing.status,
        tags: mergedTags,
        sourceType:
          normalized.sourceType === 'header-txt' || normalized.sourceType === 'header-html'
            ? normalized.sourceType
            : existing.sourceType,
        sourceUrl: normalized.sourceUrl || existing.sourceUrl,
        updatedAt: normalized.updatedAt || existing.updatedAt,
        extra: Object.keys(mergedExtra).length > 0 ? mergedExtra : undefined,
      });
    }
  }

  const deduped = Array.from(byUrl.values()).sort((a, b) => a.url.localeCompare(b.url));

  // Build sorted dictionaries
  const tagSet = new Set<string>();
  const authorSet = new Set<string>();
  const domainSet = new Set<string>();

  for (const item of deduped) {
    for (const tag of item.tags) tagSet.add(tag);
    if (item.author) authorSet.add(item.author);
    if (item.domain) domainSet.add(item.domain);
  }

  const tags = Array.from(tagSet).sort();
  const authors = Array.from(authorSet).sort();
  const domains = Array.from(domainSet).sort();

  const tagMap = new Map(tags.map((t, i) => [t, i]));
  const authorMap = new Map(authors.map((a, i) => [a, i]));
  const domainMap = new Map(domains.map((d, i) => [d, i]));

  const tagCounts = new Array(tags.length).fill(0);
  const authorCounts = new Array(authors.length).fill(0);
  const domainCounts = new Array(domains.length).fill(0);

  const entries: CompactEntry[] = [];
  const index: Record<string, number[]> = {};

  const recordTokenMask = (term: string, docIdx: number, bit: number) => {
    let postings = index[term];
    if (!postings) {
      postings = [docIdx, bit];
      index[term] = postings;
      return;
    }
    const lastPos = postings.length - 2;
    if (postings[lastPos] === docIdx) {
      postings[lastPos + 1] |= bit;
    } else {
      postings.push(docIdx, bit);
    }
  };

  deduped.forEach((item, docIdx) => {
    const tagIdx = item.tags
      .map((t) => tagMap.get(t)!)
      .filter((i) => i !== undefined)
      .sort((a, b) => a - b);
    const authorIdx = item.author ? (authorMap.get(item.author) ?? -1) : -1;
    const domainIdx = item.domain ? (domainMap.get(item.domain) ?? -1) : -1;

    for (const ti of tagIdx) tagCounts[ti] += 1;
    if (authorIdx >= 0) authorCounts[authorIdx] += 1;
    if (domainIdx >= 0) domainCounts[domainIdx] += 1;

    const compact: CompactEntry = {
      id: docIdx + 1,
      url: item.url,
      title: item.title,
      desc: item.description,
      authorIdx,
      domainIdx,
      tagIdx,
      sourceUrl: item.sourceUrl,
      sourceType: item.sourceType,
      updatedAt: item.updatedAt || now,
    };
    if (item.publishedAt) compact.publishedAt = item.publishedAt;
    if (typeof item.wordCount === 'number' && Number.isFinite(item.wordCount)) {
      compact.wordCount = item.wordCount;
    }
    if (item.status) compact.status = item.status;
    if (item.extra && Object.keys(item.extra).length > 0) compact.extra = item.extra;

    entries.push(compact);

    // Populate inverted index with field bitmasks
    for (const token of tokenize(item.title)) recordTokenMask(token, docIdx, FIELD_MASK.TITLE);
    for (const tag of item.tags) {
      for (const token of tokenize(tag, false)) recordTokenMask(token, docIdx, FIELD_MASK.TAGS);
    }
    if (item.author) {
      for (const token of tokenize(item.author, false)) {
        recordTokenMask(token, docIdx, FIELD_MASK.AUTHOR);
      }
    }
    for (const token of tokenize(item.description)) {
      recordTokenMask(token, docIdx, FIELD_MASK.DESCRIPTION);
    }
    for (const token of tokenize(item.url)) {
      recordTokenMask(token, docIdx, FIELD_MASK.URL);
    }
  });

  const dictionaries = { tags, authors, domains };
  const checksum = computeChecksum(canonicalPayloadForChecksum(entries, dictionaries));

  return {
    format: FOLIO_FORMAT,
    version: FOLIO_VERSION,
    meta: {
      id: options.id || `db_${computeChecksum(options.name || now)}`,
      name: options.name || 'Personal Archive Index',
      description:
        options.description || 'Portable web and file-header search index built with FolioIndex.',
      createdAt: options.createdAt || now,
      updatedAt: now,
      entryCount: entries.length,
      uniqueTagsCount: tags.length,
      uniqueAuthorsCount: authors.length,
      uniqueDomainsCount: domains.length,
      tokenCount: Object.keys(index).length,
      checksum,
    },
    profiles: options.profiles || [],
    dictionaries,
    tagCounts,
    authorCounts,
    domainCounts,
    entries,
    index,
  };
}

export function hydrateEntry(db: FolioDatabase, compact: CompactEntry): IndexedEntry {
  return {
    id: compact.id,
    url: compact.url,
    title: compact.title,
    description: compact.desc,
    author: compact.authorIdx >= 0 ? (db.dictionaries.authors[compact.authorIdx] || '') : '',
    domain: compact.domainIdx >= 0 ? (db.dictionaries.domains[compact.domainIdx] || '') : '',
    tags: compact.tagIdx.map((i) => db.dictionaries.tags[i]).filter(Boolean),
    sourceUrl: compact.sourceUrl,
    sourceType: compact.sourceType,
    publishedAt: compact.publishedAt,
    wordCount: compact.wordCount,
    status: compact.status,
    updatedAt: compact.updatedAt,
    extra: compact.extra,
  };
}

export function extractEntries(db: FolioDatabase): EntryInput[] {
  return db.entries.map((entry) => {
    const h = hydrateEntry(db, entry);
    return {
      url: h.url,
      title: h.title,
      description: h.description,
      tags: h.tags,
      author: h.author,
      domain: h.domain,
      sourceUrl: h.sourceUrl,
      sourceType: h.sourceType,
      publishedAt: h.publishedAt,
      wordCount: h.wordCount,
      status: h.status,
      updatedAt: h.updatedAt,
      extra: h.extra,
    };
  });
}

export function upsertEntries(db: FolioDatabase, newEntries: EntryInput[]): FolioDatabase {
  const combined = [...extractEntries(db), ...newEntries];
  return buildDatabase(combined, {
    id: db.meta.id,
    name: db.meta.name,
    description: db.meta.description,
    createdAt: db.meta.createdAt,
    profiles: db.profiles,
  });
}

export function deleteEntryByUrl(db: FolioDatabase, url: string): FolioDatabase {
  const target = canonicalEntryUrl(url);
  const remaining = extractEntries(db).filter((e) => canonicalEntryUrl(e.url) !== target);
  return buildDatabase(remaining, {
    id: db.meta.id,
    name: db.meta.name,
    description: db.meta.description,
    createdAt: db.meta.createdAt,
    profiles: db.profiles,
  });
}

export function mergeDatabases(base: FolioDatabase, incoming: FolioDatabase): FolioDatabase {
  const mergedProfilesMap = new Map<string, CrawlProfile>();
  for (const p of base.profiles || []) mergedProfilesMap.set(p.id, p);
  for (const p of incoming.profiles || []) mergedProfilesMap.set(p.id, p);
  return buildDatabase([...extractEntries(base), ...extractEntries(incoming)], {
    id: base.meta.id,
    name: base.meta.name,
    description: base.meta.description,
    createdAt: base.meta.createdAt,
    profiles: Array.from(mergedProfilesMap.values()),
  });
}

export function verifyDatabaseIntegrity(db: FolioDatabase): {
  valid: boolean;
  expectedChecksum: string;
  actualChecksum: string;
} {
  const actualChecksum = computeChecksum(
    canonicalPayloadForChecksum(db.entries, db.dictionaries)
  );
  return {
    valid: actualChecksum === db.meta.checksum,
    expectedChecksum: db.meta.checksum,
    actualChecksum,
  };
}

interface ParsedQuery {
  terms: string[];
  phrases: string[];
  excludedTerms: string[];
  fieldFilters: Array<{ field: 'title' | 'tag' | 'author' | 'url' | 'domain'; value: string }>;
}

export function parseSearchQuery(rawQuery: string): ParsedQuery {
  const result: ParsedQuery = {
    terms: [],
    phrases: [],
    excludedTerms: [],
    fieldFilters: [],
  };

  let remaining = rawQuery || '';

  // Extract quoted phrases first
  remaining = remaining.replace(/"([^"]+)"/g, (_m, phrase: string) => {
    const clean = phrase.trim().toLowerCase();
    if (clean) result.phrases.push(clean);
    return ' ';
  });

  // Extract field qualifiers (title:foo, tag:mystery, author:chen, url:txt, domain:example.org)
  remaining = remaining.replace(
    /(title|tag|author|url|domain):(?:"([^"]+)"|(\S+))/gi,
    (_m, field: string, quoted: string, bare: string) => {
      const value = (quoted || bare || '').trim().toLowerCase();
      if (value) {
        result.fieldFilters.push({
          field: field.toLowerCase() as ParsedQuery['fieldFilters'][number]['field'],
          value,
        });
      }
      return ' ';
    }
  );

  // Extract remaining bare and negated terms
  const pieces = remaining.split(/\s+/).map((s) => s.trim()).filter(Boolean);
  for (const piece of pieces) {
    if (piece.startsWith('-') && piece.length > 1) {
      for (const tok of tokenize(piece.slice(1), false)) {
        result.excludedTerms.push(tok);
      }
    } else {
      for (const tok of tokenize(piece, true)) {
        result.terms.push(tok);
      }
    }
  }

  return result;
}

/**
 * Executes fast client-side ranked search over a FolioDatabase using its precomputed inverted index.
 */
export function searchDatabase(db: FolioDatabase, filters: SearchFilters): SearchResultItem[] {
  const parsed = parseSearchQuery(filters.query);
  const includeTags = filters.includeTags.map(normalizeTag);
  const excludeTags = filters.excludeTags.map(normalizeTag);
  const authors = filters.authors.map((a) => a.toLowerCase());
  const domains = filters.domains.map((d) => d.toLowerCase());
  const sourceTypes = new Set<SourceType>(filters.sourceTypes);

  const n = db.entries.length;
  const candidateScores = new Map<number, number>();
  const candidateMasks = new Map<number, number>();

  if (parsed.terms.length > 0) {
    // Prefix-tolerant inverted index lookup
    const allTerms = Object.keys(db.index);
    const termMatchMaps: Array<Map<number, number>> = [];

    for (const qTerm of parsed.terms) {
      const hits = new Map<number, number>();
      const exact = db.index[qTerm];
      if (exact) {
        for (let i = 0; i < exact.length; i += 2) {
          hits.set(exact[i], (hits.get(exact[i]) || 0) | exact[i + 1]);
        }
      }
      // Also check prefix matches for terms >= 3 chars for smooth type-ahead UX
      if (qTerm.length >= 3) {
        for (const indexedTerm of allTerms) {
          if (indexedTerm !== qTerm && indexedTerm.startsWith(qTerm)) {
            const postings = db.index[indexedTerm];
            for (let i = 0; i < postings.length; i += 2) {
              const docIdx = postings[i];
              hits.set(docIdx, (hits.get(docIdx) || 0) | postings[i + 1]);
            }
          }
        }
      }
      termMatchMaps.push(hits);
    }

    // Require AND across query terms
    if (termMatchMaps.some((m) => m.size === 0)) return [];
    const sortedMaps = termMatchMaps.sort((a, b) => a.size - b.size);
    const seed = sortedMaps[0];

    for (const [docIdx] of seed.entries()) {
      let ok = true;
      let score = 0;
      let combinedMask = 0;

      for (const map of sortedMaps) {
        const mask = map.get(docIdx);
        if (mask === undefined) {
          ok = false;
          break;
        }
        combinedMask |= mask;
        const idf = Math.log(1 + n / (1 + map.size));
        let fieldBoost = 0;
        if (mask & FIELD_MASK.TITLE) fieldBoost += FIELD_WEIGHTS[FIELD_MASK.TITLE];
        if (mask & FIELD_MASK.TAGS) fieldBoost += FIELD_WEIGHTS[FIELD_MASK.TAGS];
        if (mask & FIELD_MASK.AUTHOR) fieldBoost += FIELD_WEIGHTS[FIELD_MASK.AUTHOR];
        if (mask & FIELD_MASK.DESCRIPTION) fieldBoost += FIELD_WEIGHTS[FIELD_MASK.DESCRIPTION];
        if (mask & FIELD_MASK.URL) fieldBoost += FIELD_WEIGHTS[FIELD_MASK.URL];
        score += idf * fieldBoost;
      }

      if (ok) {
        candidateScores.set(docIdx, score);
        candidateMasks.set(docIdx, combinedMask);
      }
    }
  } else {
    for (let i = 0; i < n; i += 1) {
      candidateScores.set(i, 1);
      candidateMasks.set(i, 0);
    }
  }

  // Apply excluded terms via inverted index
  if (parsed.excludedTerms.length > 0) {
    for (const ex of parsed.excludedTerms) {
      const postings = db.index[ex];
      if (!postings) continue;
      for (let i = 0; i < postings.length; i += 2) {
        candidateScores.delete(postings[i]);
      }
    }
  }

  const results: SearchResultItem[] = [];

  for (const [docIdx, baseScore] of candidateScores.entries()) {
    const compact = db.entries[docIdx];
    const entry = hydrateEntry(db, compact);

    if (sourceTypes.size > 0 && !sourceTypes.has(entry.sourceType)) continue;
    if (authors.length > 0 && !authors.includes(entry.author.toLowerCase())) continue;
    if (domains.length > 0 && !domains.includes(entry.domain.toLowerCase())) continue;

    if (includeTags.length > 0 && !includeTags.every((t) => entry.tags.includes(t))) continue;
    if (excludeTags.length > 0 && excludeTags.some((t) => entry.tags.includes(t))) continue;

    // Field qualifiers
    let passesFields = true;
    for (const ff of parsed.fieldFilters) {
      if (ff.field === 'title' && !entry.title.toLowerCase().includes(ff.value)) passesFields = false;
      if (ff.field === 'author' && !entry.author.toLowerCase().includes(ff.value)) passesFields = false;
      if (ff.field === 'url' && !entry.url.toLowerCase().includes(ff.value)) passesFields = false;
      if (ff.field === 'domain' && !entry.domain.toLowerCase().includes(ff.value)) passesFields = false;
      if (ff.field === 'tag' && !entry.tags.some((t) => t.includes(ff.value))) passesFields = false;
      if (!passesFields) break;
    }
    if (!passesFields) continue;

    // Exact phrase match check
    if (parsed.phrases.length > 0) {
      const haystack = `${entry.title} ${entry.description} ${entry.author} ${entry.tags.join(' ')}`.toLowerCase();
      if (!parsed.phrases.every((phrase) => haystack.includes(phrase))) continue;
    }

    results.push({
      entry,
      score: Math.round(baseScore * 100) / 100,
      matchedFields: candidateMasks.get(docIdx) || 0,
    });
  }

  results.sort((a, b) => {
    if (filters.sort === 'title') {
      return a.entry.title.localeCompare(b.entry.title);
    }
    if (filters.sort === 'words') {
      return (b.entry.wordCount || 0) - (a.entry.wordCount || 0);
    }
    if (filters.sort === 'newest') {
      const da = a.entry.publishedAt || a.entry.updatedAt || '';
      const dbStr = b.entry.publishedAt || b.entry.updatedAt || '';
      return dbStr.localeCompare(da);
    }
    if (b.score !== a.score) return b.score - a.score;
    return a.entry.title.localeCompare(b.entry.title);
  });

  return results;
}

export function serializeDatabase(db: FolioDatabase, pretty = false): string {
  return pretty ? JSON.stringify(db, null, 2) : JSON.stringify(db);
}

/**
 * Validates and loads a portable .foliodb.json payload.
 * Rebuilds the inverted index if omitted (e.g., stripped minimal distribution files).
 */
export function parseDatabaseJson(raw: string): FolioDatabase {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('File is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Database payload must be a JSON object.');
  }
  const obj = parsed as Partial<FolioDatabase>;
  if (obj.format !== FOLIO_FORMAT) {
    throw new Error('Unsupported format: expected "foliodb".');
  }
  if (!Array.isArray(obj.entries) || !obj.dictionaries) {
    throw new Error('Missing required "entries" or "dictionaries" sections.');
  }

  const db = obj as FolioDatabase;
  if (!db.index || typeof db.index !== 'object' || Object.keys(db.index).length === 0) {
    return buildDatabase(extractEntries(db), {
      id: db.meta?.id,
      name: db.meta?.name,
      description: db.meta?.description,
      createdAt: db.meta?.createdAt,
      profiles: db.profiles || [],
    });
  }
  return db;
}

export function exportDatabaseNdjson(db: FolioDatabase): string {
  return extractEntries(db)
    .map((entry) => JSON.stringify(entry))
    .join('\n');
}

export function parseNdjsonToEntries(raw: string): EntryInput[] {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: EntryInput[] = [];
  for (const line of lines) {
    const obj = JSON.parse(line) as Partial<EntryInput>;
    if (!obj || typeof obj.url !== 'string') continue;
    out.push({
      url: obj.url,
      title: obj.title || obj.url,
      description: obj.description || '',
      tags: Array.isArray(obj.tags) ? obj.tags.map(String) : [],
      author: obj.author ? String(obj.author) : '',
      domain: obj.domain ? String(obj.domain) : undefined,
      sourceUrl: obj.sourceUrl || obj.url,
      sourceType: (obj.sourceType as SourceType) || 'manual',
      publishedAt: obj.publishedAt,
      wordCount: typeof obj.wordCount === 'number' ? obj.wordCount : undefined,
      status: obj.status,
      updatedAt: obj.updatedAt,
      extra: obj.extra,
    });
  }
  return out;
}

export async function compressGzip(text: string): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('Browser CompressionStream API is unavailable in this environment.');
  }
  const encoded = new TextEncoder().encode(text);
  const stream = new Blob([encoded]).stream().pipeThrough(new CompressionStream('gzip'));
  return await new Response(stream).blob();
}

export async function decompressGzip(blob: Blob): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser DecompressionStream API is unavailable in this environment.');
  }
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).text();
}

/**
 * Generates a self-contained single-file HTML reader that embeds the FolioDatabase safely.
 * Works completely offline via file:// with zero external dependencies.
 */
export function generateStandaloneReaderHtml(db: FolioDatabase): string {
  const safeDbJson = JSON.stringify(db)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const safeTitle = db.meta.name.replace(/[<>&"]/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] || c)
  );

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${safeTitle} — Portable Index Reader</title>
<style>
  :root { color-scheme: light; font-family: system-ui, -apple-system, sans-serif; color: #14181f; background: #f6f7f9; }
  body { margin: 0; padding: 32px 20px; }
  .wrap { max-width: 960px; margin: 0 auto; }
  header { border-bottom: 1px solid #e2e5ea; padding-bottom: 16px; margin-bottom: 24px; }
  h1 { margin: 0 0 6px; font-size: 24px; }
  .meta { font-size: 13px; color: #667080; font-family: ui-monospace, monospace; }
  .controls { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 20px; }
  input, select { font: inherit; font-size: 14px; padding: 9px 12px; border: 1px solid #cbd1da; border-radius: 6px; background: #fff; }
  input { flex: 1 1 280px; }
  .tags { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; font-size: 13px; }
  .tag-btn { background: none; border: none; padding: 2px 4px; color: #47505e; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; text-decoration-color: #cbd1da; }
  .tag-btn.active { color: #1e40af; font-weight: 600; text-decoration-color: #1e40af; }
  .item { background: #fff; border: 1px solid #e2e5ea; border-radius: 6px; padding: 16px 18px; margin-bottom: 12px; }
  .item h2 { margin: 0 0 6px; font-size: 17px; }
  .item a { color: #1e40af; text-decoration: none; }
  .item a:hover { text-decoration: underline; }
  .desc { margin: 0 0 10px; font-size: 14px; line-height: 1.55; color: #47505e; }
  .sub { font-size: 12px; color: #667080; }
  .empty { text-align: center; padding: 48px 20px; color: #667080; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${safeTitle}</h1>
    <div class="meta" id="db-meta"></div>
  </header>
  <div class="controls">
    <input id="q" type="search" placeholder="Search titles, descriptions, authors, tags (supports tag:foo, -exclude)..." />
    <select id="sort">
      <option value="relevance">Relevance</option>
      <option value="newest">Newest</option>
      <option value="title">Title A-Z</option>
      <option value="words">Word Count</option>
    </select>
  </div>
  <div class="tags" id="tag-bar"></div>
  <div id="count" class="sub" style="margin-bottom:12px;"></div>
  <main id="results"></main>
</div>
<script id="foliodb-data" type="application/json">${safeDbJson}</script>
<script>
(function(){
  const db = JSON.parse(document.getElementById('foliodb-data').textContent);
  const activeTags = new Set();
  const qEl = document.getElementById('q');
  const sortEl = document.getElementById('sort');
  const tagBar = document.getElementById('tag-bar');
  const resultsEl = document.getElementById('results');
  const countEl = document.getElementById('count');
  document.getElementById('db-meta').textContent =
    db.format + ' v' + db.version + ' · ' + db.meta.entryCount + ' entries · ' +
    db.meta.uniqueTagsCount + ' tags · checksum ' + db.meta.checksum;

  function safeUrl(u){
    if (typeof u !== 'string') return '#';
    if (/^https?:\\/\\//i.test(u) || u.startsWith('/')) return u;
    return '#';
  }
  function tokenize(s){
    return (s || '').toLowerCase().match(/[a-z0-9]+/g) || [];
  }
  function hydrate(e){
    return {
      url: e.url, title: e.title, desc: e.desc,
      author: e.authorIdx >= 0 ? db.dictionaries.authors[e.authorIdx] : '',
      tags: e.tagIdx.map(i => db.dictionaries.tags[i]),
      publishedAt: e.publishedAt || e.updatedAt || '',
      wordCount: e.wordCount || 0, status: e.status || ''
    };
  }
  function renderTags(){
    tagBar.textContent = '';
    db.dictionaries.tags.slice(0, 30).forEach((t, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tag-btn' + (activeTags.has(t) ? ' active' : '');
      btn.textContent = t + ' (' + db.tagCounts[i] + ')';
      btn.onclick = () => { activeTags.has(t) ? activeTags.delete(t) : activeTags.add(t); renderTags(); render(); };
      tagBar.appendChild(btn);
    });
  }
  function render(){
    const q = qEl.value.trim().toLowerCase();
    const tokens = tokenize(q);
    let hits = db.entries.map((raw, idx) => {
      const item = hydrate(raw);
      let score = 1;
      for (const t of activeTags) if (!item.tags.includes(t)) return null;
      if (tokens.length > 0) {
        const hay = (item.title + ' ' + item.desc + ' ' + item.author + ' ' + item.tags.join(' ')).toLowerCase();
        for (const tok of tokens) {
          if (!hay.includes(tok)) return null;
          if (item.title.toLowerCase().includes(tok)) score += 4;
          else if (item.tags.some(tg => tg.includes(tok))) score += 3;
          else score += 1;
        }
      }
      return { item, score };
    }).filter(Boolean);
    const sort = sortEl.value;
    hits.sort((a,b) => {
      if (sort === 'title') return a.item.title.localeCompare(b.item.title);
      if (sort === 'words') return b.item.wordCount - a.item.wordCount;
      if (sort === 'newest') return b.item.publishedAt.localeCompare(a.item.publishedAt);
      return b.score - a.score || a.item.title.localeCompare(b.item.title);
    });
    countEl.textContent = hits.length + ' matching entr' + (hits.length === 1 ? 'y' : 'ies');
    resultsEl.textContent = '';
    if (!hits.length) {
      const d = document.createElement('div'); d.className = 'empty'; d.textContent = 'No entries match your filters.'; resultsEl.appendChild(d); return;
    }
    hits.forEach(({ item }) => {
      const card = document.createElement('article'); card.className = 'item';
      const h2 = document.createElement('h2');
      const a = document.createElement('a'); a.href = safeUrl(item.url); a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = item.title;
      h2.appendChild(a); card.appendChild(h2);
      if (item.desc) { const p = document.createElement('p'); p.className = 'desc'; p.textContent = item.desc; card.appendChild(p); }
      const sub = document.createElement('div'); sub.className = 'sub';
      const parts = [];
      if (item.author) parts.push(item.author);
      if (item.publishedAt) parts.push(item.publishedAt.slice(0, 10));
      if (item.wordCount) parts.push(item.wordCount.toLocaleString() + ' words');
      if (item.status) parts.push(item.status);
      if (item.tags.length) parts.push(item.tags.join(', '));
      sub.textContent = parts.join(' · ');
      card.appendChild(sub);
      resultsEl.appendChild(card);
    });
  }
  qEl.addEventListener('input', render);
  sortEl.addEventListener('change', render);
  renderTags(); render();
})();
</script>
</body>
</html>`;
}

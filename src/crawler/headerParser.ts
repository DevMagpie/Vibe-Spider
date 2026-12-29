import type { EntryInput, HeaderRule } from '../types';

export interface HeaderParseResult {
  entry: EntryInput | null;
  formatDetected: 'kv-preamble' | 'yaml-frontmatter' | 'html-head' | 'html-comment' | 'json-ld' | 'none';
  rawFields: Record<string, string>;
  headerPreview: string;
}

const STANDARD_ALIASES: HeaderRule['aliases'] = {
  title: ['title', 'headline', 'name', 'story', 'work'],
  description: ['description', 'summary', 'synopsis', 'abstract', 'desc', 'blurb'],
  tags: ['tags', 'tag', 'keywords', 'genre', 'genres', 'categories', 'category', 'topics'],
  author: ['author', 'by', 'writer', 'creator', 'byline'],
  publishedAt: ['published', 'publishedat', 'date', 'created', 'updated', 'article:published_time', 'datepublished'],
  wordCount: ['words', 'wordcount', 'word_count', 'length'],
  status: ['status', 'state', 'completion'],
};

export function createDefaultHeaderRule(): HeaderRule {
  return {
    enabled: true,
    parseTextHeaders: true,
    parseHtmlHeaders: true,
    maxHeaderChars: 4096,
    maxHeaderLines: 45,
    tagDelimiter: ',',
    aliases: {
      title: [...STANDARD_ALIASES.title],
      description: [...STANDARD_ALIASES.description],
      tags: [...STANDARD_ALIASES.tags],
      author: [...STANDARD_ALIASES.author],
      publishedAt: [...STANDARD_ALIASES.publishedAt],
      wordCount: [...STANDARD_ALIASES.wordCount],
      status: [...STANDARD_ALIASES.status],
    },
    preserveExtraFields: true,
    requireTitleOrDescription: true,
  };
}

function parseWordCount(raw?: string): number | undefined {
  if (!raw) return undefined;
  const match = raw.replace(/,/g, '').match(/\d+/);
  if (!match) return undefined;
  const n = Number.parseInt(match[0], 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function splitTags(values: string[], delimiter: string): string[] {
  const sep = delimiter.trim() || ',';
  const out: string[] = [];
  for (const val of values) {
    if (!val) continue;
    const parts = val.includes(sep)
      ? val.split(sep)
      : sep === ',' && val.includes(';')
        ? val.split(';')
        : [val];
    for (const part of parts) {
      const clean = part.trim().replace(/^['"#]+|['"]+$/g, '').toLowerCase();
      if (clean && !out.includes(clean)) out.push(clean);
    }
  }
  return out;
}

function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/^story:/, '').replace(/^og:/, '');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–');
}

function parseAttrMap(tagHtml: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(tagHtml)) !== null) {
    attrs[m[1].toLowerCase()] = decodeHtmlEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

function mapFieldsToEntry(
  rawFields: Record<string, string>,
  multiTagValues: string[],
  sourceUrl: string,
  sourceType: 'header-txt' | 'header-html',
  rule: HeaderRule
): EntryInput | null {
  const lowerEntries = Object.entries(rawFields).map(([k, v]) => ({
    origKey: k,
    key: normalizeKey(k),
    val: v.trim(),
  })).filter((e) => e.val.length > 0);

  const findField = (keys: string[]): string | undefined => {
    const normalizedAliases = keys.map(normalizeKey);
    for (const alias of normalizedAliases) {
      const hit = lowerEntries.find((e) => e.key === alias);
      if (hit) return hit.val;
    }
    return undefined;
  };

  const title = findField(rule.aliases.title) || '';
  const description = findField(rule.aliases.description) || '';
  const author = findField(rule.aliases.author) || '';
  const publishedAt = findField(rule.aliases.publishedAt);
  const wordCountRaw = findField(rule.aliases.wordCount);
  const status = findField(rule.aliases.status);

  const tagStrings: string[] = [...multiTagValues];
  const tagAliases = rule.aliases.tags.map(normalizeKey);
  for (const e of lowerEntries) {
    if (tagAliases.includes(e.key)) {
      tagStrings.push(e.val);
    }
  }
  const tags = splitTags(tagStrings, rule.tagDelimiter);

  if (rule.requireTitleOrDescription && !title && !description) {
    return null;
  }

  const consumedAliases = new Set(
    [
      ...rule.aliases.title,
      ...rule.aliases.description,
      ...rule.aliases.tags,
      ...rule.aliases.author,
      ...rule.aliases.publishedAt,
      ...rule.aliases.wordCount,
      ...rule.aliases.status,
    ].map(normalizeKey)
  );

  const extra: Record<string, string> = {};
  if (rule.preserveExtraFields) {
    for (const e of lowerEntries) {
      if (!consumedAliases.has(e.key)) {
        extra[e.origKey] = e.val;
      }
    }
  }

  const fallbackTitle = sourceUrl.split('/').pop()?.replace(/\.(txt|html?|md)$/i, '') || sourceUrl;

  return {
    url: sourceUrl,
    title: title || fallbackTitle,
    description,
    tags,
    author,
    sourceUrl,
    sourceType,
    publishedAt,
    wordCount: parseWordCount(wordCountRaw),
    status,
    extra: Object.keys(extra).length > 0 ? extra : undefined,
  };
}

/**
 * Parses YAML frontmatter (`--- ... ---`) at the top of a plain-text file.
 */
function parseYamlFrontmatter(
  headText: string,
  tagDelimiter: string
): { fields: Record<string, string>; listTags: string[]; preview: string } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(headText.trimStart());
  if (!match) return null;

  const block = match[1];
  const fields: Record<string, string> = {};
  const listTags: string[] = [];
  const lines = block.split(/\r?\n/);

  let currentKey = '';
  let inListForTags = false;

  for (const line of lines) {
    const listItem = /^\s*-\s+(.+)$/.exec(line);
    if (listItem && currentKey) {
      const val = listItem[1].trim().replace(/^['"]|['"]$/g, '');
      if (inListForTags) {
        listTags.push(val);
      } else {
        fields[currentKey] = fields[currentKey] ? `${fields[currentKey]}${tagDelimiter} ${val}` : val;
      }
      continue;
    }

    const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (kv) {
      currentKey = kv[1].trim();
      const rawVal = kv[2].trim();
      inListForTags = /tag|keyword|genre|categor/i.test(currentKey);
      if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        const inner = rawVal.slice(1, -1);
        fields[currentKey] = inner.replace(/['"]/g, '');
      } else if (rawVal) {
        fields[currentKey] = rawVal.replace(/^['"]|['"]$/g, '');
      }
    } else if (currentKey && /^\s+\S/.test(line)) {
      fields[currentKey] = `${fields[currentKey] || ''} ${line.trim()}`.trim();
    }
  }

  return { fields, listTags, preview: match[0].trim() };
}

/**
 * Parses classic archival Key: Value headers at the top of a .txt or comment block.
 * Supports indented multi-line continuations and `---` / `===` / blank-line terminators.
 */
function parseKeyValueHeader(
  headText: string,
  maxLines: number
): { fields: Record<string, string>; preview: string } | null {
  const lines = headText.replace(/^\uFEFF/, '').split(/\r?\n/).slice(0, maxLines);
  const fields: Record<string, string> = {};
  const usedLines: string[] = [];

  let currentKey = '';
  let matchedAny = false;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      if (matchedAny) break;
      continue;
    }

    if (/^[-=]{3,}$/.test(trimmed)) {
      if (matchedAny) {
        usedLines.push(line);
        break;
      }
      continue;
    }

    const kv = /^([A-Za-z][A-Za-z0-9 _./-]{0,30}):\s*(.*)$/.exec(line);
    if (kv) {
      const key = kv[1].trim();
      const val = kv[2].trim();
      currentKey = key;
      matchedAny = true;
      usedLines.push(line);
      fields[key] = fields[key] ? `${fields[key]}, ${val}` : val;
      continue;
    }

    // Continuation line for previous multi-line key (e.g., Description:)
    if (matchedAny && currentKey && (/^\s{2,}\S/.test(line) || /^\t+\S/.test(line))) {
      fields[currentKey] = `${fields[currentKey]} ${trimmed}`.trim();
      usedLines.push(line);
      continue;
    }

    // Encountered body prose before hitting blank line
    break;
  }

  if (!matchedAny || Object.keys(fields).length === 0) return null;
  return { fields, preview: usedLines.join('\n') };
}

/**
 * Parses metadata from the head of a plain-text (.txt, .md) file.
 */
export function parseTextFileHeader(
  content: string,
  sourceUrl: string,
  rule: HeaderRule
): HeaderParseResult {
  if (!rule.enabled || !rule.parseTextHeaders || !content) {
    return { entry: null, formatDetected: 'none', rawFields: {}, headerPreview: '' };
  }

  const head = content.slice(0, Math.max(256, rule.maxHeaderChars));

  // 1. Try YAML frontmatter
  const yaml = parseYamlFrontmatter(head, rule.tagDelimiter);
  if (yaml && Object.keys(yaml.fields).length + yaml.listTags.length > 0) {
    const entry = mapFieldsToEntry(yaml.fields, yaml.listTags, sourceUrl, 'header-txt', rule);
    return {
      entry,
      formatDetected: 'yaml-frontmatter',
      rawFields: yaml.fields,
      headerPreview: yaml.preview,
    };
  }

  // 2. Try key-value preamble
  const kv = parseKeyValueHeader(head, rule.maxHeaderLines);
  if (kv) {
    const entry = mapFieldsToEntry(kv.fields, [], sourceUrl, 'header-txt', rule);
    return {
      entry,
      formatDetected: 'kv-preamble',
      rawFields: kv.fields,
      headerPreview: kv.preview,
    };
  }

  return { entry: null, formatDetected: 'none', rawFields: {}, headerPreview: '' };
}

/**
 * Parses metadata from the head of an HTML file:
 * checks leading HTML comment headers, <head><meta> tags, <title>, JSON-LD, and <dl> header blocks.
 */
export function parseHtmlFileHeader(
  html: string,
  sourceUrl: string,
  rule: HeaderRule
): HeaderParseResult {
  if (!rule.enabled || !rule.parseHtmlHeaders || !html) {
    return { entry: null, formatDetected: 'none', rawFields: {}, headerPreview: '' };
  }

  // Keep a generous head window so <head> + JSON-LD + comment headers are always included
  const headWindow = html.slice(0, Math.max(rule.maxHeaderChars, 8192));
  const mergedFields: Record<string, string> = {};
  const multiTags: string[] = [];
  const previewLines: string[] = [];
  let detected: HeaderParseResult['formatDetected'] = 'none';

  // 1. Leading HTML comment header (e.g. <!-- Title: ... Tags: ... -->)
  const leadingComment = /^\s*<!--([\s\S]*?)-->/.exec(headWindow);
  if (leadingComment) {
    const kv = parseKeyValueHeader(leadingComment[1].trim(), rule.maxHeaderLines);
    if (kv) {
      Object.assign(mergedFields, kv.fields);
      previewLines.push(`<!--\n${kv.preview}\n-->`);
      detected = 'html-comment';
    }
  }

  // 2. Extract JSON-LD inside headWindow
  const ldRe = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldRe.exec(headWindow)) !== null) {
    try {
      const data = JSON.parse(ldMatch[1].trim()) as Record<string, unknown>;
      if (data && typeof data === 'object') {
        if (typeof data.headline === 'string' && !mergedFields.title) {
          mergedFields.title = data.headline;
        } else if (typeof data.name === 'string' && !mergedFields.title) {
          mergedFields.title = data.name;
        }
        if (typeof data.description === 'string' && !mergedFields.description) {
          mergedFields.description = data.description;
        }
        if (data.author) {
          const a = data.author as { name?: string } | string;
          if (typeof a === 'string' && !mergedFields.author) mergedFields.author = a;
          else if (typeof a === 'object' && typeof a.name === 'string' && !mergedFields.author) {
            mergedFields.author = a.name;
          }
        }
        if (typeof data.keywords === 'string') multiTags.push(data.keywords);
        else if (Array.isArray(data.keywords)) {
          multiTags.push(...data.keywords.map(String));
        }
        if (typeof data.datePublished === 'string' && !mergedFields.publishedAt) {
          mergedFields.publishedAt = data.datePublished;
        }
        if (typeof data.wordCount === 'number' || typeof data.wordCount === 'string') {
          if (!mergedFields.wordCount) mergedFields.wordCount = String(data.wordCount);
        }
        if (detected === 'none') detected = 'json-ld';
      }
    } catch {
      // Ignore invalid JSON-LD
    }
  }

  // 3. Extract <title> and <meta> tags
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(headWindow);
  if (titleMatch && !mergedFields.title) {
    mergedFields.title = decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim());
    previewLines.push(`<title>${mergedFields.title}</title>`);
    if (detected === 'none') detected = 'html-head';
  }

  const metaRe = /<meta\s+[^>]*>/gi;
  let metaMatch: RegExpExecArray | null;
  while ((metaMatch = metaRe.exec(headWindow)) !== null) {
    const attrs = parseAttrMap(metaMatch[0]);
    const key = (attrs.name || attrs.property || attrs['http-equiv'] || '').trim();
    const val = (attrs.content || '').trim();
    if (!key || !val) continue;

    if (key.toLowerCase() === 'article:tag' || key.toLowerCase() === 'story:tag') {
      multiTags.push(val);
      previewLines.push(`<meta ${key}="${val}">`);
    } else if (!mergedFields[key]) {
      mergedFields[key] = val;
      if (previewLines.length < 12) {
        previewLines.push(`<meta ${key}="${val}">`);
      }
    }
    if (detected === 'none') detected = 'html-head';
  }

  // 4. Optional top-of-body <dl> definition list metadata fallback (e.g. Published / Tags / Status)
  const dlMatch = /<dl[^>]*class=["'][^"']*header[^"']*["'][^>]*>([\s\S]*?)<\/dl>/i.exec(headWindow);
  if (dlMatch) {
    const pairRe = /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi;
    let pm: RegExpExecArray | null;
    while ((pm = pairRe.exec(dlMatch[1])) !== null) {
      const k = decodeHtmlEntities(pm[1].replace(/<[^>]+>/g, '').trim());
      const v = decodeHtmlEntities(pm[2].replace(/<[^>]+>/g, '').trim());
      if (k && v && !mergedFields[k]) mergedFields[k] = v;
    }
  }

  if (Object.keys(mergedFields).length === 0 && multiTags.length === 0) {
    return { entry: null, formatDetected: 'none', rawFields: {}, headerPreview: '' };
  }

  const entry = mapFieldsToEntry(mergedFields, multiTags, sourceUrl, 'header-html', rule);
  return {
    entry,
    formatDetected: detected,
    rawFields: mergedFields,
    headerPreview: previewLines.join('\n'),
  };
}

import type { EntryInput, SelectorRule } from '../types';
import { resolveUrl } from './urlScope';

export interface SelectorExtractionDiagnostics {
  itemNodesMatched: number;
  urlMatched: number;
  titleMatched: number;
  descriptionMatched: number;
  tagsMatched: number;
  authorMatched: number;
  errors: string[];
}

export interface SelectorExtractionResult {
  entries: EntryInput[];
  diagnostics: SelectorExtractionDiagnostics;
}

function safeQueryAll(root: ParentNode, selector: string, errors: string[]): Element[] {
  const s = selector.trim();
  if (!s) return [];
  try {
    return Array.from(root.querySelectorAll(s));
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid CSS selector';
    if (!errors.includes(`${s}: ${msg}`)) {
      errors.push(`${s}: ${msg}`);
    }
    return [];
  }
}

function safeQueryOne(root: ParentNode, selector: string, errors: string[]): Element | null {
  const list = safeQueryAll(root, selector, errors);
  return list.length > 0 ? list[0] : null;
}

function parseWordCountText(raw: string): number | undefined {
  const match = raw.replace(/,/g, '').match(/\d+/);
  if (!match) return undefined;
  const n = Number.parseInt(match[0], 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Extracts structured catalog entries from an HTML document using the browser's native DOMParser
 * and user-defined CSS selectors for item containers, target URL, title, description, and tags.
 */
export function extractEntriesBySelectors(
  html: string,
  pageUrl: string,
  rule: SelectorRule
): SelectorExtractionResult {
  const diagnostics: SelectorExtractionDiagnostics = {
    itemNodesMatched: 0,
    urlMatched: 0,
    titleMatched: 0,
    descriptionMatched: 0,
    tagsMatched: 0,
    authorMatched: 0,
    errors: [],
  };

  if (!rule.enabled || !rule.itemSelector.trim() || !html.trim()) {
    return { entries: [], diagnostics };
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const items = safeQueryAll(doc, rule.itemSelector, diagnostics.errors);
  diagnostics.itemNodesMatched = items.length;

  const entries: EntryInput[] = [];
  const delim = rule.tagDelimiter.trim() || ',';

  for (const itemEl of items) {
    const urlEl = safeQueryOne(itemEl, rule.urlSelector || 'a', diagnostics.errors);
    const attrName = (rule.urlAttribute || 'href').trim();
    const rawHref = urlEl?.getAttribute(attrName) || '';
    const resolvedUrl = resolveUrl(rawHref, pageUrl);
    if (resolvedUrl) diagnostics.urlMatched += 1;

    const titleEl = safeQueryOne(itemEl, rule.titleSelector, diagnostics.errors);
    const title = (titleEl?.textContent || '').replace(/\s+/g, ' ').trim();
    if (title) diagnostics.titleMatched += 1;

    const descEl = rule.descriptionSelector.trim()
      ? safeQueryOne(itemEl, rule.descriptionSelector, diagnostics.errors)
      : null;
    const description = (descEl?.textContent || '').replace(/\s+/g, ' ').trim();
    if (description) diagnostics.descriptionMatched += 1;

    const tagEls = rule.tagsSelector.trim()
      ? safeQueryAll(itemEl, rule.tagsSelector, diagnostics.errors)
      : [];
    const tags: string[] = [];
    for (const tel of tagEls) {
      const txt = (tel.textContent || '').trim();
      if (!txt) continue;
      const parts = txt.includes(delim) ? txt.split(delim) : [txt];
      for (const p of parts) {
        const clean = p.trim().toLowerCase();
        if (clean && !tags.includes(clean)) tags.push(clean);
      }
    }
    if (tags.length > 0) diagnostics.tagsMatched += 1;

    const authorEl = rule.authorSelector.trim()
      ? safeQueryOne(itemEl, rule.authorSelector, diagnostics.errors)
      : null;
    const author = (authorEl?.textContent || '').replace(/\s+/g, ' ').trim();
    if (author) diagnostics.authorMatched += 1;

    const dateEl = rule.dateSelector.trim()
      ? safeQueryOne(itemEl, rule.dateSelector, diagnostics.errors)
      : null;
    const publishedAt =
      (dateEl?.getAttribute('datetime') || dateEl?.textContent || '').replace(/\s+/g, ' ').trim() ||
      undefined;

    const wordsEl = rule.wordCountSelector.trim()
      ? safeQueryOne(itemEl, rule.wordCountSelector, diagnostics.errors)
      : null;
    const wordCount = wordsEl ? parseWordCountText(wordsEl.textContent || '') : undefined;

    const statusEl = rule.statusSelector.trim()
      ? safeQueryOne(itemEl, rule.statusSelector, diagnostics.errors)
      : null;
    const status = (statusEl?.textContent || '').replace(/\s+/g, ' ').trim() || undefined;

    if (!resolvedUrl && !title) continue;

    entries.push({
      url: resolvedUrl || pageUrl,
      title: title || resolvedUrl || pageUrl,
      description,
      tags,
      author,
      sourceUrl: pageUrl,
      sourceType: 'selector',
      publishedAt,
      wordCount,
      status,
    });
  }

  return { entries, diagnostics };
}

/**
 * Extracts outbound crawlable links from an HTML page, optionally restricted by followLinksSelector.
 */
export function extractLinksFromHtml(
  html: string,
  pageUrl: string,
  followLinksSelector?: string
): string[] {
  if (!html.trim()) return [];
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const errors: string[] = [];
  const selector = followLinksSelector?.trim() || 'a[href]';
  const nodes = safeQueryAll(doc, selector, errors);

  const unique = new Set<string>();
  for (const node of nodes) {
    const href = node.getAttribute('href') || '';
    const resolved = resolveUrl(href, pageUrl);
    if (resolved) unique.add(resolved);
  }
  return Array.from(unique);
}

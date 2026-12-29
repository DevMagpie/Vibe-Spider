import type {
  CrawlLogEvent,
  CrawlProfile,
  CrawlQueueItem,
  EntryInput,
  RelayConfig,
  RelayInterventionFlag,
} from '../types';
import { extractEntriesBySelectors, extractLinksFromHtml } from './htmlExtractor';
import { parseHtmlFileHeader, parseTextFileHeader } from './headerParser';
import { relayGetFlagStatus, relayScrapePage, relayWaitForFlag } from './relayClient';
import { detectDocumentKind, evaluateUrlScope, normalizeQueueUrl } from './urlScope';

export interface ActiveFlagPause {
  flagId: string;
  targetUrl: string;
  reason: string;
  snapshotText?: string;
  screenshotDataUrl?: string | null;
  status: 'waiting' | 'timeout' | 'resolved' | 'dismissed';
}

export interface CrawlRunCallbacks {
  onQueueUpdate: (queue: CrawlQueueItem[]) => void;
  onLog: (event: CrawlLogEvent) => void;
  onEntriesDiscovered: (entries: EntryInput[]) => void;
  onFlagPause: (flag: ActiveFlagPause | null) => void;
}

export interface CrawlController {
  abort: () => void;
  skipCurrentFlag: () => void;
  retryCurrentFlag: () => void;
}

function makeLog(level: CrawlLogEvent['level'], message: string, url?: string): CrawlLogEvent {
  return {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    level,
    url,
    message,
  };
}

export interface FetchedDocument {
  finalUrl: string;
  contentType: string;
  body: string;
  status: number;
  flagged?: boolean;
  flagId?: string;
  error?: string;
}

/**
 * Fetches a single page using either RelayBrowser API or Direct Public Fetch (with same-origin fast path).
 */
export async function fetchDocumentForProfile(
  url: string,
  profile: CrawlProfile,
  relayConfig: RelayConfig
): Promise<FetchedDocument> {
  // Always allow same-origin relative assets (such as /sample-archive/...) directly
  if (url.startsWith('/')) {
    const res = await fetch(url);
    const body = await res.text();
    return {
      finalUrl: url,
      contentType: res.headers.get('content-type') || '',
      body,
      status: res.status,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  }

  if (profile.engine === 'relay') {
    if (!relayConfig.baseUrl || !relayConfig.appId || !relayConfig.apiKey) {
      throw new Error('RelayBrowser is not connected. Open Relay Setup to pair or enter credentials.');
    }
    const { status, result } = await relayScrapePage(relayConfig, {
      url,
      waitForSelector: profile.scope.waitForSelector.trim() || undefined,
      expectedText: profile.scope.expectedText.trim() || undefined,
      timeoutMs: profile.scope.timeoutMs || 5000,
      autoFlagOnMissing: profile.scope.autoFlagOnMissing,
      flagReason: `Missing expected content while indexing ${url}`,
    });

    if (status === 422 || result.flagged) {
      return {
        finalUrl: result.url || url,
        contentType: 'text/html',
        body: result.extractedHtml || result.extractedText || '',
        status: 422,
        flagged: true,
        flagId: result.flagId,
        error: result.error || 'RelayBrowser flagged this page for human intervention.',
      };
    }

    const body = result.extractedHtml || result.extractedText || '';
    const inferredCt = body.trimStart().startsWith('<') ? 'text/html' : 'text/plain';
    return {
      finalUrl: result.url || url,
      contentType: inferredCt,
      body,
      status: result.statusCode || 200,
    };
  }

  // Direct Public Fetch via backend SSRF-safe proxy
  const res = await fetch('/api/fetch-page', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    finalUrl?: string;
    contentType?: string;
    body?: string;
    status?: number;
    error?: string;
  };

  if (!res.ok || !data.ok) {
    throw new Error(data.error || `Failed to fetch URL (HTTP ${res.status})`);
  }

  return {
    finalUrl: data.finalUrl || url,
    contentType: data.contentType || '',
    body: data.body || '',
    status: data.status || 200,
  };
}

/**
 * Extracts entries from a fetched document using selector rules and/or file-header rules.
 */
export function extractFromDocument(
  doc: FetchedDocument,
  profile: CrawlProfile
): { entries: EntryInput[]; discoveredLinks: string[]; sourceSummary: string } {
  const kind = detectDocumentKind(doc.finalUrl, doc.contentType);
  const collected: EntryInput[] = [];
  const discoveredLinks: string[] = [];
  const tags: string[] = [];

  if (kind === 'text') {
    if (profile.headers.enabled && profile.headers.parseTextHeaders) {
      const parsed = parseTextFileHeader(doc.body, doc.finalUrl, profile.headers);
      if (parsed.entry) {
        collected.push(parsed.entry);
        tags.push(`header:${parsed.formatDetected}`);
      }
    }
    return { entries: collected, discoveredLinks, sourceSummary: tags.join(', ') || 'text-no-header' };
  }

  if (kind === 'html') {
    // 1. Selector-based index items
    if (profile.selectors.enabled && profile.selectors.itemSelector.trim()) {
      const selResult = extractEntriesBySelectors(doc.body, doc.finalUrl, profile.selectors);
      if (selResult.entries.length > 0) {
        collected.push(...selResult.entries);
        tags.push(`selectors:${selResult.entries.length}`);
      }
    }

    // 2. HTML <head> / comment / JSON-LD file header
    if (profile.headers.enabled && profile.headers.parseHtmlHeaders) {
      const headResult = parseHtmlFileHeader(doc.body, doc.finalUrl, profile.headers);
      // Only emit standalone head entry if this wasn't purely a multi-item index page, OR if explicit comment/JSON-LD story metadata exists
      const isCatalogPage = collected.length >= 2;
      if (headResult.entry && (!isCatalogPage || headResult.formatDetected === 'html-comment' || headResult.formatDetected === 'json-ld')) {
        collected.push(headResult.entry);
        tags.push(`head:${headResult.formatDetected}`);
      }
    }

    // 3. Outbound links for bounded breadth-first crawling
    const links = extractLinksFromHtml(
      doc.body,
      doc.finalUrl,
      profile.scope.followLinksSelector
    );
    discoveredLinks.push(...links);
  }

  return {
    entries: collected,
    discoveredLinks,
    sourceSummary: tags.join(', ') || 'no-items',
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Runs a bounded, scoped breadth-first crawl against a CrawlProfile.
 * Supports human-in-the-loop pause/wait/retry when RelayBrowser returns HTTP 422 flags.
 */
export function startScopedCrawl(
  profile: CrawlProfile,
  relayConfig: RelayConfig,
  callbacks: CrawlRunCallbacks
): { promise: Promise<void>; controller: CrawlController } {
  let aborted = false;
  const flagState: { action: 'none' | 'skip' | 'retry' } = { action: 'none' };
  let activeWaitAbort: AbortController | null = null;

  const controller: CrawlController = {
    abort: () => {
      aborted = true;
      activeWaitAbort?.abort();
    },
    skipCurrentFlag: () => {
      flagState.action = 'skip';
      activeWaitAbort?.abort();
    },
    retryCurrentFlag: () => {
      flagState.action = 'retry';
      activeWaitAbort?.abort();
    },
  };

  const run = async () => {
    const queue: CrawlQueueItem[] = [];
    const seen = new Set<string>();
    const seeds = profile.scope.seedUrls.map((s) => s.trim()).filter(Boolean);

    if (seeds.length === 0) {
      callbacks.onLog(makeLog('error', 'No seed URLs configured in this crawl profile.'));
      return;
    }

    for (const seed of seeds) {
      const normalized = normalizeQueueUrl(seed);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      queue.push({ url: normalized, depth: 0, status: 'queued' });
    }

    callbacks.onQueueUpdate([...queue]);
    callbacks.onLog(
      makeLog(
        'info',
        `Started crawl "${profile.name}" (${profile.engine} mode, max ${profile.scope.maxPages} pages, depth ${profile.scope.maxDepth}).`
      )
    );

    let fetchedCount = 0;

    for (let i = 0; i < queue.length; i += 1) {
      if (aborted) {
        callbacks.onLog(makeLog('warn', 'Crawl aborted by operator.'));
        break;
      }

      if (fetchedCount >= profile.scope.maxPages) {
        callbacks.onLog(
          makeLog('info', `Reached maxPages limit (${profile.scope.maxPages}). Stopping queue.`)
        );
        break;
      }

      const item = queue[i];
      const decision = evaluateUrlScope(item.url, profile.scope);
      if (!decision.allowed) {
        item.status = 'skipped';
        item.note = decision.reason;
        callbacks.onQueueUpdate([...queue]);
        callbacks.onLog(makeLog('info', `Skipped out-of-scope URL: ${decision.reason}`, item.url));
        continue;
      }

      if (fetchedCount > 0 && profile.scope.delayMs > 0) {
        await sleep(profile.scope.delayMs);
        if (aborted) break;
      }

      item.status = 'fetching';
      callbacks.onQueueUpdate([...queue]);

      let doc: FetchedDocument | null = null;
      let retryCurrent = true;

      while (retryCurrent && !aborted) {
        retryCurrent = false;
        try {
          doc = await fetchDocumentForProfile(item.url, profile, relayConfig);
          fetchedCount += 1;
        } catch (err) {
          item.status = 'error';
          item.error = err instanceof Error ? err.message : 'Fetch error';
          callbacks.onQueueUpdate([...queue]);
          callbacks.onLog(makeLog('error', `Failed to fetch: ${item.error}`, item.url));
          break;
        }

        if (doc.flagged && doc.flagId && profile.engine === 'relay') {
          item.status = 'flagged';
          item.note = `Waiting on flag ${doc.flagId}`;
          callbacks.onQueueUpdate([...queue]);
          callbacks.onLog(
            makeLog('warn', `RelayBrowser flagged session (${doc.flagId}). Waiting for human resolution.`, item.url)
          );

          let flagMeta: RelayInterventionFlag | null = null;
          try {
            flagMeta = await relayGetFlagStatus(relayConfig, doc.flagId);
          } catch {
            // Continue with minimal details
          }

          callbacks.onFlagPause({
            flagId: doc.flagId,
            targetUrl: item.url,
            reason: flagMeta?.reason || doc.error || 'Challenge or login required',
            snapshotText: flagMeta?.snapshotText,
            screenshotDataUrl: flagMeta?.screenshotDataUrl,
            status: 'waiting',
          });

          flagState.action = 'none';
          activeWaitAbort = new AbortController();

          try {
            const waitRes = await relayWaitForFlag(
              relayConfig,
              doc.flagId,
              60000,
              activeWaitAbort.signal
            );
            activeWaitAbort = null;

            if (waitRes.status === 'resolved') {
              callbacks.onFlagPause(null);
              callbacks.onLog(
                makeLog('success', `Flag ${doc.flagId} resolved by operator. Retrying page.`, item.url)
              );
              retryCurrent = true;
            } else if (waitRes.status === 'dismissed') {
              callbacks.onFlagPause(null);
              item.status = 'skipped';
              item.note = 'Flag dismissed';
              callbacks.onLog(makeLog('warn', `Flag ${doc.flagId} dismissed. Skipping page.`, item.url));
              doc = null;
            } else {
              callbacks.onFlagPause({
                flagId: doc.flagId,
                targetUrl: item.url,
                reason: flagMeta?.reason || doc.error || 'Timed out waiting for resolution',
                snapshotText: flagMeta?.snapshotText,
                screenshotDataUrl: flagMeta?.screenshotDataUrl,
                status: 'timeout',
              });
              item.status = 'skipped';
              item.note = 'Flag wait timed out';
              callbacks.onLog(makeLog('warn', `Flag ${doc.flagId} wait timed out. Skipping.`, item.url));
              doc = null;
            }
          } catch {
            activeWaitAbort = null;
            callbacks.onFlagPause(null);
            const currentAction = ((): 'none' | 'skip' | 'retry' => flagState.action)();
            if (currentAction === 'retry') {
              retryCurrent = true;
            } else {
              item.status = 'skipped';
              item.note = 'Skipped during flag pause';
              doc = null;
            }
          }
        }
      }

      if (!doc || item.status === 'error' || item.status === 'skipped') {
        callbacks.onQueueUpdate([...queue]);
        continue;
      }

      const { entries, discoveredLinks, sourceSummary } = extractFromDocument(doc, profile);
      item.status = 'done';
      item.sourceType = sourceSummary;
      item.extractedCount = entries.length;

      if (entries.length > 0) {
        callbacks.onEntriesDiscovered(entries);
        callbacks.onLog(
          makeLog('success', `Indexed ${entries.length} item(s) [${sourceSummary}].`, item.url)
        );
      } else {
        callbacks.onLog(makeLog('info', `Fetched (${doc.status}), no matching entries found.`, item.url));
      }

      // Enqueue scoped outbound links if below maxDepth
      if (item.depth < profile.scope.maxDepth && discoveredLinks.length > 0) {
        let added = 0;
        for (const rawLink of discoveredLinks) {
          const normalizedLink = normalizeQueueUrl(rawLink);
          if (!normalizedLink || seen.has(normalizedLink)) continue;
          const kind = detectDocumentKind(normalizedLink);
          if (kind === 'other') continue;

          const linkScope = evaluateUrlScope(normalizedLink, profile.scope);
          seen.add(normalizedLink);
          if (linkScope.allowed) {
            queue.push({ url: normalizedLink, depth: item.depth + 1, status: 'queued' });
            added += 1;
          } else {
            queue.push({
              url: normalizedLink,
              depth: item.depth + 1,
              status: 'skipped',
              note: linkScope.reason,
            });
          }
        }
        if (added > 0) {
          callbacks.onLog(makeLog('info', `Queued ${added} in-scope link(s) from page.`, item.url));
        }
      }

      callbacks.onQueueUpdate([...queue]);
    }

    callbacks.onFlagPause(null);
    callbacks.onLog(makeLog('success', `Crawl complete. Fetched ${fetchedCount} page(s).`));
  };

  return { promise: run(), controller };
}

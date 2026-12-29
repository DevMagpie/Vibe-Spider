export type SourceType = 'selector' | 'header-txt' | 'header-html' | 'manual';

export type FetchEngineMode = 'relay' | 'direct' | 'local';

export type SortOption = 'relevance' | 'newest' | 'title' | 'words';

export type ViewTab = 'search' | 'crawler' | 'rules' | 'database' | 'docs';

export interface SelectorRule {
  enabled: boolean;
  /** CSS selector matching each item container on an index or author page */
  itemSelector: string;
  /** CSS selector relative to itemSelector for the target link */
  urlSelector: string;
  /** Attribute on urlSelector element to extract URL from (default: "href") */
  urlAttribute: string;
  /** CSS selector relative to itemSelector for item title */
  titleSelector: string;
  /** CSS selector relative to itemSelector for item description */
  descriptionSelector: string;
  /** CSS selector relative to itemSelector for tag node(s) */
  tagsSelector: string;
  /** Optional delimiter when a single tag element holds multiple tags */
  tagDelimiter: string;
  /** Optional CSS selector relative to itemSelector for author */
  authorSelector: string;
  /** Optional CSS selector relative to itemSelector for date */
  dateSelector: string;
  /** Optional CSS selector relative to itemSelector for word count */
  wordCountSelector: string;
  /** Optional CSS selector relative to itemSelector for status */
  statusSelector: string;
}

export interface HeaderRule {
  enabled: boolean;
  /** Inspect plain text (.txt, .md) header blocks */
  parseTextHeaders: boolean;
  /** Inspect HTML (<head>, <meta>, JSON-LD, leading comments) headers */
  parseHtmlHeaders: boolean;
  /** Maximum characters to read from the head of a file */
  maxHeaderChars: number;
  /** Maximum lines to read when parsing plain-text headers */
  maxHeaderLines: number;
  /** Tag separator inside header values */
  tagDelimiter: string;
  /** Comma-separated custom header keys mapped to standard fields */
  aliases: {
    title: string[];
    description: string[];
    tags: string[];
    author: string[];
    publishedAt: string[];
    wordCount: string[];
    status: string[];
  };
  /** Preserve non-standard header fields in entry.extra */
  preserveExtraFields: boolean;
  /** Require at least a title or description to emit a header-based entry */
  requireTitleOrDescription: boolean;
}

export interface ScopeRule {
  /** Starting URLs to enqueue at depth 0 */
  seedUrls: string[];
  /** Allowed hostnames (empty = same host as seed URLs) */
  allowedHosts: string[];
  /** Include glob or /regex/ patterns (empty = allow all within allowedHosts) */
  includePatterns: string[];
  /** Exclude glob or /regex/ patterns (evaluated before include) */
  excludePatterns: string[];
  /** Optional CSS selector restricting which links are followed for crawling */
  followLinksSelector: string;
  /** Maximum link depth from seed URLs (0 = seeds only) */
  maxDepth: number;
  /** Hard cap on total fetched pages per crawl run */
  maxPages: number;
  /** Delay between requests in milliseconds */
  delayMs: number;
  /** Optional RelayBrowser waitForSelector */
  waitForSelector: string;
  /** Optional RelayBrowser expectedText check */
  expectedText: string;
  /** Optional RelayBrowser selector wait timeout (500-30000 ms) */
  timeoutMs: number;
  /** Automatically flag RelayBrowser session when expected selector/text is missing */
  autoFlagOnMissing: boolean;
}

export interface CrawlProfile {
  id: string;
  name: string;
  description: string;
  engine: FetchEngineMode;
  scope: ScopeRule;
  selectors: SelectorRule;
  headers: HeaderRule;
  updatedAt: string;
}

export interface EntryInput {
  url: string;
  title: string;
  description: string;
  tags: string[];
  author?: string;
  domain?: string;
  sourceUrl: string;
  sourceType: SourceType;
  publishedAt?: string;
  wordCount?: number;
  status?: string;
  updatedAt?: string;
  extra?: Record<string, string>;
}

export interface IndexedEntry extends EntryInput {
  id: number;
  author: string;
  domain: string;
  updatedAt: string;
}

/**
 * Compact integer-dictionary representation stored on disk inside .foliodb.json
 */
export interface CompactEntry {
  id: number;
  url: string;
  title: string;
  desc: string;
  authorIdx: number;
  domainIdx: number;
  tagIdx: number[];
  sourceUrl: string;
  sourceType: SourceType;
  publishedAt?: string;
  wordCount?: number;
  status?: string;
  updatedAt: string;
  extra?: Record<string, string>;
}

export interface FolioDbMeta {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  entryCount: number;
  uniqueTagsCount: number;
  uniqueAuthorsCount: number;
  uniqueDomainsCount: number;
  tokenCount: number;
  checksum: string;
}

export interface FolioDatabase {
  format: 'foliodb';
  version: '1.0.0';
  meta: FolioDbMeta;
  profiles: CrawlProfile[];
  dictionaries: {
    tags: string[];
    authors: string[];
    domains: string[];
  };
  tagCounts: number[];
  authorCounts: number[];
  domainCounts: number[];
  entries: CompactEntry[];
  /**
   * Inverted index mapping lowercase normalized term -> flat [docIndex, fieldMask, ...] pairs.
   * fieldMask bits: 1=title, 2=tags, 4=author, 8=description, 16=url
   */
  index: Record<string, number[]>;
}

export interface SearchFilters {
  query: string;
  includeTags: string[];
  excludeTags: string[];
  authors: string[];
  domains: string[];
  sourceTypes: SourceType[];
  sort: SortOption;
}

export interface SearchResultItem {
  entry: IndexedEntry;
  score: number;
  matchedFields: number;
}

export interface CrawlQueueItem {
  url: string;
  depth: number;
  status: 'queued' | 'fetching' | 'done' | 'flagged' | 'skipped' | 'error';
  sourceType?: string;
  extractedCount?: number;
  error?: string;
  note?: string;
}

export interface CrawlLogEvent {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error';
  url?: string;
  message: string;
}

/* RelayBrowser API types matching OpenAPI 3.1.0 spec */
export type RelayConnectionMode = 'desktop' | 'server';

export type RelayAppStatus = 'idle' | 'active' | 'flagged' | 'resolved' | 'error';

export type RelayFlagStatus = 'open' | 'resolved' | 'dismissed';

export interface RelayBrowserApp {
  id: string;
  name: string;
  description: string;
  initialUrl: string;
  userAgentPreset: 'chrome-mac' | 'chrome-win' | 'chrome-linux';
  apiKeyPrefix: string;
  status: RelayAppStatus;
  currentUrl: string;
  pageTitle: string;
  activeFlagId: string | null;
  cookiesCount: number;
  lastFrameUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RelayConfig {
  mode: RelayConnectionMode;
  baseUrl: string;
  appId: string;
  /** Held strictly in React memory — never persisted to localStorage */
  apiKey: string;
  connectedApp: RelayBrowserApp | null;
}

export interface RelayScrapeRequest {
  url?: string;
  waitForSelector?: string;
  extractSelector?: string;
  expectedText?: string;
  timeoutMs?: number;
  autoFlagOnMissing?: boolean;
  flagReason?: string;
}

export interface RelayScrapeResult {
  ok: boolean;
  flagged?: boolean;
  flagId?: string;
  url: string;
  title: string;
  statusCode: number | null;
  extractedText: string;
  extractedHtml: string;
  cookiesCount: number;
  durationMs: number;
  error?: string;
}

export interface RelayInterventionFlag {
  id: string;
  appId: string;
  appName?: string;
  reason: string;
  expectedSelector: string;
  expectedText: string;
  targetUrl: string;
  snapshotText: string;
  screenshotDataUrl: string | null;
  status: RelayFlagStatus;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface RelayFlagWaitResult {
  status: 'resolved' | 'dismissed' | 'timeout';
  flag: RelayInterventionFlag | null;
}

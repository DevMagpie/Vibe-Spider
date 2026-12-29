import type { CrawlProfile, EntryInput, FolioDatabase } from '../types';
import { buildDatabase } from '../db/portableEngine';
import { createDefaultHeaderRule } from '../crawler/headerParser';

export const DEFAULT_SAMPLE_PROFILE: CrawlProfile = {
  id: 'prof_northern_coast_sample',
  name: 'Northern Coast Sample Archive',
  description:
    'Demonstrates bounded crawling across pre-existing catalogue & author pages plus .txt/.html file-header extraction, excluding /forum/*.',
  engine: 'direct',
  scope: {
    seedUrls: ['/sample-archive/index.html'],
    allowedHosts: [],
    includePatterns: ['/sample-archive/*'],
    excludePatterns: ['*/forum/*', '*/comments/*', '*.png', '*.jpg'],
    followLinksSelector: '.index-nav a, .story-link',
    maxDepth: 2,
    maxPages: 25,
    delayMs: 80,
    waitForSelector: '',
    expectedText: '',
    timeoutMs: 5000,
    autoFlagOnMissing: true,
  },
  selectors: {
    enabled: true,
    itemSelector: 'article.story-entry',
    urlSelector: 'a.story-link',
    urlAttribute: 'href',
    titleSelector: 'a.story-link',
    descriptionSelector: '.summary',
    tagsSelector: '.tags a.tag',
    tagDelimiter: ',',
    authorSelector: '.byline',
    dateSelector: '.meta-date',
    wordCountSelector: '.meta-words',
    statusSelector: '.meta-status',
  },
  headers: createDefaultHeaderRule(),
  updatedAt: '2026-12-28T19:00:00.000Z',
};

export const DEFAULT_RELAY_PROFILE: CrawlProfile = {
  id: 'prof_relay_protected_template',
  name: 'RelayBrowser Protected Index',
  description:
    'Template profile for crawling authenticated or anti-bot protected index pages via RelayBrowser API with automatic human-in-the-loop flagging.',
  engine: 'relay',
  scope: {
    seedUrls: ['https://example.org/indexes/latest'],
    allowedHosts: ['example.org'],
    includePatterns: ['/indexes/*', '/authors/*', '/stories/*'],
    excludePatterns: ['*/login*', '*/forum/*', '*/comments/*'],
    followLinksSelector: 'nav.pagination a, .author-list a, .story-list a',
    maxDepth: 2,
    maxPages: 50,
    delayMs: 350,
    waitForSelector: '.story-entry',
    expectedText: '',
    timeoutMs: 5000,
    autoFlagOnMissing: true,
  },
  selectors: {
    enabled: true,
    itemSelector: '.story-entry',
    urlSelector: 'a.title-link',
    urlAttribute: 'href',
    titleSelector: 'a.title-link',
    descriptionSelector: '.summary',
    tagsSelector: '.tags a',
    tagDelimiter: ',',
    authorSelector: '.author',
    dateSelector: 'time',
    wordCountSelector: '.word-count',
    statusSelector: '.status',
  },
  headers: createDefaultHeaderRule(),
  updatedAt: '2026-12-28T19:00:00.000Z',
};

export const SEED_ENTRIES: EntryInput[] = [
  {
    url: '/sample-archive/stories/lanterns-over-saltmarsh.txt',
    title: 'Lanterns Over Saltmarsh',
    description:
      'A retired cartographer returns to a shrinking coastal parish to map the flooded tidal tunnels before the autumn equinox.',
    author: 'Mira Chen',
    tags: ['mystery', 'maritime', 'slow-burn', 'standalone'],
    sourceUrl: '/sample-archive/stories/lanterns-over-saltmarsh.txt',
    sourceType: 'header-txt',
    publishedAt: '2025-10-14',
    wordCount: 14200,
    status: 'Complete',
    extra: { Collection: 'Northern Coast Cycle' },
  },
  {
    url: '/sample-archive/stories/salt-line-almanac.txt',
    title: 'Salt Line Almanac',
    description:
      'Marginal notes recovered from a weathered shipping ledger reveal a quiet pact between three lighthouse keepers across the northern strait.',
    author: 'Owen Takahashi',
    tags: ['epistolary', 'maritime', 'historical'],
    sourceUrl: '/sample-archive/stories/salt-line-almanac.txt',
    sourceType: 'header-txt',
    publishedAt: '2026-02-08',
    wordCount: 11600,
    status: 'Ongoing',
  },
  {
    url: '/sample-archive/stories/glass-conservatory.html',
    title: 'The Glass Conservatory',
    description:
      'Four botanists catalogue an abandoned Victorian greenhouse whose panes slowly condense weather from other centuries.',
    author: 'Owen Takahashi',
    tags: ['speculative', 'architecture', 'botanical'],
    sourceUrl: '/sample-archive/stories/glass-conservatory.html',
    sourceType: 'header-html',
    publishedAt: '2025-11-02',
    wordCount: 9850,
    status: 'Complete',
  },
  {
    url: '/sample-archive/stories/red-tram-nocturne.html',
    title: 'Red Tram Nocturne',
    description:
      'On the final midnight run of Line 7, a night-shift dispatcher hears an unlisted platform calling for passengers who left decades ago.',
    author: 'Mira Chen',
    tags: ['urban', 'mystery', 'transit'],
    sourceUrl: '/sample-archive/index.html',
    sourceType: 'selector',
    publishedAt: '2026-01-19',
    wordCount: 7400,
    status: 'Complete',
  },
  {
    url: '/sample-archive/stories/harbor-bell-inventory.txt',
    title: 'Harbor Bell Inventory',
    description:
      'A municipal acoustic archivist discovers that the fog bells along the western pier were tuned to transmit coded weather warnings.',
    author: 'Mira Chen',
    tags: ['mystery', 'maritime', 'sound-design'],
    sourceUrl: '/sample-archive/authors/mira-chen.html',
    sourceType: 'header-txt',
    publishedAt: '2025-08-22',
    wordCount: 6150,
    status: 'Complete',
  },
  {
    url: '/sample-archive/stories/paper-weather-station.txt',
    title: 'Paper Weather Station',
    description:
      'A mountain meteorologist refuses to decommission a century-old barometer chart recorder when its ink begins tracing tomorrow\'s barometric drop.',
    author: 'Owen Takahashi',
    tags: ['speculative', 'atmospheric', 'standalone'],
    sourceUrl: '/sample-archive/authors/owen-takahashi.html',
    sourceType: 'header-txt',
    publishedAt: '2026-03-01',
    wordCount: 8900,
    status: 'Complete',
  },
];

export const DEFAULT_PROFILES: CrawlProfile[] = [
  DEFAULT_SAMPLE_PROFILE,
  DEFAULT_RELAY_PROFILE,
];

export function createSeedDatabase(): FolioDatabase {
  return buildDatabase(SEED_ENTRIES, {
    id: 'db_northern_coast_demo',
    name: 'Northern Coast Fiction Index',
    description:
      'Seed portable database built from index pages, author catalogues, and .txt / .html file headers.',
    createdAt: '2026-12-28T19:00:00.000Z',
    profiles: DEFAULT_PROFILES,
  });
}

export const SAMPLE_PASTE_TEXT = `Title: Tidemark Ledger
Author: Hannah Lind
Tags: maritime, archive, quiet-horror, standalone
Description: Every November the ferry pier clerk finds an extra passenger manifest
  signed in salt-bleached iron gall ink.
Published: 2026-04-12
Words: 5400
Status: Complete

The harbor office smelled of pine tar, wet wool, and radiator dust.`;

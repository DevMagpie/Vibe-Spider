import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDatabase,
  deleteEntryByUrl,
  exportDatabaseNdjson,
  generateStandaloneReaderHtml,
  mergeDatabases,
  parseDatabaseJson,
  parseNdjsonToEntries,
  searchDatabase,
  serializeDatabase,
  tokenize,
  upsertEntries,
  verifyDatabaseIntegrity,
} from './portableEngine';
import type { EntryInput } from '../types';

const SAMPLE_ENTRIES: EntryInput[] = [
  {
    url: 'https://archive.example.org/stories/lanterns-over-saltmarsh.txt',
    title: 'Lanterns Over Saltmarsh',
    description: 'A retired cartographer maps flooded tidal tunnels before the autumn equinox.',
    author: 'Mira Chen',
    tags: ['mystery', 'maritime', 'slow-burn'],
    sourceUrl: 'https://archive.example.org/index.html',
    sourceType: 'header-txt',
    publishedAt: '2025-10-14',
    wordCount: 14200,
    status: 'Complete',
  },
  {
    url: 'https://archive.example.org/stories/glass-conservatory.html',
    title: 'The Glass Conservatory',
    description: 'Four botanists catalogue an abandoned Victorian greenhouse with shifting weather.',
    author: 'Owen Takahashi',
    tags: ['speculative', 'botanical', 'architecture'],
    sourceUrl: 'https://archive.example.org/index.html',
    sourceType: 'header-html',
    publishedAt: '2025-11-02',
    wordCount: 9850,
    status: 'Complete',
  },
  {
    url: 'https://archive.example.org/stories/red-tram-nocturne.html',
    title: 'Red Tram Nocturne',
    description: 'On the final midnight run, a dispatcher hears an unlisted tram platform.',
    author: 'Mira Chen',
    tags: ['urban', 'mystery', 'transit'],
    sourceUrl: 'https://archive.example.org/authors/mira-chen.html',
    sourceType: 'selector',
    publishedAt: '2026-01-19',
    wordCount: 7400,
    status: 'Complete',
  },
];

test('tokenize preserves hyphenated and split parts', () => {
  const toks = tokenize('Slow-Burn Maritime mystery');
  assert.ok(toks.includes('slow-burn'));
  assert.ok(toks.includes('slow'));
  assert.ok(toks.includes('burn'));
  assert.ok(toks.includes('maritime'));
  assert.ok(toks.includes('mystery'));
});

test('buildDatabase deduplicates URLs, builds dictionaries and verifies checksum', () => {
  const db = buildDatabase([
    ...SAMPLE_ENTRIES,
    {
      url: 'https://archive.example.org/stories/lanterns-over-saltmarsh.txt#chapter-1',
      title: 'Lanterns Over Saltmarsh',
      description: 'Short duplicate',
      author: 'Mira Chen',
      tags: ['standalone'],
      sourceUrl: 'https://archive.example.org/authors/mira-chen.html',
      sourceType: 'selector',
    },
  ]);

  assert.equal(db.meta.entryCount, 3);
  assert.equal(db.format, 'foliodb');
  assert.equal(verifyDatabaseIntegrity(db).valid, true);

  const lanterns = db.entries.find((e) => e.url.includes('lanterns'));
  assert.ok(lanterns);
  assert.ok(lanterns.desc.includes('cartographer'), 'keeps richer description');
  const tagNames = lanterns.tagIdx.map((i) => db.dictionaries.tags[i]);
  assert.ok(tagNames.includes('standalone'), 'merges tags on dedupe');
  assert.ok(tagNames.includes('mystery'));
});

test('searchDatabase handles term ranking, phrases, negation, field qualifiers, and tags', () => {
  const db = buildDatabase(SAMPLE_ENTRIES);

  const byTerm = searchDatabase(db, {
    query: 'saltmarsh',
    includeTags: [],
    excludeTags: [],
    authors: [],
    domains: [],
    sourceTypes: [],
    sort: 'relevance',
  });
  assert.equal(byTerm.length, 1);
  assert.equal(byTerm[0].entry.title, 'Lanterns Over Saltmarsh');

  const byPhraseAndExclude = searchDatabase(db, {
    query: '"mira chen" -tram',
    includeTags: [],
    excludeTags: [],
    authors: [],
    domains: [],
    sourceTypes: [],
    sort: 'relevance',
  });
  assert.equal(byPhraseAndExclude.length, 1);
  assert.equal(byPhraseAndExclude[0].entry.title, 'Lanterns Over Saltmarsh');

  const byQualifier = searchDatabase(db, {
    query: 'tag:mystery author:chen',
    includeTags: [],
    excludeTags: [],
    authors: [],
    domains: [],
    sourceTypes: [],
    sort: 'words',
  });
  assert.equal(byQualifier.length, 2);
  assert.equal(byQualifier[0].entry.title, 'Lanterns Over Saltmarsh');

  const byExcludeTag = searchDatabase(db, {
    query: '',
    includeTags: ['mystery'],
    excludeTags: ['urban'],
    authors: [],
    domains: [],
    sourceTypes: [],
    sort: 'title',
  });
  assert.equal(byExcludeTag.length, 1);
  assert.equal(byExcludeTag[0].entry.title, 'Lanterns Over Saltmarsh');
});

test('serialize, deserialize, merge, upsert, delete, and NDJSON round-trips cleanly', () => {
  const db1 = buildDatabase(SAMPLE_ENTRIES.slice(0, 2), { name: 'Part 1' });
  const db2 = buildDatabase(SAMPLE_ENTRIES.slice(2), { name: 'Part 2' });

  const json = serializeDatabase(db1);
  const parsed = parseDatabaseJson(json);
  assert.equal(verifyDatabaseIntegrity(parsed).valid, true);
  assert.equal(parsed.meta.entryCount, 2);

  const merged = mergeDatabases(parsed, db2);
  assert.equal(merged.meta.entryCount, 3);
  assert.equal(verifyDatabaseIntegrity(merged).valid, true);

  const ndjson = exportDatabaseNdjson(merged);
  const back = parseNdjsonToEntries(ndjson);
  assert.equal(back.length, 3);

  const removed = deleteEntryByUrl(merged, SAMPLE_ENTRIES[0].url);
  assert.equal(removed.meta.entryCount, 2);

  const upserted = upsertEntries(removed, [SAMPLE_ENTRIES[0]]);
  assert.equal(upserted.meta.entryCount, 3);
});

test('generateStandaloneReaderHtml escapes closing script tags safely', () => {
  const db = buildDatabase([
    {
      url: 'https://example.org/xss',
      title: 'Title </script><script>alert(1)</script>',
      description: 'Safe description',
      tags: ['test'],
      sourceUrl: 'https://example.org',
      sourceType: 'manual',
    },
  ]);
  const html = generateStandaloneReaderHtml(db);
  assert.ok(!html.includes('</script><script>alert(1)</script>'));
  assert.ok(html.includes('\\u003c/script\\u003e'));
});

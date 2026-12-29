import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultHeaderRule,
  parseHtmlFileHeader,
  parseTextFileHeader,
} from './headerParser';

test('parseTextFileHeader parses multi-line key-value preamble with aliases and extra fields', () => {
  const txt = `Title: Lanterns Over Saltmarsh
Author: Mira Chen
Tags: mystery, maritime, slow-burn
Summary: A retired cartographer returns to a shrinking coastal parish
  to map the flooded tidal tunnels before equinox.
Published: 2025-10-14
Words: 14,200
Collection: Northern Coast Cycle

The ferry arrived twenty minutes before dawn.`;

  const res = parseTextFileHeader(txt, '/stories/lanterns.txt', createDefaultHeaderRule());
  assert.equal(res.formatDetected, 'kv-preamble');
  assert.ok(res.entry);
  assert.equal(res.entry.title, 'Lanterns Over Saltmarsh');
  assert.equal(res.entry.author, 'Mira Chen');
  assert.deepEqual(res.entry.tags, ['mystery', 'maritime', 'slow-burn']);
  assert.equal(
    res.entry.description,
    'A retired cartographer returns to a shrinking coastal parish to map the flooded tidal tunnels before equinox.'
  );
  assert.equal(res.entry.wordCount, 14200);
  assert.equal(res.entry.publishedAt, '2025-10-14');
  assert.equal(res.entry.extra?.Collection, 'Northern Coast Cycle');
});

test('parseTextFileHeader parses YAML frontmatter with bullet list tags', () => {
  const md = `---
title: Salt Line Almanac
author: Owen Takahashi
tags:
  - epistolary
  - maritime
  - historical
description: Marginal notes from a weathered shipping ledger.
words: 11600
status: Ongoing
---

Entry 1 — October 3rd.`;

  const res = parseTextFileHeader(md, '/stories/salt.txt', createDefaultHeaderRule());
  assert.equal(res.formatDetected, 'yaml-frontmatter');
  assert.ok(res.entry);
  assert.equal(res.entry.title, 'Salt Line Almanac');
  assert.equal(res.entry.author, 'Owen Takahashi');
  assert.deepEqual(res.entry.tags, ['epistolary', 'maritime', 'historical']);
  assert.equal(res.entry.wordCount, 11600);
  assert.equal(res.entry.status, 'Ongoing');
});

test('parseHtmlFileHeader parses leading comment headers, meta tags, and JSON-LD', () => {
  const html = `<!--
Title: The Glass Conservatory
Author: Owen Takahashi
Tags: speculative, architecture
Description: Four botanists catalogue an abandoned Victorian greenhouse.
-->
<!doctype html>
<html>
  <head>
    <title>Fallback Title</title>
    <meta property="article:tag" content="botanical" />
    <meta property="article:published_time" content="2025-11-02" />
    <script type="application/ld+json">
      {"wordCount": 9850}
    </script>
  </head>
  <body><h1>Body</h1></body>
</html>`;

  const res = parseHtmlFileHeader(html, '/stories/glass.html', createDefaultHeaderRule());
  assert.equal(res.formatDetected, 'html-comment');
  assert.ok(res.entry);
  assert.equal(res.entry.title, 'The Glass Conservatory');
  assert.equal(res.entry.author, 'Owen Takahashi');
  assert.ok(res.entry.tags.includes('speculative'));
  assert.ok(res.entry.tags.includes('botanical'));
  assert.equal(res.entry.publishedAt, '2025-11-02');
  assert.equal(res.entry.wordCount, 9850);
});

test('parseTextFileHeader returns null entry when file has no header', () => {
  const prose = `Just ordinary story prose with no metadata headers at all.\n\nSecond paragraph.`;
  const res = parseTextFileHeader(prose, '/stories/plain.txt', createDefaultHeaderRule());
  assert.equal(res.entry, null);
  assert.equal(res.formatDetected, 'none');
});

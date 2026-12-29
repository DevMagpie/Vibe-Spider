# FolioDB v1.0.0 — Portable Search Database Format Specification

**FolioDB** is a self-contained, zero-dependency, UTF-8 JSON database format designed for archiving scoped web indexes and file-header metadata so they can be distributed, shared, merged, and searched inside **client-side-only readers** (including offline `file://` HTML bundles).

## File Extensions & Packaging

| Extension | Encoding | Use Case |
| :--- | :--- | :--- |
| `.foliodb.json` | UTF-8 JSON | Canonical human-inspectable portable database with precomputed inverted index. |
| `.foliodb.json.gz` | Gzipped UTF-8 JSON | Compact distribution bundle created via native `CompressionStream('gzip')` (~60–80% smaller). |
| `.ndjson` | Line-delimited JSON | Streaming record-per-line export for CLI pipelines, `jq`, or external databases. |
| `*-reader.html` | Self-contained HTML | Single-file offline web reader with the database safely embedded inside `<script type="application/json">`. |

---

## 1. Top-Level JSON Schema

```ts
interface FolioDatabase {
  format: 'foliodb';           // Constant magic identifier
  version: '1.0.0';            // SemVer (major bump for breaking changes)
  meta: FolioDbMeta;
  profiles: CrawlProfile[];    // Optional crawl/selector/header rule snapshots
  dictionaries: {
    tags: string[];            // Sorted deduplicated lowercase tag vocabulary
    authors: string[];         // Sorted deduplicated author names
    domains: string[];         // Sorted deduplicated host/origin labels
  };
  tagCounts: number[];         // Aligned 1:1 with dictionaries.tags
  authorCounts: number[];      // Aligned 1:1 with dictionaries.authors
  domainCounts: number[];      // Aligned 1:1 with dictionaries.domains
  entries: CompactEntry[];     // Sorted ascending by canonical URL
  index: Record<string, number[]>; // Inverted index posting lists
}
```

### `meta` Header

```ts
interface FolioDbMeta {
  id: string;                  // Stable archive identifier (e.g. "db_a1b2c3d4")
  name: string;                // Display title
  description: string;         // Human-readable archive summary
  createdAt: string;           // ISO-8601 UTC timestamp
  updatedAt: string;           // ISO-8601 UTC timestamp
  entryCount: number;          // Length of entries[]
  uniqueTagsCount: number;     // Length of dictionaries.tags[]
  uniqueAuthorsCount: number;  // Length of dictionaries.authors[]
  uniqueDomainsCount: number;  // Length of dictionaries.domains[]
  tokenCount: number;          // Object.keys(index).length
  checksum: string;            // 8-hex-char FNV-1a 32-bit digest
}
```

---

## 2. Entry Record (`CompactEntry`)

Repeated categorical strings (`tags`, `author`, `domain`) are stored as zero-based integer pointers into `dictionaries` to keep payloads compact:

```ts
interface CompactEntry {
  id: number;                        // Monotonic 1-based integer ID
  url: string;                       // Canonical target URL (hash stripped)
  title: string;                     // Display title
  desc: string;                      // Description / summary text
  authorIdx: number;                 // Index into dictionaries.authors (-1 if none)
  domainIdx: number;                 // Index into dictionaries.domains (-1 if none)
  tagIdx: number[];                  // Sorted indices into dictionaries.tags
  sourceUrl: string;                 // Index page or file where discovered
  sourceType: 'selector' | 'header-txt' | 'header-html' | 'manual';
  publishedAt?: string;              // Optional ISO date or raw string
  wordCount?: number;                // Optional integer word count
  status?: string;                   // Optional status (e.g. "Complete", "Ongoing")
  updatedAt: string;                 // ISO-8601 timestamp when indexed
  extra?: Record<string, string>;    // Preserved custom file-header key/value pairs
}
```

---

## 3. Inverted Index & Field Bitmask Encoding

Each key in `index` is a normalized search token:
1. Lowercased and Unicode NFKD normalized (combining diacritics stripped).
2. Matched via `/[a-z0-9]+(?:-[a-z0-9]+)*/g`.
3. Hyphenated tokens emit both the full token (`slow-burn`) and component parts (`slow`, `burn`).
4. Tokens shorter than 2 characters (except pure digits) and common English stop words are omitted for prose fields; tag and author fields retain stop words.

Each value in `index` is a **flat interleaved integer array**:

```json
{
  "saltmarsh": [0, 9, 4, 8],
  "mystery": [0, 2, 2, 2, 3, 2]
}
```

Pairs are `[docIdx, fieldMask]`, sorted ascending by `docIdx` (zero-based index into `entries[]`). Multiple field matches within the same document are combined with bitwise OR (`|`).

| Bit Value | Binary | Field | Default Relevance Weight |
| :---: | :---: | :--- | :---: |
| `1` | `0b00001` | `title` | `4.5×` |
| `2` | `0b00010` | `tags` | `3.2×` |
| `4` | `0b00100` | `author` | `2.2×` |
| `8` | `0b01000` | `description` | `1.1×` |
| `16` | `0b10000` | `url` | `0.8×` |

For example, `fieldMask = 9` (`1 | 8`) indicates the token appears in both `title` and `description`.

---

## 4. Integrity Checksum

To guarantee deterministic verification across Node.js, browsers, and offline `file://` contexts without requiring WebCrypto:

1. Sort `entries` ascending by `entry.url.localeCompare(other.url)`.
2. Serialize `JSON.stringify({ dictionaries, entries: sortedEntries })`.
3. Compute the unsigned 32-bit **FNV-1a** hash (offset basis `0x811c9dc5`, prime `0x01000193`) over UTF-16 code units (`payload.charCodeAt(i)`).
4. Format as an 8-character zero-padded lowercase hexadecimal string.

```js
export function computeChecksum(payload) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
```

---

## 5. Optional Index Stripping

Publishers distributing very large read-only archives may omit `index` (or leave it as `{}`) and `profiles` (`[]`). Compliant readers detect an empty `index` object on load and reconstruct the inverted index in memory in milliseconds from `entries` and `dictionaries`.

---

## 6. Reference Query Grammar

| Operator | Example | Meaning |
| :--- | :--- | :--- |
| Bare term | `saltmarsh` | AND match on normalized token (supports prefix match for length >= 3). |
| Quoted phrase | `"mira chen"` | Exact case-insensitive substring across title, description, author, and tags. |
| Negated term | `-tram` | Excludes documents matching the given inverted-index token. |
| `title:` | `title:lanterns` | Case-insensitive substring match against `entry.title`. |
| `tag:` | `tag:mystery` | Matches entries containing any tag with substring `mystery`. |
| `author:` | `author:chen` | Matches entries whose author contains `chen`. |
| `url:` | `url:.txt` | Matches entries whose target URL contains `.txt`. |
| `domain:` | `domain:local-archive` | Matches entries from the given origin/domain value. |

---

## 7. Security Requirements for Standalone Readers

- **Safe JSON embedding inside HTML**: When embedding a database inside `<script type="application/json">`, escape `<` as `\u003c`, `>` as `\u003e`, and `&` as `\u0026` to prevent premature script tag closure.
- **Safe URL rendering**: Only render `href` attributes matching `http:`, `https:`, or relative `/` paths; reject `javascript:` and `data:` schemes.
- **No raw HTML injection**: Render titles, descriptions, tags, and preserved `extra` header fields via DOM `textContent` or framework auto-escaping rather than `innerHTML`.
- **Credential exclusion**: Crawler credentials (such as RelayBrowser API keys) are never stored inside `FolioDatabase` or `profiles`.

---

## 8. Minimal Client-Side Reader (Zero Dependencies)

```js
const FIELD_WEIGHTS = { 1: 4.5, 2: 3.2, 4: 2.2, 8: 1.1, 16: 0.8 };

export async function loadFolioDb(url) {
  const res = await fetch(url);
  if (url.endsWith('.gz')) {
    const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  }
  return res.json();
}

export function queryFolioDb(db, query, requiredTags = []) {
  const terms = (query || '').toLowerCase().match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) || [];
  const scores = new Map();

  if (terms.length === 0) {
    db.entries.forEach((_, idx) => scores.set(idx, 1));
  } else {
    for (const term of terms) {
      const postings = db.index[term] || [];
      if (postings.length === 0) return [];
      const termHits = new Map();
      for (let i = 0; i < postings.length; i += 2) {
        const docIdx = postings[i];
        const mask = postings[i + 1];
        let weight = 0;
        for (const [bit, w] of Object.entries(FIELD_WEIGHTS)) {
          if (mask & Number(bit)) weight += w;
        }
        termHits.set(docIdx, weight);
      }
      if (scores.size === 0) {
        termHits.forEach((w, id) => scores.set(id, w));
      } else {
        for (const [id, prev] of Array.from(scores.entries())) {
          if (!termHits.has(id)) scores.delete(id);
          else scores.set(id, prev + termHits.get(id));
        }
      }
    }
  }

  return Array.from(scores.entries())
    .map(([docIdx, score]) => {
      const e = db.entries[docIdx];
      return {
        score,
        url: e.url,
        title: e.title,
        description: e.desc,
        author: e.authorIdx >= 0 ? db.dictionaries.authors[e.authorIdx] : '',
        tags: e.tagIdx.map((i) => db.dictionaries.tags[i]),
      };
    })
    .filter((item) => requiredTags.every((t) => item.tags.includes(t)))
    .sort((a, b) => b.score - a.score);
}
```

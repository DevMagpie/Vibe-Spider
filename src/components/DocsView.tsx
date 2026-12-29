import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { FolioDatabase } from '../types';
import { downloadText } from '../utils/formatters';

interface DocsViewProps {
  database: FolioDatabase;
}

const READER_SNIPPET = `// Minimal zero-dependency FolioDB v1.0.0 client-side reader (~35 lines)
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
        let w = 0;
        for (const [bit, weight] of Object.entries(FIELD_WEIGHTS)) {
          if (mask & Number(bit)) w += weight;
        }
        termHits.set(docIdx, w);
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
}`;

const SCHEMA_ROWS = [
  { key: 'format', type: '"foliodb"', desc: 'Constant format identifier used to reject unrelated JSON files.' },
  { key: 'version', type: '"1.0.0"', desc: 'Semantic version string. Breaking layout changes bump the major version.' },
  { key: 'meta', type: 'FolioDbMeta', desc: 'Archive ID, title, description, timestamps, counts, and 8-hex FNV-1a checksum.' },
  { key: 'profiles', type: 'CrawlProfile[]', desc: 'Optional snapshot of URL scope, selector, and header rules for reproducible re-indexing.' },
  { key: 'dictionaries.tags', type: 'string[]', desc: 'Sorted deduplicated tag vocabulary referenced by integer indices in entries[].tagIdx.' },
  { key: 'dictionaries.authors', type: 'string[]', desc: 'Sorted deduplicated author list referenced by entries[].authorIdx (-1 if omitted).' },
  { key: 'dictionaries.domains', type: 'string[]', desc: 'Sorted deduplicated origin/host list referenced by entries[].domainIdx (-1 if omitted).' },
  { key: 'tagCounts / authorCounts', type: 'number[]', desc: 'Document frequencies aligned 1:1 with the corresponding dictionary array.' },
  { key: 'entries', type: 'CompactEntry[]', desc: 'Sorted array of canonical URL-deduplicated items using dictionary integer pointers.' },
  { key: 'index', type: 'Record<string, number[]>', desc: 'Inverted index mapping normalized lowercase term → flat [docIndex, fieldMask, ...] pairs.' },
];

const BITMASK_ROWS = [
  { bit: '1', binary: '0b00001', field: 'title', weight: '4.5×' },
  { bit: '2', binary: '0b00010', field: 'tags', weight: '3.2×' },
  { bit: '4', binary: '0b00100', field: 'author', weight: '2.2×' },
  { bit: '8', binary: '0b01000', field: 'description', weight: '1.1×' },
  { bit: '16', binary: '0b10000', field: 'url', weight: '0.8×' },
];

const QUERY_ROWS = [
  { syntax: 'saltmarsh', effect: 'Matches documents containing token "saltmarsh" (or prefix match >= 3 chars).' },
  { syntax: '"mira chen"', effect: 'Requires the exact case-insensitive substring phrase.' },
  { syntax: 'tag:mystery', effect: 'Restricts results to entries containing a tag matching "mystery".' },
  { syntax: 'author:takahashi', effect: 'Restricts results to entries whose author matches "takahashi".' },
  { syntax: 'title:lanterns', effect: 'Matches substring strictly within the entry title.' },
  { syntax: 'domain:local-archive', effect: 'Matches entries from the given origin/domain dictionary value.' },
  { syntax: '-tram', effect: 'Excludes any document indexed under token "tram".' },
];

export function DocsView({ database }: DocsViewProps) {
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(READER_SNIPPET);
      setCopiedSnippet(true);
      setTimeout(() => setCopiedSnippet(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadSpec = async () => {
    try {
      const res = await fetch('/FORMAT_SPEC.md');
      if (res.ok) {
        const md = await res.text();
        downloadText(md, 'FORMAT_SPEC.md', 'text/markdown;charset=utf-8');
        return;
      }
    } catch {
      // Fallback below
    }
    downloadText(READER_SNIPPET, 'foliodb-reader.js', 'text/javascript;charset=utf-8');
  };

  return (
    <div className="mx-auto max-w-[980px] px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-8 flex flex-col gap-4 border-b border-[#e2e5ea] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-[#14181f]">
            FolioDB v1.0.0 Specification
          </h1>
          <p className="mt-1.5 text-[14px] text-[#47505e] max-w-[66ch]">
            Open, self-contained database format engineered for zero-dependency client-side readers, static hosting, and portable archival distribution.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadSpec}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3.5 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6] self-start"
        >
          <Download className="h-3.5 w-3.5" />
          Download Spec (.md)
        </button>
      </div>

      <div className="space-y-10">
        {/* Overview */}
        <section>
          <h2 className="text-[19px] font-bold text-[#14181f]">1. Design Principles</h2>
          <p className="mt-2 text-[14px] leading-[1.7] text-[#47505e]">
            FolioDB avoids heavy WASM runtimes or server databases by storing dictionaries, entries, and a precomputed inverted index in a single UTF-8 JSON document (<code className="font-mono">.foliodb.json</code>). Distribution builds compress natively with gzip (<code className="font-mono">.foliodb.json.gz</code>) via the browser <code className="font-mono">CompressionStream</code> API, or embed directly inside a standalone offline <code className="font-mono">.html</code> reader.
          </p>
        </section>

        {/* Top-level schema */}
        <section>
          <h2 className="mb-3 text-[19px] font-bold text-[#14181f]">2. Top-Level Structure</h2>
          <div className="overflow-x-auto rounded-md border border-[#e2e5ea] bg-white">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#e2e5ea] bg-[#f6f7f9] text-[12px] font-medium text-[#667080]">
                <tr>
                  <th className="px-4 py-2.5">Field</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e5ea]">
                {SCHEMA_ROWS.map((row) => (
                  <tr key={row.key}>
                    <td className="px-4 py-2.5 font-mono text-[12px] font-medium text-[#1e40af] whitespace-nowrap">
                      {row.key}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-[#47505e] whitespace-nowrap">
                      {row.type}
                    </td>
                    <td className="px-4 py-2.5 text-[#47505e]">{row.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Inverted Index Bitmask */}
        <section>
          <h2 className="text-[19px] font-bold text-[#14181f]">3. Inverted Index &amp; Field Bitmasks</h2>
          <p className="mt-2 mb-3 text-[14px] leading-[1.7] text-[#47505e]">
            Each key in <code className="font-mono">index</code> is a normalized lowercase token (NFKD ASCII-folded, stop-words removed). Its value is a flat interleaved array <code className="font-mono">[docIdx, fieldMask, docIdx, fieldMask, ...]</code> sorted ascending by zero-based <code className="font-mono">entries</code> index. Multiple field matches are combined using bitwise OR.
          </p>
          <div className="overflow-x-auto rounded-md border border-[#e2e5ea] bg-white">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#e2e5ea] bg-[#f6f7f9] text-[12px] font-medium text-[#667080]">
                <tr>
                  <th className="px-4 py-2.5">Bit</th>
                  <th className="px-4 py-2.5">Mask</th>
                  <th className="px-4 py-2.5">Indexed Field</th>
                  <th className="px-4 py-2.5 text-right">Default Weight</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e5ea]">
                {BITMASK_ROWS.map((row) => (
                  <tr key={row.bit}>
                    <td className="px-4 py-2 font-mono text-[12px] tabular-nums">{row.bit}</td>
                    <td className="px-4 py-2 font-mono text-[12px] text-[#47505e]">{row.binary}</td>
                    <td className="px-4 py-2 font-mono text-[12px] text-[#1e40af]">{row.field}</td>
                    <td className="px-4 py-2 text-right font-mono text-[12px] tabular-nums">
                      {row.weight}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Checksum */}
        <section>
          <h2 className="text-[19px] font-bold text-[#14181f]">4. Integrity Checksum &amp; Optional Stripping</h2>
          <p className="mt-2 text-[14px] leading-[1.7] text-[#47505e]">
            <code className="font-mono">meta.checksum</code> is a synchronous 32-bit FNV-1a digest formatted as 8 lowercase hex characters over <code className="font-mono">JSON.stringify(&#123; dictionaries, entries: sortedByUrl &#125;)</code>. To shrink distribution payloads further, publishers may omit <code className="font-mono">index</code> and <code className="font-mono">profiles</code>; compliant readers detect an empty index and rebuild posting lists on load.
          </p>
          <p className="mt-2 text-[13px] font-mono text-[#667080]">
            Active database checksum: <strong className="text-[#14181f]">{database.meta.checksum}</strong> · {database.meta.entryCount} entries · {database.meta.tokenCount} indexed terms
          </p>
        </section>

        {/* Query grammar */}
        <section>
          <h2 className="mb-3 text-[19px] font-bold text-[#14181f]">5. Query Grammar</h2>
          <div className="overflow-x-auto rounded-md border border-[#e2e5ea] bg-white">
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-[#e2e5ea] bg-[#f6f7f9] text-[12px] font-medium text-[#667080]">
                <tr>
                  <th className="px-4 py-2.5">Syntax</th>
                  <th className="px-4 py-2.5">Behavior</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e5ea]">
                {QUERY_ROWS.map((row) => (
                  <tr key={row.syntax}>
                    <td className="px-4 py-2.5 font-mono text-[12px] text-[#1e40af] whitespace-nowrap">
                      {row.syntax}
                    </td>
                    <td className="px-4 py-2.5 text-[#47505e]">{row.effect}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Reference reader snippet */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[19px] font-bold text-[#14181f]">6. Minimal Client-Side Reader</h2>
            <button
              type="button"
              onClick={handleCopySnippet}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[12px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              {copiedSnippet ? <Check className="h-3.5 w-3.5 text-[#15803d]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedSnippet ? 'Copied' : 'Copy JS'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-md border border-[#e2e5ea] bg-white p-4 font-mono text-[12px] leading-[1.6] text-[#14181f]">
            {READER_SNIPPET}
          </pre>
        </section>
      </div>
    </div>
  );
}

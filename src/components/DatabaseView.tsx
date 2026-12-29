import { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileJson,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import type { FolioDatabase } from '../types';
import {
  compressGzip,
  decompressGzip,
  exportDatabaseNdjson,
  extractEntries,
  generateStandaloneReaderHtml,
  hydrateEntry,
  mergeDatabases,
  parseDatabaseJson,
  parseNdjsonToEntries,
  serializeDatabase,
  verifyDatabaseIntegrity,
  buildDatabase,
} from '../db/portableEngine';
import {
  downloadBlob,
  downloadText,
  formatBytes,
  formatSourceType,
  slugifyFilename,
} from '../utils/formatters';

interface DatabaseViewProps {
  database: FolioDatabase;
  onReplaceDatabase: (db: FolioDatabase) => void;
  onUpdateMeta: (name: string, description: string) => void;
  onDeleteEntry: (url: string) => void;
  onResetSample: () => void;
}

export function DatabaseView({
  database,
  onReplaceDatabase,
  onUpdateMeta,
  onDeleteEntry,
  onResetSample,
}: DatabaseViewProps) {
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [filterText, setFilterText] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [editName, setEditName] = useState(database.meta.name);
  const [editDesc, setEditDesc] = useState(database.meta.description);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const jsonBytes = useMemo(() => serializeDatabase(database, false).length, [database]);
  const integrity = useMemo(() => verifyDatabaseIntegrity(database), [database]);

  const hydratedEntries = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return database.entries
      .map((c) => hydrateEntry(database, c))
      .filter((e) =>
        !q
          ? true
          : e.title.toLowerCase().includes(q) ||
            e.url.toLowerCase().includes(q) ||
            e.author.toLowerCase().includes(q) ||
            e.tags.some((t) => t.includes(q))
      );
  }, [database, filterText]);

  const baseFilename = slugifyFilename(database.meta.name);

  const handleExportJson = () => {
    const raw = serializeDatabase(database, true);
    downloadText(raw, `${baseFilename}.foliodb.json`, 'application/json;charset=utf-8');
    setFeedback({ type: 'ok', text: `Exported ${baseFilename}.foliodb.json (${formatBytes(raw.length)}).` });
  };

  const handleExportGzip = async () => {
    try {
      const compact = serializeDatabase(database, false);
      const gzBlob = await compressGzip(compact);
      downloadBlob(gzBlob, `${baseFilename}.foliodb.json.gz`);
      setFeedback({
        type: 'ok',
        text: `Exported compressed ${baseFilename}.foliodb.json.gz (${formatBytes(gzBlob.size)}, down from ${formatBytes(compact.length)}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gzip export failed.',
      });
    }
  };

  const handleExportNdjson = () => {
    const ndjson = exportDatabaseNdjson(database);
    downloadText(ndjson, `${baseFilename}.ndjson`, 'application/x-ndjson;charset=utf-8');
    setFeedback({ type: 'ok', text: `Exported ${database.meta.entryCount} entries as NDJSON.` });
  };

  const handleExportReader = () => {
    const html = generateStandaloneReaderHtml(database);
    downloadText(html, `${baseFilename}-reader.html`, 'text/html;charset=utf-8');
    setFeedback({
      type: 'ok',
      text: `Exported standalone offline reader ${baseFilename}-reader.html (${formatBytes(html.length)}).`,
    });
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setFeedback(null);
    try {
      const lower = file.name.toLowerCase();
      let rawText = '';
      if (lower.endsWith('.gz')) {
        rawText = await decompressGzip(file);
      } else {
        rawText = await file.text();
      }

      if (lower.endsWith('.ndjson')) {
        const incomingEntries = parseNdjsonToEntries(rawText);
        const nextDb =
          importMode === 'merge'
            ? buildDatabase([...extractEntries(database), ...incomingEntries], {
                id: database.meta.id,
                name: database.meta.name,
                description: database.meta.description,
                createdAt: database.meta.createdAt,
                profiles: database.profiles,
              })
            : buildDatabase(incomingEntries, { name: file.name.replace(/\.ndjson$/i, '') });
        onReplaceDatabase(nextDb);
        setEditName(nextDb.meta.name);
        setEditDesc(nextDb.meta.description);
        setFeedback({
          type: 'ok',
          text: `${importMode === 'merge' ? 'Merged' : 'Loaded'} ${incomingEntries.length} NDJSON records. Total: ${nextDb.meta.entryCount}.`,
        });
        return;
      }

      const incomingDb = parseDatabaseJson(rawText);
      const nextDb =
        importMode === 'merge' ? mergeDatabases(database, incomingDb) : incomingDb;
      onReplaceDatabase(nextDb);
      setEditName(nextDb.meta.name);
      setEditDesc(nextDb.meta.description);
      setFeedback({
        type: 'ok',
        text: `${importMode === 'merge' ? 'Merged' : 'Loaded'} ${incomingDb.meta.entryCount} entries from ${file.name}. Total: ${nextDb.meta.entryCount}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to import database file.',
      });
    }
  };

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-8 flex flex-col gap-4 border-b border-[#e2e5ea] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-[#14181f]">
            Portable Database
          </h1>
          <p className="mt-1.5 text-[14px] text-[#47505e] max-w-[66ch]">
            Export, compress, share, merge, or package your entire search index as a standalone client-side HTML reader with zero server dependencies.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            onResetSample();
            setFeedback({ type: 'ok', text: 'Reset active database to the Northern Coast sample archive.' });
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3.5 py-2 text-[13px] font-medium text-[#47505e] hover:bg-[#f1f3f6] self-start"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset to Sample
        </button>
      </div>

      {/* Integrity & metrics strip */}
      <div className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[#e2e5ea] bg-[#e2e5ea] lg:grid-cols-5">
        <div className="bg-white px-5 py-4">
          <p className="text-[12px] text-[#667080]">Format</p>
          <p className="mt-1 font-mono text-[16px] font-semibold text-[#14181f]">
            {database.format} v{database.version}
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <p className="text-[12px] text-[#667080]">Entries</p>
          <p className="mt-1 font-mono text-[20px] font-semibold text-[#14181f] tabular-nums">
            {database.meta.entryCount}
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <p className="text-[12px] text-[#667080]">Indexed Tokens</p>
          <p className="mt-1 font-mono text-[20px] font-semibold text-[#14181f] tabular-nums">
            {database.meta.tokenCount}
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <p className="text-[12px] text-[#667080]">Compact JSON Size</p>
          <p className="mt-1 font-mono text-[20px] font-semibold text-[#14181f] tabular-nums">
            {formatBytes(jsonBytes)}
          </p>
        </div>
        <div className="bg-white px-5 py-4 col-span-2 lg:col-span-1">
          <p className="text-[12px] text-[#667080]">FNV-1a Checksum</p>
          <p className="mt-1 flex items-center gap-1.5 font-mono text-[15px] font-semibold text-[#15803d]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{integrity.valid ? database.meta.checksum : 'Mismatch'}</span>
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mb-6 rounded-md border px-4 py-3 text-[13px] ${
            feedback.type === 'ok'
              ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
              : 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Export / Import / Metadata grid */}
      <div className="mb-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Export */}
        <section className="rounded-md border border-[#e2e5ea] bg-white p-5">
          <h2 className="text-[15px] font-semibold text-[#14181f]">Export &amp; Distribute</h2>
          <p className="mt-1 text-[13px] text-[#47505e]">
            Choose a portable bundle format for backup, sharing, or offline client-side reading.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleExportReader}
              className="flex items-center justify-between rounded-md bg-[#1e40af] px-4 py-2.5 text-[13px] font-medium text-white hover:bg-[#1e3a8a]"
            >
              <span className="inline-flex items-center gap-2">
                <FileCode2 className="h-4 w-4" />
                Standalone HTML Reader
              </span>
              <span className="font-mono text-[11px] opacity-85">.html</span>
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              className="flex items-center justify-between rounded-md border border-[#cbd1da] bg-white px-4 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              <span className="inline-flex items-center gap-2">
                <FileJson className="h-4 w-4 text-[#47505e]" />
                Canonical Database
              </span>
              <span className="font-mono text-[11px] text-[#667080]">.foliodb.json</span>
            </button>
            <button
              type="button"
              onClick={handleExportGzip}
              className="flex items-center justify-between rounded-md border border-[#cbd1da] bg-white px-4 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              <span className="inline-flex items-center gap-2">
                <Download className="h-4 w-4 text-[#47505e]" />
                Compressed Bundle
              </span>
              <span className="font-mono text-[11px] text-[#667080]">.json.gz</span>
            </button>
            <button
              type="button"
              onClick={handleExportNdjson}
              className="flex items-center justify-between rounded-md border border-[#cbd1da] bg-white px-4 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              <span className="inline-flex items-center gap-2">
                <Download className="h-4 w-4 text-[#47505e]" />
                Line-Delimited Records
              </span>
              <span className="font-mono text-[11px] text-[#667080]">.ndjson</span>
            </button>
          </div>
        </section>

        {/* Import */}
        <section className="rounded-md border border-[#e2e5ea] bg-white p-5">
          <h2 className="text-[15px] font-semibold text-[#14181f]">Import or Merge</h2>
          <p className="mt-1 text-[13px] text-[#47505e]">
            Load an existing <code className="font-mono">.foliodb.json</code>, <code className="font-mono">.json.gz</code>, or <code className="font-mono">.ndjson</code> archive.
          </p>
          <div className="mt-4 inline-flex rounded-md bg-[#f1f3f6] p-1">
            <button
              type="button"
              onClick={() => setImportMode('merge')}
              className={`rounded px-3 py-1 text-[12px] font-medium ${
                importMode === 'merge' ? 'bg-white text-[#14181f] shadow-sm' : 'text-[#47505e]'
              }`}
            >
              Merge &amp; Dedupe
            </button>
            <button
              type="button"
              onClick={() => setImportMode('replace')}
              className={`rounded px-3 py-1 text-[12px] font-medium ${
                importMode === 'replace' ? 'bg-white text-[#14181f] shadow-sm' : 'text-[#47505e]'
              }`}
            >
              Replace Active
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.gz,.ndjson"
            onChange={(e) => {
              handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 flex w-full flex-col items-center justify-center rounded-md border border-dashed border-[#cbd1da] bg-[#f6f7f9] px-4 py-7 text-center hover:border-[#1e40af] hover:bg-[#eff4ff]/40"
          >
            <Upload className="h-5 w-5 text-[#47505e]" />
            <span className="mt-2 text-[13px] font-medium text-[#14181f]">
              Choose archive file
            </span>
            <span className="mt-0.5 text-[12px] text-[#667080]">
              Rebuilds inverted index automatically
            </span>
          </button>
        </section>

        {/* Archive identity */}
        <section className="rounded-md border border-[#e2e5ea] bg-white p-5">
          <h2 className="text-[15px] font-semibold text-[#14181f]">Archive Metadata</h2>
          <p className="mt-1 text-[13px] text-[#47505e]">
            Embedded in the <code className="font-mono">meta</code> header of exported bundles and standalone readers.
          </p>
          <div className="mt-4 space-y-3">
            <div>
              <label htmlFor="db-name" className="block text-[12px] font-medium text-[#47505e]">
                Database Title
              </label>
              <input
                id="db-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px]"
              />
            </div>
            <div>
              <label htmlFor="db-desc" className="block text-[12px] font-medium text-[#47505e]">
                Description
              </label>
              <textarea
                id="db-desc"
                rows={2}
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                onUpdateMeta(editName.trim() || database.meta.name, editDesc.trim());
                setFeedback({ type: 'ok', text: 'Updated archive metadata.' });
              }}
              className="rounded-md border border-[#cbd1da] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              Save Metadata
            </button>
          </div>
        </section>
      </div>

      {/* Entry management table */}
      <section className="rounded-md border border-[#e2e5ea] bg-white">
        <div className="flex flex-col gap-3 border-b border-[#e2e5ea] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-[14px] font-semibold text-[#14181f]">
            Stored Records ({hydratedEntries.length})
          </h2>
          <input
            type="search"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Filter records by title, tag, author, or URL..."
            aria-label="Filter stored records"
            className="w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px] sm:w-80"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#e2e5ea] bg-[#f6f7f9] text-[12px] font-medium text-[#667080]">
              <tr>
                <th className="px-5 py-2.5">Title &amp; URL</th>
                <th className="px-3 py-2.5">Author</th>
                <th className="px-3 py-2.5">Source</th>
                <th className="px-3 py-2.5">Tags</th>
                <th className="px-3 py-2.5 text-right">Words</th>
                <th className="px-5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e5ea]">
              {hydratedEntries.map((entry) => (
                <tr key={entry.url} className="hover:bg-[#fafbfc]">
                  <td className="max-w-[360px] px-5 py-3">
                    <div className="font-medium text-[#14181f] truncate">{entry.title}</div>
                    <div className="font-mono text-[11px] text-[#667080] truncate">{entry.url}</div>
                  </td>
                  <td className="px-3 py-3 text-[#47505e] whitespace-nowrap">
                    {entry.author || '—'}
                  </td>
                  <td className="px-3 py-3 text-[12px] text-[#667080] whitespace-nowrap">
                    {formatSourceType(entry.sourceType)}
                  </td>
                  <td className="max-w-[220px] px-3 py-3 text-[12px] text-[#47505e] truncate">
                    {entry.tags.join(', ') || '—'}
                  </td>
                  <td className="px-3 py-3 text-right font-mono text-[12px] text-[#47505e] tabular-nums">
                    {entry.wordCount ? entry.wordCount.toLocaleString() : '—'}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.url)}
                      aria-label={`Delete ${entry.title}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded text-[#667080] hover:bg-[#fef2f2] hover:text-[#b91c1c]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {hydratedEntries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[#667080]">
                    No stored entries match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

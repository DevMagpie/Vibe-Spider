import { useRef, useState } from 'react';
import {
  AlertTriangle,
  FileUp,
  Play,
  RotateCw,
  SkipForward,
  Square,
  Upload,
} from 'lucide-react';
import type {
  CrawlLogEvent,
  CrawlProfile,
  CrawlQueueItem,
  EntryInput,
  RelayConfig,
} from '../types';
import { parseHtmlFileHeader, parseTextFileHeader } from '../crawler/headerParser';
import { extractEntriesBySelectors } from '../crawler/htmlExtractor';
import type { ActiveFlagPause, CrawlController } from '../crawler/crawlerRunner';
import { startScopedCrawl } from '../crawler/crawlerRunner';
import { SAMPLE_PASTE_TEXT } from '../data/seedData';
import { formatSourceType } from '../utils/formatters';

interface CrawlerViewProps {
  profiles: CrawlProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  relayConfig: RelayConfig;
  onOpenRelaySetup: () => void;
  onEntriesIndexed: (entries: EntryInput[]) => void;
  totalEntries: number;
  onNavigateSearch: () => void;
}

const QUEUE_STATUS_LABEL: Record<CrawlQueueItem['status'], string> = {
  queued: 'Queued',
  fetching: 'Fetching',
  done: 'Indexed',
  flagged: 'Flagged',
  skipped: 'Skipped',
  error: 'Error',
};

const QUEUE_STATUS_STYLE: Record<CrawlQueueItem['status'], string> = {
  queued: 'text-[#667080]',
  fetching: 'text-[#1e40af] font-medium',
  done: 'text-[#15803d] font-medium',
  flagged: 'text-[#b45309] font-semibold',
  skipped: 'text-[#667080]',
  error: 'text-[#b91c1c] font-medium',
};

export function CrawlerView({
  profiles,
  activeProfileId,
  onSelectProfile,
  relayConfig,
  onOpenRelaySetup,
  onEntriesIndexed,
  totalEntries,
  onNavigateSearch,
}: CrawlerViewProps) {
  const activeProfile = profiles.find((p) => p.id === activeProfileId) || profiles[0];
  const [running, setRunning] = useState(false);
  const [queue, setQueue] = useState<CrawlQueueItem[]>([]);
  const [logs, setLogs] = useState<CrawlLogEvent[]>([]);
  const [activeFlag, setActiveFlag] = useState<ActiveFlagPause | null>(null);
  const [sessionIndexedCount, setSessionIndexedCount] = useState(0);

  // Local file & raw paste indexer state
  const [pasteSourceUrl, setPasteSourceUrl] = useState('local://tidemark-ledger.txt');
  const [pasteContent, setPasteContent] = useState(SAMPLE_PASTE_TEXT);
  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const controllerRef = useRef<CrawlController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stats = {
    total: queue.length,
    done: queue.filter((q) => q.status === 'done').length,
    skipped: queue.filter((q) => q.status === 'skipped').length,
    errors: queue.filter((q) => q.status === 'error').length,
  };

  const handleStartCrawl = async () => {
    if (!activeProfile) return;
    if (activeProfile.engine === 'relay' && (!relayConfig.appId || !relayConfig.apiKey)) {
      setLogs((prev) => [
        {
          id: `${Date.now()}`,
          timestamp: new Date().toISOString(),
          level: 'warn',
          message: 'Connect RelayBrowser credentials before running a Relay-backed crawl.',
        },
        ...prev,
      ]);
      onOpenRelaySetup();
      return;
    }

    setRunning(true);
    setQueue([]);
    setLogs([]);
    setSessionIndexedCount(0);
    setActiveFlag(null);

    const { promise, controller } = startScopedCrawl(activeProfile, relayConfig, {
      onQueueUpdate: (nextQueue) => setQueue(nextQueue),
      onLog: (event) => setLogs((prev) => [event, ...prev].slice(0, 200)),
      onEntriesDiscovered: (entries) => {
        setSessionIndexedCount((c) => c + entries.length);
        onEntriesIndexed(entries);
      },
      onFlagPause: (flag) => setActiveFlag(flag),
    });

    controllerRef.current = controller;
    try {
      await promise;
    } finally {
      controllerRef.current = null;
      setRunning(false);
    }
  };

  const handleAbort = () => {
    controllerRef.current?.abort();
  };

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !activeProfile) return;
    const discovered: EntryInput[] = [];
    const summaries: string[] = [];

    for (const file of Array.from(fileList)) {
      const text = await file.text();
      const virtualUrl = `local://${file.name}`;
      const lower = file.name.toLowerCase();

      if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        const sel = activeProfile.selectors.enabled
          ? extractEntriesBySelectors(text, virtualUrl, activeProfile.selectors).entries
          : [];
        if (sel.length > 0) {
          discovered.push(...sel);
          summaries.push(`${file.name}: ${sel.length} selector item(s)`);
        } else {
          const head = parseHtmlFileHeader(text, virtualUrl, activeProfile.headers);
          if (head.entry) {
            discovered.push(head.entry);
            summaries.push(`${file.name}: HTML head (${head.formatDetected})`);
          } else {
            summaries.push(`${file.name}: no metadata header or selector match`);
          }
        }
      } else {
        const head = parseTextFileHeader(text, virtualUrl, activeProfile.headers);
        if (head.entry) {
          discovered.push(head.entry);
          summaries.push(`${file.name}: text header (${head.formatDetected})`);
        } else {
          summaries.push(`${file.name}: no text header detected`);
        }
      }
    }

    if (discovered.length > 0) {
      onEntriesIndexed(discovered);
      setSessionIndexedCount((c) => c + discovered.length);
    }
    setLocalStatus(
      `Indexed ${discovered.length} item(s) from ${fileList.length} file(s). ${summaries.join('; ')}`
    );
  };

  const handleIndexPasted = () => {
    if (!activeProfile || !pasteContent.trim()) {
      setLocalStatus('Paste file contents with headers or HTML markup first.');
      return;
    }
    const url = pasteSourceUrl.trim() || `local://pasted-${Date.now()}.txt`;
    const isHtml = url.toLowerCase().endsWith('.html') || url.toLowerCase().endsWith('.htm') || /^\s*(<!doctype|<html|<!--)/i.test(pasteContent);

    if (isHtml) {
      const sel = activeProfile.selectors.enabled
        ? extractEntriesBySelectors(pasteContent, url, activeProfile.selectors).entries
        : [];
      if (sel.length > 0) {
        onEntriesIndexed(sel);
        setSessionIndexedCount((c) => c + sel.length);
        setLocalStatus(`Indexed ${sel.length} item(s) via HTML selectors from pasted markup.`);
        return;
      }
      const head = parseHtmlFileHeader(pasteContent, url, activeProfile.headers);
      if (head.entry) {
        onEntriesIndexed([head.entry]);
        setSessionIndexedCount((c) => c + 1);
        setLocalStatus(`Indexed "${head.entry.title}" (${formatSourceType(head.entry.sourceType)}, ${head.formatDetected}).`);
        return;
      }
    } else {
      const head = parseTextFileHeader(pasteContent, url, activeProfile.headers);
      if (head.entry) {
        onEntriesIndexed([head.entry]);
        setSessionIndexedCount((c) => c + 1);
        setLocalStatus(`Indexed "${head.entry.title}" (${formatSourceType(head.entry.sourceType)}, ${head.formatDetected}).`);
        return;
      }
    }
    setLocalStatus('No matching metadata header or selector entries found in the pasted text.');
  };

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 lg:px-8">
      {/* Header & Run controls */}
      <div className="mb-8 flex flex-col gap-4 border-b border-[#e2e5ea] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-[#14181f]">
            Scoped Crawler
          </h1>
          <p className="mt-1.5 text-[14px] text-[#47505e] max-w-[66ch]">
            Run bounded crawls over index and author pages using HTML selectors, file headers, or the RelayBrowser API with human-in-the-loop recovery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="crawl-profile-select" className="sr-only">
            Active crawl profile
          </label>
          <select
            id="crawl-profile-select"
            value={activeProfile?.id || ''}
            disabled={running}
            onChange={(e) => onSelectProfile(e.target.value)}
            className="rounded-md border border-[#cbd1da] bg-white px-3 py-2 text-[13px] font-medium text-[#14181f]"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.engine})
              </option>
            ))}
          </select>

          {running ? (
            <button
              type="button"
              onClick={handleAbort}
              className="inline-flex items-center gap-2 rounded-md bg-[#b91c1c] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#991b1b]"
            >
              <Square className="h-3.5 w-3.5" />
              Stop Crawl
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartCrawl}
              className="inline-flex items-center gap-2 rounded-md bg-[#1e40af] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1e3a8a]"
            >
              <Play className="h-3.5 w-3.5" />
              Start Crawl
            </button>
          )}
        </div>
      </div>

      {/* Active RelayBrowser Human-in-the-Loop Intervention Banner */}
      {activeFlag && (
        <div
          role="alert"
          className="mb-6 rounded-md border border-[#fcd34d] bg-[#fffbeb] p-5"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[14px] font-semibold text-[#92400e]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Human Intervention Required — Flag {activeFlag.flagId}</span>
              </div>
              <p className="mt-1 text-[13px] text-[#78350f]">{activeFlag.reason}</p>
              <p className="mt-1 font-mono text-[12px] text-[#92400e] truncate">
                {activeFlag.targetUrl}
              </p>
              {activeFlag.snapshotText && (
                <pre className="mt-2 max-h-24 overflow-auto rounded border border-[#fde68a] bg-white/70 p-2 font-mono text-[11px] text-[#78350f]">
                  {activeFlag.snapshotText}
                </pre>
              )}
              {activeFlag.screenshotDataUrl && (
                <img
                  src={activeFlag.screenshotDataUrl}
                  alt="RelayBrowser flagged viewport snapshot"
                  referrerPolicy="no-referrer"
                  className="mt-3 max-h-48 rounded border border-[#fde68a]"
                />
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => controllerRef.current?.retryCurrentFlag()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#b45309] px-3 py-2 text-[13px] font-medium text-white hover:bg-[#92400e]"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Retry Now
              </button>
              <button
                type="button"
                onClick={() => controllerRef.current?.skipCurrentFlag()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#fcd34d] bg-white px-3 py-2 text-[13px] font-medium text-[#92400e] hover:bg-[#fef3c7]"
              >
                <SkipForward className="h-3.5 w-3.5" />
                Skip Page
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Flat single-level stats strip */}
      <div className="mb-8 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-[#e2e5ea] bg-[#e2e5ea] sm:grid-cols-4">
        <div className="bg-white px-5 py-4">
          <p className="text-[12px] text-[#667080]">Queued / Seen</p>
          <p className="mt-1 font-mono text-[22px] font-semibold text-[#14181f] tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <p className="text-[12px] text-[#667080]">Pages Indexed</p>
          <p className="mt-1 font-mono text-[22px] font-semibold text-[#15803d] tabular-nums">
            {stats.done}
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <p className="text-[12px] text-[#667080]">Out-of-Scope Skipped</p>
          <p className="mt-1 font-mono text-[22px] font-semibold text-[#47505e] tabular-nums">
            {stats.skipped}
          </p>
        </div>
        <div className="bg-white px-5 py-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] text-[#667080]">Extracted This Run</p>
            {sessionIndexedCount > 0 && (
              <button
                type="button"
                onClick={onNavigateSearch}
                className="text-[12px] font-medium text-[#1e40af] hover:underline"
              >
                View ({totalEntries})
              </button>
            )}
          </div>
          <p className="mt-1 font-mono text-[22px] font-semibold text-[#1e40af] tabular-nums">
            {sessionIndexedCount}
          </p>
        </div>
      </div>

      {/* Two-column layout: Crawl Queue + Log | Local File-Header Indexer */}
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[1.4fr_1fr]">
        {/* Left: Queue & Log */}
        <div className="space-y-6 min-w-0">
          <section className="rounded-md border border-[#e2e5ea] bg-white">
            <div className="flex items-center justify-between border-b border-[#e2e5ea] px-5 py-3.5">
              <h2 className="text-[14px] font-semibold text-[#14181f]">Crawl Queue</h2>
              <span className="font-mono text-[12px] text-[#667080] tabular-nums">
                max {activeProfile?.scope.maxPages} pages · depth {activeProfile?.scope.maxDepth}
              </span>
            </div>
            {queue.length === 0 ? (
              <div className="px-5 py-12 text-center text-[13px] text-[#667080]">
                Press <strong className="font-medium text-[#14181f]">Start Crawl</strong> to fetch{' '}
                <code className="font-mono text-[#47505e]">
                  {activeProfile?.scope.seedUrls[0] || 'your seed URL'}
                </code>{' '}
                and evaluate scope rules live.
              </div>
            ) : (
              <div className="max-h-[340px] overflow-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="sticky top-0 border-b border-[#e2e5ea] bg-[#f6f7f9] text-[12px] font-medium text-[#667080]">
                    <tr>
                      <th className="px-4 py-2.5">URL</th>
                      <th className="px-3 py-2.5 text-right">Depth</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Items</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e2e5ea]">
                    {queue.map((item) => (
                      <tr key={item.url} className="hover:bg-[#fafbfc]">
                        <td className="max-w-[320px] px-4 py-2.5">
                          <div className="truncate font-mono text-[12px] text-[#14181f]">
                            {item.url}
                          </div>
                          {(item.note || item.error) && (
                            <div className="truncate text-[11px] text-[#667080]">
                              {item.error || item.note}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-[12px] text-[#667080] tabular-nums">
                          {item.depth}
                        </td>
                        <td className={`px-3 py-2.5 text-[12px] whitespace-nowrap ${QUEUE_STATUS_STYLE[item.status]}`}>
                          {QUEUE_STATUS_LABEL[item.status]}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[12px] text-[#14181f] tabular-nums">
                          {item.extractedCount ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-md border border-[#e2e5ea] bg-white">
            <div className="border-b border-[#e2e5ea] px-5 py-3.5">
              <h2 className="text-[14px] font-semibold text-[#14181f]">Activity Log</h2>
            </div>
            {logs.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-[#667080]">
                Crawl events, selector matches, scope rejections, and RelayBrowser flag notices appear here.
              </div>
            ) : (
              <div className="max-h-[240px] divide-y divide-[#e2e5ea] overflow-y-auto px-5 font-mono text-[12px]">
                {logs.map((ev) => (
                  <div key={ev.id} className="flex gap-3 py-2">
                    <span className="shrink-0 text-[#667080] tabular-nums">
                      {ev.timestamp.slice(11, 19)}
                    </span>
                    <span
                      className={`min-w-0 break-words ${
                        ev.level === 'error'
                          ? 'text-[#b91c1c]'
                          : ev.level === 'warn'
                            ? 'text-[#b45309]'
                            : ev.level === 'success'
                              ? 'text-[#15803d]'
                              : 'text-[#47505e]'
                      }`}
                    >
                      {ev.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Direct Local File / Header Indexer */}
        <section className="rounded-md border border-[#e2e5ea] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#14181f]">
                Index Local Files &amp; Headers
              </h2>
              <p className="mt-1 text-[13px] text-[#47505e]">
                Drop or select <code className="font-mono">.txt</code>,{' '}
                <code className="font-mono">.md</code>, or{' '}
                <code className="font-mono">.html</code> files to extract metadata from their headers using your active rules.
              </p>
            </div>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".txt,.md,.html,.htm,.nfo,text/plain,text/html"
            onChange={(e) => {
              handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 flex w-full flex-col items-center justify-center rounded-md border border-dashed border-[#cbd1da] bg-[#f6f7f9] px-4 py-6 text-center transition-colors hover:border-[#1e40af] hover:bg-[#eff4ff]/50"
          >
            <Upload className="h-5 w-5 text-[#47505e]" />
            <span className="mt-2 text-[13px] font-medium text-[#14181f]">
              Select files from disk
            </span>
            <span className="mt-0.5 text-[12px] text-[#667080]">
              Reads file headers locally without uploading
            </span>
          </button>

          <div className="mt-6 border-t border-[#e2e5ea] pt-5">
            <h3 className="text-[13px] font-semibold text-[#14181f]">
              Or paste a file head / HTML snippet
            </h3>
            <div className="mt-2.5">
              <label htmlFor="paste-source-url" className="block text-[12px] text-[#667080]">
                Target identifier / URL
              </label>
              <input
                id="paste-source-url"
                type="text"
                value={pasteSourceUrl}
                onChange={(e) => setPasteSourceUrl(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[12px] text-[#14181f]"
              />
            </div>
            <div className="mt-2.5">
              <label htmlFor="paste-content" className="block text-[12px] text-[#667080]">
                File header or HTML markup
              </label>
              <textarea
                id="paste-content"
                rows={8}
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white p-3 font-mono text-[12px] leading-relaxed text-[#14181f]"
              />
            </div>
            <button
              type="button"
              onClick={handleIndexPasted}
              className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-[#1e40af] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1e3a8a]"
            >
              <FileUp className="h-3.5 w-3.5" />
              Index Snippet
            </button>
          </div>

          {localStatus && (
            <p
              role="status"
              className="mt-4 rounded-md border border-[#e2e5ea] bg-[#f6f7f9] px-3 py-2 text-[12px] text-[#14181f]"
            >
              {localStatus}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

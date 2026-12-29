import { useMemo, useState } from 'react';
import { FlaskConical, Plus, Trash2 } from 'lucide-react';
import type { CrawlProfile, FetchEngineMode } from '../types';
import { createDefaultHeaderRule, parseHtmlFileHeader, parseTextFileHeader } from '../crawler/headerParser';
import { extractEntriesBySelectors } from '../crawler/htmlExtractor';
import { evaluateUrlScope } from '../crawler/urlScope';

interface RulesViewProps {
  profiles: CrawlProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onUpdateProfile: (profile: CrawlProfile) => void;
  onCreateProfile: (profile: CrawlProfile) => void;
  onDeleteProfile: (id: string) => void;
}

type RulesSubTab = 'scope' | 'selectors' | 'headers';

function linesToArray(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function arrayToLines(arr: string[]): string {
  return arr.join('\n');
}

export function RulesView({
  profiles,
  activeProfileId,
  onSelectProfile,
  onUpdateProfile,
  onCreateProfile,
  onDeleteProfile,
}: RulesViewProps) {
  const active = profiles.find((p) => p.id === activeProfileId) || profiles[0];
  const [subTab, setSubTab] = useState<RulesSubTab>('selectors');

  // Live extraction tester state
  const [testUrl, setTestUrl] = useState('/sample-archive/index.html');
  const [testBody, setTestBody] = useState('');
  const [testMode, setTestMode] = useState<'html' | 'text'>('html');
  const [testBusy, setTestBusy] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [scopeCheckUrl, setScopeCheckUrl] = useState('/sample-archive/forum/offtopic.html');

  const handleLoadSample = async (url: string, mode: 'html' | 'text') => {
    setTestBusy(true);
    setTestError(null);
    setTestUrl(url);
    setTestMode(mode);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      setTestBody(text);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Failed to load sample');
    } finally {
      setTestBusy(false);
    }
  };

  const selectorPreview = useMemo(() => {
    if (!testBody.trim() || testMode !== 'html') return null;
    return extractEntriesBySelectors(testBody, testUrl, active.selectors);
  }, [testBody, testMode, testUrl, active.selectors]);

  const headerPreview = useMemo(() => {
    if (!testBody.trim()) return null;
    return testMode === 'text'
      ? parseTextFileHeader(testBody, testUrl, active.headers)
      : parseHtmlFileHeader(testBody, testUrl, active.headers);
  }, [testBody, testMode, testUrl, active.headers]);

  const scopeCheckResult = useMemo(
    () => evaluateUrlScope(scopeCheckUrl, active.scope),
    [scopeCheckUrl, active.scope]
  );

  const handleCreateProfile = () => {
    const id = `prof_${Date.now().toString(36)}`;
    onCreateProfile({
      id,
      name: `New Crawl Profile ${profiles.length + 1}`,
      description: 'Custom scoped crawl and extraction profile.',
      engine: 'direct',
      scope: {
        seedUrls: ['https://example.org/indexes/main'],
        allowedHosts: ['example.org'],
        includePatterns: ['/indexes/*', '/authors/*'],
        excludePatterns: ['*/forum/*', '*/login*'],
        followLinksSelector: 'a[href]',
        maxDepth: 2,
        maxPages: 50,
        delayMs: 250,
        waitForSelector: '',
        expectedText: '',
        timeoutMs: 5000,
        autoFlagOnMissing: true,
      },
      selectors: {
        enabled: true,
        itemSelector: 'article.item',
        urlSelector: 'a',
        urlAttribute: 'href',
        titleSelector: 'a',
        descriptionSelector: '.summary',
        tagsSelector: '.tags a',
        tagDelimiter: ',',
        authorSelector: '.author',
        dateSelector: 'time',
        wordCountSelector: '.words',
        statusSelector: '.status',
      },
      headers: createDefaultHeaderRule(),
      updatedAt: new Date().toISOString(),
    });
  };

  const patch = (next: Partial<CrawlProfile>) =>
    onUpdateProfile({ ...active, ...next, updatedAt: new Date().toISOString() });

  const patchScope = (next: Partial<CrawlProfile['scope']>) =>
    patch({ scope: { ...active.scope, ...next } });

  const patchSelectors = (next: Partial<CrawlProfile['selectors']>) =>
    patch({ selectors: { ...active.selectors, ...next } });

  const patchHeaders = (next: Partial<CrawlProfile['headers']>) =>
    patch({ headers: { ...active.headers, ...next } });

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-8 flex flex-col gap-4 border-b border-[#e2e5ea] pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[28px] font-bold tracking-[-0.02em] text-[#14181f]">
            Crawl &amp; Extraction Rules
          </h1>
          <p className="mt-1.5 text-[14px] text-[#47505e] max-w-[68ch]">
            Limit indexing to specific subsets of pages, configure CSS selectors for catalogue entries, and define how file headers are parsed from <code className="font-mono">.txt</code> and <code className="font-mono">.html</code> heads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select rule profile"
            value={active.id}
            onChange={(e) => onSelectProfile(e.target.value)}
            className="rounded-md border border-[#cbd1da] bg-white px-3 py-2 text-[13px] font-medium text-[#14181f]"
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleCreateProfile}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
          >
            <Plus className="h-3.5 w-3.5" />
            New Profile
          </button>
          {profiles.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteProfile(active.id)}
              aria-label={`Delete profile ${active.name}`}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#e2e5ea] bg-white text-[#b91c1c] hover:bg-[#fef2f2]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Main split: Editor + Live Tester */}
      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[1.15fr_1fr]">
        {/* Left: Rule editor */}
        <section className="rounded-md border border-[#e2e5ea] bg-white">
          {/* Profile name + engine row */}
          <div className="grid grid-cols-1 gap-4 border-b border-[#e2e5ea] p-5 sm:grid-cols-[1fr_180px]">
            <div>
              <label htmlFor="profile-name" className="block text-[12px] font-medium text-[#667080]">
                Profile Name
              </label>
              <input
                id="profile-name"
                type="text"
                value={active.name}
                onChange={(e) => patch({ name: e.target.value })}
                className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[14px] font-medium text-[#14181f]"
              />
            </div>
            <div>
              <label htmlFor="profile-engine" className="block text-[12px] font-medium text-[#667080]">
                Fetch Engine
              </label>
              <select
                id="profile-engine"
                value={active.engine}
                onChange={(e) => patch({ engine: e.target.value as FetchEngineMode })}
                className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[13px] text-[#14181f]"
              >
                <option value="direct">Direct Public Fetch</option>
                <option value="relay">RelayBrowser API</option>
                <option value="local">Local Files Only</option>
              </select>
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex border-b border-[#e2e5ea] px-5">
            {(
              [
                { id: 'selectors', label: 'HTML Selectors' },
                { id: 'headers', label: 'File Headers' },
                { id: 'scope', label: 'Scope & Limits' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`relative mr-6 py-3 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  subTab === t.id ? 'text-[#1e40af]' : 'text-[#47505e] hover:text-[#14181f]'
                }`}
              >
                {t.label}
                {subTab === t.id && (
                  <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1e40af]" />
                )}
              </button>
            ))}
          </div>

          <div className="p-5 space-y-4">
            {subTab === 'selectors' && (
              <>
                <label className="flex items-center gap-2 text-[13px] font-medium text-[#14181f]">
                  <input
                    type="checkbox"
                    checked={active.selectors.enabled}
                    onChange={(e) => patchSelectors({ enabled: e.target.checked })}
                    className="h-4 w-4 rounded border-[#cbd1da] accent-[#1e40af]"
                  />
                  Extract catalogue entries using HTML CSS selectors
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="sel-item" className="block text-[12px] font-medium text-[#47505e]">
                      Item Entry Selector
                    </label>
                    <input
                      id="sel-item"
                      type="text"
                      value={active.selectors.itemSelector}
                      onChange={(e) => patchSelectors({ itemSelector: e.target.value })}
                      placeholder="article.story-entry"
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sel-url" className="block text-[12px] font-medium text-[#47505e]">
                      Target URL Selector
                    </label>
                    <div className="mt-1 flex gap-2">
                      <input
                        id="sel-url"
                        type="text"
                        value={active.selectors.urlSelector}
                        onChange={(e) => patchSelectors({ urlSelector: e.target.value })}
                        placeholder="a.story-link"
                        className="flex-1 rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                      />
                      <input
                        aria-label="Target URL attribute"
                        type="text"
                        value={active.selectors.urlAttribute}
                        onChange={(e) => patchSelectors({ urlAttribute: e.target.value })}
                        placeholder="href"
                        className="w-20 rounded-md border border-[#cbd1da] bg-white px-2.5 py-1.5 font-mono text-[12px]"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="sel-title" className="block text-[12px] font-medium text-[#47505e]">
                      Item Title Selector
                    </label>
                    <input
                      id="sel-title"
                      type="text"
                      value={active.selectors.titleSelector}
                      onChange={(e) => patchSelectors({ titleSelector: e.target.value })}
                      placeholder="a.story-link"
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sel-desc" className="block text-[12px] font-medium text-[#47505e]">
                      Item Description Selector
                    </label>
                    <input
                      id="sel-desc"
                      type="text"
                      value={active.selectors.descriptionSelector}
                      onChange={(e) => patchSelectors({ descriptionSelector: e.target.value })}
                      placeholder=".summary"
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sel-tags" className="block text-[12px] font-medium text-[#47505e]">
                      Item Tags Selector
                    </label>
                    <div className="mt-1 flex gap-2">
                      <input
                        id="sel-tags"
                        type="text"
                        value={active.selectors.tagsSelector}
                        onChange={(e) => patchSelectors({ tagsSelector: e.target.value })}
                        placeholder=".tags a.tag"
                        className="flex-1 rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                      />
                      <input
                        aria-label="Tag split delimiter"
                        type="text"
                        value={active.selectors.tagDelimiter}
                        onChange={(e) => patchSelectors({ tagDelimiter: e.target.value })}
                        title="Split delimiter when one element contains multiple tags"
                        className="w-12 rounded-md border border-[#cbd1da] bg-white px-2 py-1.5 text-center font-mono text-[12px]"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="sel-author" className="block text-[12px] font-medium text-[#47505e]">
                      Author Selector (optional)
                    </label>
                    <input
                      id="sel-author"
                      type="text"
                      value={active.selectors.authorSelector}
                      onChange={(e) => patchSelectors({ authorSelector: e.target.value })}
                      placeholder=".byline"
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sel-date" className="block text-[12px] font-medium text-[#47505e]">
                      Published Date Selector (optional)
                    </label>
                    <input
                      id="sel-date"
                      type="text"
                      value={active.selectors.dateSelector}
                      onChange={(e) => patchSelectors({ dateSelector: e.target.value })}
                      placeholder=".meta-date"
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="sel-words" className="block text-[12px] font-medium text-[#47505e]">
                      Word Count Selector (optional)
                    </label>
                    <input
                      id="sel-words"
                      type="text"
                      value={active.selectors.wordCountSelector}
                      onChange={(e) => patchSelectors({ wordCountSelector: e.target.value })}
                      placeholder=".meta-words"
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                </div>
              </>
            )}

            {subTab === 'headers' && (
              <>
                <div className="flex flex-wrap gap-5 text-[13px] font-medium text-[#14181f]">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={active.headers.parseTextHeaders}
                      onChange={(e) => patchHeaders({ parseTextHeaders: e.target.checked })}
                      className="h-4 w-4 accent-[#1e40af]"
                    />
                    Plain-text headers (.txt / .md)
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={active.headers.parseHtmlHeaders}
                      onChange={(e) => patchHeaders({ parseHtmlHeaders: e.target.checked })}
                      className="h-4 w-4 accent-[#1e40af]"
                    />
                    HTML head / comment / JSON-LD
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={active.headers.preserveExtraFields}
                      onChange={(e) => patchHeaders({ preserveExtraFields: e.target.checked })}
                      className="h-4 w-4 accent-[#1e40af]"
                    />
                    Keep custom header fields
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label htmlFor="hdr-chars" className="block text-[12px] font-medium text-[#47505e]">
                      Head Window (chars)
                    </label>
                    <input
                      id="hdr-chars"
                      type="number"
                      min={256}
                      max={32768}
                      value={active.headers.maxHeaderChars}
                      onChange={(e) =>
                        patchHeaders({ maxHeaderChars: Number(e.target.value) || 4096 })
                      }
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="hdr-lines" className="block text-[12px] font-medium text-[#47505e]">
                      Max Header Lines
                    </label>
                    <input
                      id="hdr-lines"
                      type="number"
                      min={5}
                      max={200}
                      value={active.headers.maxHeaderLines}
                      onChange={(e) =>
                        patchHeaders({ maxHeaderLines: Number(e.target.value) || 45 })
                      }
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="hdr-delim" className="block text-[12px] font-medium text-[#47505e]">
                      Tag Delimiter
                    </label>
                    <input
                      id="hdr-delim"
                      type="text"
                      value={active.headers.tagDelimiter}
                      onChange={(e) => patchHeaders({ tagDelimiter: e.target.value })}
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px]"
                    />
                  </div>
                </div>

                <div className="border-t border-[#e2e5ea] pt-4 space-y-3">
                  <p className="text-[12px] font-semibold text-[#667080]">
                    Field Key Aliases (comma-separated, case-insensitive)
                  </p>
                  {(['title', 'description', 'tags', 'author', 'publishedAt', 'wordCount', 'status'] as const).map(
                    (field) => (
                      <div key={field} className="grid grid-cols-[110px_1fr] items-center gap-3">
                        <label
                          htmlFor={`alias-${field}`}
                          className="font-mono text-[12px] text-[#47505e]"
                        >
                          {field}
                        </label>
                        <input
                          id={`alias-${field}`}
                          type="text"
                          value={active.headers.aliases[field].join(', ')}
                          onChange={(e) =>
                            patchHeaders({
                              aliases: {
                                ...active.headers.aliases,
                                [field]: e.target.value
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              },
                            })
                          }
                          className="rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[12px]"
                        />
                      </div>
                    )
                  )}
                </div>
              </>
            )}

            {subTab === 'scope' && (
              <>
                <div>
                  <label htmlFor="scope-seeds" className="block text-[12px] font-medium text-[#47505e]">
                    Seed URLs (one per line)
                  </label>
                  <textarea
                    id="scope-seeds"
                    rows={2}
                    value={arrayToLines(active.scope.seedUrls)}
                    onChange={(e) => patchScope({ seedUrls: linesToArray(e.target.value) })}
                    className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white p-2.5 font-mono text-[12px]"
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="scope-include" className="block text-[12px] font-medium text-[#47505e]">
                      Include Patterns (glob or /regex/)
                    </label>
                    <textarea
                      id="scope-include"
                      rows={3}
                      value={arrayToLines(active.scope.includePatterns)}
                      onChange={(e) =>
                        patchScope({ includePatterns: linesToArray(e.target.value) })
                      }
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white p-2.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="scope-exclude" className="block text-[12px] font-medium text-[#47505e]">
                      Exclude Patterns (evaluated first)
                    </label>
                    <textarea
                      id="scope-exclude"
                      rows={3}
                      value={arrayToLines(active.scope.excludePatterns)}
                      onChange={(e) =>
                        patchScope({ excludePatterns: linesToArray(e.target.value) })
                      }
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white p-2.5 font-mono text-[12px]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="scope-hosts" className="block text-[12px] font-medium text-[#47505e]">
                      Allowed Hosts (blank = seed host)
                    </label>
                    <input
                      id="scope-hosts"
                      type="text"
                      value={active.scope.allowedHosts.join(', ')}
                      onChange={(e) =>
                        patchScope({
                          allowedHosts: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="scope-follow" className="block text-[12px] font-medium text-[#47505e]">
                      Follow Links CSS Selector
                    </label>
                    <input
                      id="scope-follow"
                      type="text"
                      value={active.scope.followLinksSelector}
                      onChange={(e) => patchScope({ followLinksSelector: e.target.value })}
                      placeholder=".index-nav a, .author-list a"
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[12px]"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="scope-depth" className="block text-[12px] font-medium text-[#47505e]">
                      Max Depth
                    </label>
                    <input
                      id="scope-depth"
                      type="number"
                      min={0}
                      max={6}
                      value={active.scope.maxDepth}
                      onChange={(e) => patchScope({ maxDepth: Math.max(0, Number(e.target.value) || 0) })}
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="scope-max" className="block text-[12px] font-medium text-[#47505e]">
                      Max Pages
                    </label>
                    <input
                      id="scope-max"
                      type="number"
                      min={1}
                      max={1000}
                      value={active.scope.maxPages}
                      onChange={(e) => patchScope({ maxPages: Math.max(1, Number(e.target.value) || 25) })}
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label htmlFor="scope-delay" className="block text-[12px] font-medium text-[#47505e]">
                      Delay (ms)
                    </label>
                    <input
                      id="scope-delay"
                      type="number"
                      min={0}
                      max={10000}
                      value={active.scope.delayMs}
                      onChange={(e) => patchScope({ delayMs: Math.max(0, Number(e.target.value) || 0) })}
                      className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[13px] tabular-nums"
                    />
                  </div>
                </div>

                {/* Live Scope Pattern Check */}
                <div className="border-t border-[#e2e5ea] pt-4">
                  <label htmlFor="scope-check" className="block text-[12px] font-semibold text-[#667080]">
                    Test URL against current scope rules
                  </label>
                  <input
                    id="scope-check"
                    type="text"
                    value={scopeCheckUrl}
                    onChange={(e) => setScopeCheckUrl(e.target.value)}
                    className="mt-1.5 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[12px]"
                  />
                  <p
                    className={`mt-1.5 text-[12px] font-medium ${
                      scopeCheckResult.allowed ? 'text-[#15803d]' : 'text-[#b45309]'
                    }`}
                  >
                    {scopeCheckResult.allowed ? 'Allowed' : 'Excluded'}: {scopeCheckResult.reason}
                  </p>
                </div>

                {/* RelayBrowser options */}
                <div className="border-t border-[#e2e5ea] pt-4 space-y-3">
                  <p className="text-[12px] font-semibold text-[#667080]">
                    RelayBrowser Verification Options
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="rb-wait" className="block text-[12px] text-[#47505e]">
                        waitForSelector
                      </label>
                      <input
                        id="rb-wait"
                        type="text"
                        value={active.scope.waitForSelector}
                        onChange={(e) => patchScope({ waitForSelector: e.target.value })}
                        placeholder=".story-entry"
                        className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 font-mono text-[12px]"
                      />
                    </div>
                    <div>
                      <label htmlFor="rb-text" className="block text-[12px] text-[#47505e]">
                        expectedText
                      </label>
                      <input
                        id="rb-text"
                        type="text"
                        value={active.scope.expectedText}
                        onChange={(e) => patchScope({ expectedText: e.target.value })}
                        placeholder="Optional verification text"
                        className="mt-1 w-full rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[12px]"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-[13px] text-[#47505e]">
                    <input
                      type="checkbox"
                      checked={active.scope.autoFlagOnMissing}
                      onChange={(e) => patchScope({ autoFlagOnMissing: e.target.checked })}
                      className="h-4 w-4 accent-[#1e40af]"
                    />
                    Auto-flag session for human intervention on HTTP 422 / missing selector
                  </label>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Right: Live Extraction Tester */}
        <section className="rounded-md border border-[#e2e5ea] bg-white p-5">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-[#1e40af]" />
            <h2 className="text-[15px] font-semibold text-[#14181f]">Live Extraction Tester</h2>
          </div>
          <p className="mt-1 text-[13px] text-[#47505e]">
            Load a sample document or paste HTML / TXT below to verify selectors and header rules immediately.
          </p>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleLoadSample('/sample-archive/index.html', 'html')}
              className="rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[12px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              Sample Index (.html)
            </button>
            <button
              type="button"
              onClick={() =>
                handleLoadSample('/sample-archive/stories/lanterns-over-saltmarsh.txt', 'text')
              }
              className="rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[12px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              Sample Story (.txt)
            </button>
            <button
              type="button"
              onClick={() =>
                handleLoadSample('/sample-archive/stories/glass-conservatory.html', 'html')
              }
              className="rounded-md border border-[#cbd1da] bg-white px-3 py-1.5 text-[12px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
            >
              Sample Head (.html)
            </button>
          </div>

          {testError && (
            <p className="mt-3 text-[12px] text-[#b91c1c]">{testError}</p>
          )}

          <div className="mt-4">
            <label htmlFor="tester-body" className="block text-[12px] font-medium text-[#667080]">
              {testBusy ? 'Loading sample...' : `Input (${testUrl})`}
            </label>
            <textarea
              id="tester-body"
              rows={7}
              value={testBody}
              onChange={(e) => setTestBody(e.target.value)}
              placeholder="Click one of the sample buttons above or paste raw HTML / TXT content here..."
              className="mt-1 w-full rounded-md border border-[#cbd1da] bg-[#f6f7f9] p-2.5 font-mono text-[11px] leading-relaxed text-[#14181f]"
            />
          </div>

          {/* Diagnostics & extracted preview */}
          {selectorPreview && (
            <div className="mt-4 border-t border-[#e2e5ea] pt-4">
              <div className="mb-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[12px] text-[#47505e] tabular-nums">
                <span>items: {selectorPreview.diagnostics.itemNodesMatched}</span>
                <span>url: {selectorPreview.diagnostics.urlMatched}</span>
                <span>title: {selectorPreview.diagnostics.titleMatched}</span>
                <span>desc: {selectorPreview.diagnostics.descriptionMatched}</span>
                <span>tags: {selectorPreview.diagnostics.tagsMatched}</span>
              </div>
              {selectorPreview.diagnostics.errors.length > 0 && (
                <p className="mb-2 text-[12px] text-[#b91c1c]">
                  {selectorPreview.diagnostics.errors.join(' · ')}
                </p>
              )}
              {selectorPreview.entries.length > 0 && (
                <div className="max-h-[260px] divide-y divide-[#e2e5ea] overflow-y-auto rounded-md border border-[#e2e5ea]">
                  {selectorPreview.entries.map((entry, idx) => (
                    <div key={`${entry.url}-${idx}`} className="p-3 text-[12px]">
                      <div className="font-semibold text-[#14181f]">{entry.title}</div>
                      <div className="truncate font-mono text-[11px] text-[#1e40af]">{entry.url}</div>
                      {entry.description && (
                        <p className="mt-1 text-[#47505e] line-clamp-2">{entry.description}</p>
                      )}
                      {entry.tags.length > 0 && (
                        <p className="mt-1 text-[11px] text-[#667080]">
                          Tags: {entry.tags.join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {headerPreview &&
            (headerPreview.entry || headerPreview.formatDetected !== 'none') &&
            (testMode === 'text' ||
              !selectorPreview ||
              selectorPreview.entries.length < 2 ||
              headerPreview.formatDetected === 'html-comment' ||
              headerPreview.formatDetected === 'json-ld') && (
            <div className="mt-4 border-t border-[#e2e5ea] pt-4">
              <p className="text-[12px] font-semibold text-[#14181f]">
                File Header Match ({headerPreview.formatDetected})
              </p>
              {headerPreview.entry && (
                <dl className="mt-2 divide-y divide-[#e2e5ea] rounded-md border border-[#e2e5ea] px-3 text-[12px]">
                  <div className="flex justify-between gap-3 py-1.5">
                    <dt className="text-[#667080]">Title</dt>
                    <dd className="font-medium text-[#14181f]">{headerPreview.entry.title}</dd>
                  </div>
                  {headerPreview.entry.author && (
                    <div className="flex justify-between gap-3 py-1.5">
                      <dt className="text-[#667080]">Author</dt>
                      <dd className="text-[#14181f]">{headerPreview.entry.author}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3 py-1.5">
                    <dt className="text-[#667080]">Tags</dt>
                    <dd className="text-[#14181f]">{headerPreview.entry.tags.join(', ') || '—'}</dd>
                  </div>
                  {headerPreview.entry.description && (
                    <div className="py-1.5">
                      <dt className="text-[#667080]">Description</dt>
                      <dd className="mt-0.5 text-[#47505e]">{headerPreview.entry.description}</dd>
                    </div>
                  )}
                </dl>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

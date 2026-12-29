import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Ban,
  Check,
  Copy,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FolioDatabase,
  IndexedEntry,
  SearchFilters,
  SortOption,
  SourceType,
} from '../types';
import { searchDatabase } from '../db/portableEngine';
import { formatSourceType, safeHref } from '../utils/formatters';

interface SearchViewProps {
  database: FolioDatabase;
  onDeleteEntry: (url: string) => void;
  onNavigateCrawler: () => void;
}

const SOURCE_OPTIONS: Array<{ value: SourceType; label: string }> = [
  { value: 'selector', label: 'HTML Selector' },
  { value: 'header-txt', label: 'Text Header' },
  { value: 'header-html', label: 'HTML Head' },
  { value: 'manual', label: 'Manual' },
];

export function SearchView({
  database,
  onDeleteEntry,
  onNavigateCrawler,
}: SearchViewProps) {
  const [query, setQuery] = useState('');
  const [includeTags, setIncludeTags] = useState<string[]>([]);
  const [excludeTags, setExcludeTags] = useState<string[]>([]);
  const [authors, setAuthors] = useState<string[]>([]);
  const [domains, setDomains] = useState<string[]>([]);
  const [sourceTypes, setSourceTypes] = useState<SourceType[]>([]);
  const [sort, setSort] = useState<SortOption>('relevance');
  const [tagFilterText, setTagFilterText] = useState('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<IndexedEntry | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const filters: SearchFilters = useMemo(
    () => ({
      query,
      includeTags,
      excludeTags,
      authors,
      domains,
      sourceTypes,
      sort,
    }),
    [query, includeTags, excludeTags, authors, domains, sourceTypes, sort]
  );

  const results = useMemo(() => searchDatabase(database, filters), [database, filters]);

  const sortedTags = useMemo(() => {
    const q = tagFilterText.trim().toLowerCase();
    return database.dictionaries.tags
      .map((name, idx) => ({ name, count: database.tagCounts[idx] || 0 }))
      .filter((t) => (!q ? true : t.name.includes(q)))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [database, tagFilterText]);

  const sortedAuthors = useMemo(
    () =>
      database.dictionaries.authors
        .map((name, idx) => ({ name, count: database.authorCounts[idx] || 0 }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    [database]
  );

  const sortedDomains = useMemo(
    () =>
      database.dictionaries.domains
        .map((name, idx) => ({ name, count: database.domainCounts[idx] || 0 }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    [database]
  );

  const hasActiveFilters =
    Boolean(query.trim()) ||
    includeTags.length > 0 ||
    excludeTags.length > 0 ||
    authors.length > 0 ||
    domains.length > 0 ||
    sourceTypes.length > 0;

  const clearFilters = () => {
    setQuery('');
    setIncludeTags([]);
    setExcludeTags([]);
    setAuthors([]);
    setDomains([]);
    setSourceTypes([]);
  };

  const toggleIncludeTag = (tag: string) => {
    setExcludeTags((prev) => prev.filter((t) => t !== tag));
    setIncludeTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const toggleExcludeTag = (tag: string) => {
    setIncludeTags((prev) => prev.filter((t) => t !== tag));
    setExcludeTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const toggleAuthor = (author: string) => {
    setAuthors((prev) =>
      prev.includes(author) ? prev.filter((a) => a !== author) : [...prev, author]
    );
  };

  const toggleDomain = (domain: string) => {
    setDomains((prev) =>
      prev.includes(domain) ? prev.filter((d) => d !== domain) : [...prev, domain]
    );
  };

  const toggleSourceType = (st: SourceType) => {
    setSourceTypes((prev) =>
      prev.includes(st) ? prev.filter((s) => s !== st) : [...prev, st]
    );
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const renderFacetPanel = () => (
    <div className="space-y-7">
      {/* Tags */}
      <div>
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-[#14181f]">Tags</h2>
          <span className="font-mono text-[12px] text-[#667080] tabular-nums">
            {database.meta.uniqueTagsCount}
          </span>
        </div>
        {database.dictionaries.tags.length > 6 && (
          <input
            type="search"
            value={tagFilterText}
            onChange={(e) => setTagFilterText(e.target.value)}
            placeholder="Filter tags..."
            aria-label="Filter tags"
            className="mb-2 w-full rounded-md border border-[#e2e5ea] bg-white px-2.5 py-1.5 text-[13px] text-[#14181f] placeholder:text-[#86909e]"
          />
        )}
        <div className="space-y-1">
          {sortedTags.length === 0 ? (
            <p className="text-[13px] text-[#667080]">No matching tags</p>
          ) : (
            sortedTags.slice(0, 24).map((tag) => {
              const included = includeTags.includes(tag.name);
              const excluded = excludeTags.includes(tag.name);
              return (
                <div
                  key={tag.name}
                  className="flex items-center justify-between gap-2 py-0.5 text-[13px]"
                >
                  <button
                    type="button"
                    onClick={() => toggleIncludeTag(tag.name)}
                    aria-pressed={included}
                    className={`flex min-w-0 flex-1 items-center justify-between text-left transition-colors ${
                      included
                        ? 'font-semibold text-[#1e40af]'
                        : excluded
                          ? 'text-[#b91c1c] line-through'
                          : 'text-[#47505e] hover:text-[#14181f]'
                    }`}
                  >
                    <span className="truncate">{tag.name}</span>
                    <span className="ml-2 font-mono text-[12px] text-[#667080] tabular-nums">
                      {tag.count}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleExcludeTag(tag.name)}
                    aria-label={
                      excluded ? `Remove exclusion for ${tag.name}` : `Exclude tag ${tag.name}`
                    }
                    title={excluded ? 'Remove exclusion' : 'Exclude tag'}
                    className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors ${
                      excluded
                        ? 'bg-[#fef2f2] text-[#b91c1c]'
                        : 'text-[#86909e] hover:bg-[#f1f3f6] hover:text-[#b91c1c]'
                    }`}
                  >
                    <Ban className="h-3 w-3" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Authors */}
      {sortedAuthors.length > 0 && (
        <div className="border-t border-[#e2e5ea] pt-5">
          <h2 className="mb-2.5 text-[13px] font-semibold text-[#14181f]">Authors</h2>
          <div className="space-y-1">
            {sortedAuthors.map((author) => {
              const active = authors.includes(author.name);
              return (
                <button
                  key={author.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleAuthor(author.name)}
                  className={`flex w-full items-center justify-between py-0.5 text-left text-[13px] transition-colors ${
                    active ? 'font-semibold text-[#1e40af]' : 'text-[#47505e] hover:text-[#14181f]'
                  }`}
                >
                  <span className="truncate">{author.name}</span>
                  <span className="ml-2 font-mono text-[12px] text-[#667080] tabular-nums">
                    {author.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Source type */}
      <div className="border-t border-[#e2e5ea] pt-5">
        <h2 className="mb-2.5 text-[13px] font-semibold text-[#14181f]">Extraction Source</h2>
        <div className="space-y-1">
          {SOURCE_OPTIONS.map((opt) => {
            const active = sourceTypes.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => toggleSourceType(opt.value)}
                className={`flex w-full items-center justify-between py-0.5 text-left text-[13px] transition-colors ${
                  active ? 'font-semibold text-[#1e40af]' : 'text-[#47505e] hover:text-[#14181f]'
                }`}
              >
                <span>{opt.label}</span>
                {active && <Check className="h-3.5 w-3.5 text-[#1e40af]" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Domains */}
      {sortedDomains.length > 0 && (
        <div className="border-t border-[#e2e5ea] pt-5">
          <h2 className="mb-2.5 text-[13px] font-semibold text-[#14181f]">Origins</h2>
          <div className="space-y-1">
            {sortedDomains.map((dom) => {
              const active = domains.includes(dom.name);
              return (
                <button
                  key={dom.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleDomain(dom.name)}
                  className={`flex w-full items-center justify-between py-0.5 text-left text-[13px] transition-colors ${
                    active ? 'font-semibold text-[#1e40af]' : 'text-[#47505e] hover:text-[#14181f]'
                  }`}
                >
                  <span className="truncate font-mono text-[12px]">{dom.name}</span>
                  <span className="ml-2 font-mono text-[12px] text-[#667080] tabular-nums">
                    {dom.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 lg:px-8">
      {/* Header & Search anchor */}
      <div className="mb-8 border-b border-[#e2e5ea] pb-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-[28px] font-bold tracking-[-0.02em] text-[#14181f]">
              {database.meta.name}
            </h1>
            <p className="mt-1.5 text-[14px] text-[#47505e] max-w-[66ch]">
              {database.meta.description}
            </p>
          </div>
          <div className="flex items-center gap-4 text-[12px] font-mono text-[#667080] tabular-nums">
            <span>{database.meta.entryCount} entries</span>
            <span aria-hidden="true">·</span>
            <span>{database.meta.uniqueTagsCount} tags</span>
            <span aria-hidden="true">·</span>
            <span>{database.meta.tokenCount} tokens</span>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667080]"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, descriptions, authors, tags..."
              aria-label="Search indexed items"
              className="w-full rounded-md border border-[#cbd1da] bg-white py-2.5 pl-10 pr-4 text-[14px] text-[#14181f] placeholder:text-[#86909e] focus:border-[#1e40af] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="sort-select" className="sr-only">
              Sort results
            </label>
            <select
              id="sort-select"
              value={sort}
              onChange={(e) => setSort(e.target.value as SortOption)}
              className="rounded-md border border-[#cbd1da] bg-white px-3 py-2.5 text-[13px] font-medium text-[#14181f]"
            >
              <option value="relevance">Sort: Relevance</option>
              <option value="newest">Sort: Newest</option>
              <option value="title">Sort: Title A–Z</option>
              <option value="words">Sort: Word Count</option>
            </select>
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-md border border-[#cbd1da] bg-white px-3 py-2.5 text-[13px] font-medium text-[#14181f] lg:hidden"
            >
              <SlidersHorizontal className="h-4 w-4" />
              Filters
            </button>
          </div>
        </div>

        <p className="mt-2.5 text-[12px] text-[#667080]">
          Query operators: <code className="font-mono text-[#47505e]">title:</code>,{' '}
          <code className="font-mono text-[#47505e]">tag:</code>,{' '}
          <code className="font-mono text-[#47505e]">author:</code>,{' '}
          <code className="font-mono text-[#47505e]">domain:</code>,{' '}
          <code className="font-mono text-[#47505e]">"exact phrase"</code>,{' '}
          <code className="font-mono text-[#47505e]">-exclude</code>
        </p>
      </div>

      {/* Main layout: Facets sidebar + Results stream */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[248px_1fr]">
        <aside className={`${mobileFiltersOpen ? 'block' : 'hidden'} lg:block`}>
          {renderFacetPanel()}
        </aside>

        <section aria-label="Search results" className="min-w-0">
          {/* Result count & active filters summary */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <div className="flex flex-wrap items-center gap-2 text-[#47505e]">
              <span className="font-medium tabular-nums">
                {results.length} {results.length === 1 ? 'result' : 'results'}
              </span>
              {includeTags.map((t) => (
                <button
                  key={`inc-${t}`}
                  type="button"
                  onClick={() => toggleIncludeTag(t)}
                  className="inline-flex items-center gap-1 rounded bg-[#eff4ff] px-2 py-0.5 text-[12px] font-medium text-[#1e40af]"
                >
                  +{t}
                  <X className="h-3 w-3" />
                </button>
              ))}
              {excludeTags.map((t) => (
                <button
                  key={`exc-${t}`}
                  type="button"
                  onClick={() => toggleExcludeTag(t)}
                  className="inline-flex items-center gap-1 rounded bg-[#fef2f2] px-2 py-0.5 text-[12px] font-medium text-[#b91c1c]"
                >
                  −{t}
                  <X className="h-3 w-3" />
                </button>
              ))}
              {authors.map((a) => (
                <button
                  key={`auth-${a}`}
                  type="button"
                  onClick={() => toggleAuthor(a)}
                  className="inline-flex items-center gap-1 rounded bg-[#f1f3f6] px-2 py-0.5 text-[12px] font-medium text-[#14181f]"
                >
                  {a}
                  <X className="h-3 w-3" />
                </button>
              ))}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="ml-1 text-[12px] font-medium text-[#1e40af] hover:underline"
                >
                  Clear all
                </button>
              )}
            </div>
          </div>

          {results.length === 0 ? (
            <div className="rounded-md border border-[#e2e5ea] bg-white px-6 py-16 text-center">
              <p className="text-[16px] font-semibold text-[#14181f]">
                {database.meta.entryCount === 0
                  ? 'Your portable database is empty'
                  : 'No entries match your current query'}
              </p>
              <p className="mt-1.5 text-[14px] text-[#47505e]">
                {database.meta.entryCount === 0
                  ? 'Run a scoped crawl or index local .txt / .html file headers to populate this archive.'
                  : 'Try removing a tag filter, broadening your search phrase, or checking excluded terms.'}
              </p>
              <div className="mt-5 flex items-center justify-center gap-3">
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="rounded-md border border-[#cbd1da] bg-white px-4 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
                  >
                    Reset Filters
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onNavigateCrawler}
                    className="rounded-md bg-[#1e40af] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1e3a8a]"
                  >
                    Go to Crawler
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#e2e5ea] rounded-md border border-[#e2e5ea] bg-white">
              {results.map(({ entry }) => (
                <article
                  key={entry.url}
                  className="px-5 py-5 transition-colors hover:bg-[#fafbfc] sm:px-6"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[17px] font-semibold leading-snug text-[#14181f]">
                        <button
                          type="button"
                          onClick={() => setSelectedEntry(entry)}
                          className="text-left hover:text-[#1e40af] hover:underline underline-offset-2"
                        >
                          {entry.title}
                        </button>
                      </h3>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#667080]">
                        {entry.author && (
                          <>
                            <span className="font-medium text-[#47505e]">{entry.author}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {entry.publishedAt && (
                          <>
                            <span className="font-mono tabular-nums">
                              {entry.publishedAt.slice(0, 10)}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {typeof entry.wordCount === 'number' && (
                          <>
                            <span className="font-mono tabular-nums">
                              {entry.wordCount.toLocaleString()} words
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{formatSourceType(entry.sourceType)}</span>
                        {entry.status && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{entry.status}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <a
                      href={safeHref(entry.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hidden sm:inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[#1e40af] hover:underline whitespace-nowrap"
                    >
                      Open target
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  {entry.description && (
                    <p className="mt-2.5 text-[14px] leading-[1.6] text-[#47505e] max-w-[78ch]">
                      {entry.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[12px] text-[#667080]">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      {entry.tags.map((tag) => {
                        const active = includeTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => toggleIncludeTag(tag)}
                            className={`hover:text-[#1e40af] hover:underline underline-offset-2 ${
                              active ? 'font-semibold text-[#1e40af]' : ''
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                    <a
                      href={safeHref(entry.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex sm:hidden shrink-0 items-center gap-1 text-[12px] font-medium text-[#1e40af] hover:underline whitespace-nowrap"
                    >
                      Open target
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Entry Detail Slide-over Drawer */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#14181f]/30"
          role="dialog"
          aria-modal="true"
          aria-labelledby="entry-drawer-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedEntry(null);
          }}
        >
          <div className="flex h-full w-full max-w-[520px] flex-col border-l border-[#e2e5ea] bg-white shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-[#e2e5ea] px-6 py-5">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-[#667080]">
                  {formatSourceType(selectedEntry.sourceType)}
                  {selectedEntry.status ? ` · ${selectedEntry.status}` : ''}
                </p>
                <h2
                  id="entry-drawer-title"
                  className="mt-1 text-[20px] font-bold leading-tight text-[#14181f]"
                >
                  {selectedEntry.title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close entry details"
                onClick={() => setSelectedEntry(null)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[#47505e] hover:bg-[#f1f3f6]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
              {selectedEntry.description && (
                <div>
                  <h3 className="text-[12px] font-semibold text-[#667080]">Description</h3>
                  <p className="mt-1.5 text-[14px] leading-[1.65] text-[#14181f]">
                    {selectedEntry.description}
                  </p>
                </div>
              )}

              <dl className="divide-y divide-[#e2e5ea] border-y border-[#e2e5ea] text-[13px]">
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#667080]">Target URL</dt>
                  <dd className="min-w-0 truncate font-mono text-[12px] text-[#1e40af]">
                    <a
                      href={safeHref(selectedEntry.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {selectedEntry.url}
                    </a>
                  </dd>
                </div>
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#667080]">Source Page</dt>
                  <dd className="min-w-0 truncate font-mono text-[12px] text-[#47505e]">
                    {selectedEntry.sourceUrl}
                  </dd>
                </div>
                {selectedEntry.author && (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[#667080]">Author</dt>
                    <dd className="font-medium text-[#14181f]">{selectedEntry.author}</dd>
                  </div>
                )}
                {selectedEntry.publishedAt && (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[#667080]">Published</dt>
                    <dd className="font-mono tabular-nums text-[#14181f]">
                      {selectedEntry.publishedAt}
                    </dd>
                  </div>
                )}
                {typeof selectedEntry.wordCount === 'number' && (
                  <div className="flex justify-between gap-4 py-2.5">
                    <dt className="text-[#667080]">Word Count</dt>
                    <dd className="font-mono tabular-nums text-[#14181f]">
                      {selectedEntry.wordCount.toLocaleString()}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-4 py-2.5">
                  <dt className="text-[#667080]">Indexed At</dt>
                  <dd className="font-mono tabular-nums text-[#47505e]">
                    {selectedEntry.updatedAt.slice(0, 19).replace('T', ' ')} UTC
                  </dd>
                </div>
              </dl>

              {selectedEntry.tags.length > 0 && (
                <div>
                  <h3 className="text-[12px] font-semibold text-[#667080]">Tags</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[#47505e]">
                    {selectedEntry.tags.join(' · ')}
                  </p>
                </div>
              )}

              {selectedEntry.extra && Object.keys(selectedEntry.extra).length > 0 && (
                <div>
                  <h3 className="mb-2 text-[12px] font-semibold text-[#667080]">
                    Preserved Header Fields
                  </h3>
                  <dl className="divide-y divide-[#e2e5ea] rounded-md border border-[#e2e5ea] bg-[#f6f7f9] px-3 text-[12px]">
                    {Object.entries(selectedEntry.extra).map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3 py-2">
                        <dt className="font-mono font-medium text-[#47505e]">{k}</dt>
                        <dd className="text-right text-[#14181f]">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[#e2e5ea] bg-[#f6f7f9] px-6 py-4">
              <button
                type="button"
                onClick={() => {
                  onDeleteEntry(selectedEntry.url);
                  setSelectedEntry(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#e2e5ea] bg-white px-3 py-2 text-[13px] font-medium text-[#b91c1c] hover:bg-[#fef2f2]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyUrl(selectedEntry.url)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#cbd1da] bg-white px-3 py-2 text-[13px] font-medium text-[#14181f] hover:bg-[#f1f3f6]"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5 text-[#15803d]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedUrl ? 'Copied' : 'Copy URL'}
                </button>
                <a
                  href={safeHref(selectedEntry.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1e40af] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#1e3a8a]"
                >
                  Open
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

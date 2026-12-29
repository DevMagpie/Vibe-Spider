import { useCallback, useEffect, useState } from 'react';
import type {
  CrawlProfile,
  EntryInput,
  FolioDatabase,
  RelayConfig,
  ViewTab,
} from './types';
import {
  buildDatabase,
  deleteEntryByUrl,
  extractEntries,
  upsertEntries,
} from './db/portableEngine';
import {
  loadPersistedDatabase,
  loadPersistedProfiles,
  savePersistedDatabase,
  savePersistedProfiles,
} from './db/indexedDbStore';
import { createSeedDatabase, DEFAULT_PROFILES } from './data/seedData';
import { DEFAULT_DESKTOP_RELAY_URL } from './crawler/relayClient';
import { TopNav } from './components/TopNav';
import { SearchView } from './components/SearchView';
import { CrawlerView } from './components/CrawlerView';
import { RulesView } from './components/RulesView';
import { DatabaseView } from './components/DatabaseView';
import { DocsView } from './components/DocsView';
import { RelayModal } from './components/RelayModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<ViewTab>('search');
  const [database, setDatabase] = useState<FolioDatabase>(() => createSeedDatabase());
  const [profiles, setProfiles] = useState<CrawlProfile[]>(() => DEFAULT_PROFILES);
  const [activeProfileId, setActiveProfileId] = useState<string>(DEFAULT_PROFILES[0].id);
  const [relayModalOpen, setRelayModalOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  // RelayBrowser credentials live strictly in React memory (never persisted to localStorage)
  const [relayConfig, setRelayConfig] = useState<RelayConfig>({
    mode: 'desktop',
    baseUrl: DEFAULT_DESKTOP_RELAY_URL,
    appId: '',
    apiKey: '',
    connectedApp: null,
  });

  // Load persisted database and profiles from IndexedDB on boot
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [savedDb, savedProfiles] = await Promise.all([
        loadPersistedDatabase(),
        loadPersistedProfiles(),
      ]);
      if (cancelled) return;
      if (savedDb && savedDb.format === 'foliodb' && Array.isArray(savedDb.entries)) {
        setDatabase(savedDb);
      }
      if (savedProfiles && savedProfiles.length > 0) {
        setProfiles(savedProfiles);
        setActiveProfileId(savedProfiles[0].id);
      }
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist database updates back to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    savePersistedDatabase(database);
  }, [database, hydrated]);

  // Persist profile updates back to IndexedDB
  useEffect(() => {
    if (!hydrated) return;
    savePersistedProfiles(profiles);
  }, [profiles, hydrated]);

  // Close Relay modal on Escape
  useEffect(() => {
    if (!relayModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRelayModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [relayModalOpen]);

  const handleEntriesIndexed = useCallback((entries: EntryInput[]) => {
    setDatabase((prev) => upsertEntries(prev, entries));
  }, []);

  const handleDeleteEntry = useCallback((url: string) => {
    setDatabase((prev) => deleteEntryByUrl(prev, url));
  }, []);

  const handleUpdateMeta = useCallback((name: string, description: string) => {
    setDatabase((prev) =>
      buildDatabase(extractEntries(prev), {
        id: prev.meta.id,
        name,
        description,
        createdAt: prev.meta.createdAt,
        profiles: prev.profiles,
      })
    );
  }, []);

  const handleReplaceDatabase = useCallback((next: FolioDatabase) => {
    setDatabase(next);
  }, []);

  const handleResetSample = useCallback(() => {
    setDatabase(createSeedDatabase());
    setProfiles(DEFAULT_PROFILES);
    setActiveProfileId(DEFAULT_PROFILES[0].id);
  }, []);

  const handleUpdateProfile = useCallback((updated: CrawlProfile) => {
    setProfiles((prev) => {
      const next = prev.map((p) => (p.id === updated.id ? updated : p));
      return next;
    });
    setDatabase((prev) => ({
      ...prev,
      profiles: prev.profiles.some((p) => p.id === updated.id)
        ? prev.profiles.map((p) => (p.id === updated.id ? updated : p))
        : [...prev.profiles, updated],
    }));
  }, []);

  const handleCreateProfile = useCallback((created: CrawlProfile) => {
    setProfiles((prev) => [...prev, created]);
    setActiveProfileId(created.id);
  }, []);

  const handleDeleteProfile = useCallback((id: string) => {
    setProfiles((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (remaining.length > 0 && id === activeProfileId) {
        setActiveProfileId(remaining[0].id);
      }
      return remaining.length > 0 ? remaining : prev;
    });
  }, [activeProfileId]);

  const relayConnected = Boolean(relayConfig.appId && relayConfig.apiKey);

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-[#14181f]">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        relayConnected={relayConnected}
        onOpenRelaySetup={() => setRelayModalOpen(true)}
      />

      <main className="pb-16">
        {activeTab === 'search' && (
          <SearchView
            database={database}
            onDeleteEntry={handleDeleteEntry}
            onNavigateCrawler={() => setActiveTab('crawler')}
          />
        )}
        {activeTab === 'crawler' && (
          <CrawlerView
            profiles={profiles}
            activeProfileId={activeProfileId}
            onSelectProfile={setActiveProfileId}
            relayConfig={relayConfig}
            onOpenRelaySetup={() => setRelayModalOpen(true)}
            onEntriesIndexed={handleEntriesIndexed}
            totalEntries={database.meta.entryCount}
            onNavigateSearch={() => setActiveTab('search')}
          />
        )}
        {activeTab === 'rules' && (
          <RulesView
            profiles={profiles}
            activeProfileId={activeProfileId}
            onSelectProfile={setActiveProfileId}
            onUpdateProfile={handleUpdateProfile}
            onCreateProfile={handleCreateProfile}
            onDeleteProfile={handleDeleteProfile}
          />
        )}
        {activeTab === 'database' && (
          <DatabaseView
            database={database}
            onReplaceDatabase={handleReplaceDatabase}
            onUpdateMeta={handleUpdateMeta}
            onDeleteEntry={handleDeleteEntry}
            onResetSample={handleResetSample}
          />
        )}
        {activeTab === 'docs' && <DocsView database={database} />}
      </main>

      <footer className="border-t border-[#e2e5ea] bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-col gap-2 px-4 py-5 text-[12px] text-[#667080] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>
            FolioIndex · Portable search archive format (<code className="font-mono">foliodb v1.0.0</code>)
          </span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('docs')}
              className="hover:text-[#14181f] hover:underline"
            >
              Database Format Specification
            </button>
            <button
              type="button"
              onClick={() => setRelayModalOpen(true)}
              className="hover:text-[#14181f] hover:underline"
            >
              RelayBrowser API
            </button>
          </div>
        </div>
      </footer>

      <RelayModal
        open={relayModalOpen}
        config={relayConfig}
        onChange={setRelayConfig}
        onClose={() => setRelayModalOpen(false)}
      />
    </div>
  );
}

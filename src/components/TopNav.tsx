import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { ViewTab } from '../types';

interface TopNavProps {
  activeTab: ViewTab;
  onSelectTab: (tab: ViewTab) => void;
  relayConnected: boolean;
  onOpenRelaySetup: () => void;
}

const NAV_ITEMS: Array<{ id: ViewTab; label: string }> = [
  { id: 'search', label: 'Search' },
  { id: 'crawler', label: 'Crawler' },
  { id: 'rules', label: 'Rules' },
  { id: 'database', label: 'Database' },
  { id: 'docs', label: 'Format Docs' },
];

export function TopNav({
  activeTab,
  onSelectTab,
  relayConnected,
  onOpenRelaySetup,
}: TopNavProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-30 border-b border-[#e2e5ea] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('search')}
          className="font-display text-[19px] font-bold tracking-[-0.02em] text-[#14181f] whitespace-nowrap shrink-0"
        >
          FolioIndex
        </button>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`relative py-5 text-[14px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-[#1e40af]'
                    : 'text-[#47505e] hover:text-[#14181f]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1e40af]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenRelaySetup}
            className="rounded-md bg-[#1e40af] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[#1e3a8a] whitespace-nowrap shrink-0"
          >
            {relayConnected ? 'Relay Connected' : 'Relay Setup'}
          </button>
          <button
            type="button"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#e2e5ea] text-[#47505e] md:hidden"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#e2e5ea] bg-white px-4 py-2 md:hidden"
        >
          <div className="flex flex-col">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    onSelectTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex h-11 items-center text-left text-[15px] font-medium ${
                    active ? 'text-[#1e40af]' : 'text-[#47505e]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}

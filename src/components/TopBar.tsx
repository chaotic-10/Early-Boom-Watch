import { RefreshCw } from 'lucide-react';

export type DashboardTab = 'watchlist' | 'tracker' | 'study' | 'thresholds';

interface TopBarProps {
  activeTab: DashboardTab;
  onTabChange: (tab: DashboardTab) => void;
  onRefreshScan: () => void;
  scanning: boolean;
}

const NAV_ITEMS: Array<{ id: DashboardTab; label: string }> = [
  { id: 'watchlist', label: 'Early boom watch' },
  { id: 'tracker', label: 'Forward tracker' },
  { id: 'study', label: 'Study mode' },
  { id: 'thresholds', label: 'Thresholds' },
];

export function TopBar({
  activeTab,
  onTabChange,
  onRefreshScan,
  scanning,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-8 px-6 py-3.5">
        <a
          href="#watchlist"
          onClick={(e) => {
            e.preventDefault();
            onTabChange('watchlist');
          }}
          className="font-display text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Early Boom Watch
        </a>

        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-6 overflow-x-auto"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                className={`relative py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700 ${
                  isActive
                    ? 'text-teal-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[15px] h-0.5 bg-teal-700"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onRefreshScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {scanning ? 'Scanning NSE...' : 'Run universe scan'}
          </button>
        </div>
      </div>
    </header>
  );
}

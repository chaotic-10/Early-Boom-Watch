import { useCallback, useEffect, useState } from 'react';
import { EarlyBoomWatchTab } from './components/EarlyBoomWatchTab';
import { ForwardTrackerTab } from './components/ForwardTrackerTab';
import { StudyModeTab } from './components/StudyModeTab';
import { ThresholdsTab } from './components/ThresholdsTab';
import { TopBar, type DashboardTab } from './components/TopBar';
import type {
  BoomWatchStockResult,
  ForwardTrackerEntry,
  UniverseScanResponse,
} from './lib/types';

export default function App() {
  const [activeTab, setActiveTab] = useState<DashboardTab>('watchlist');
  const [scanData, setScanData] = useState<UniverseScanResponse | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const [trackerEntries, setTrackerEntries] = useState<ForwardTrackerEntry[]>([]);
  const [trackerLoading, setTrackerLoading] = useState(false);
  const [trackerError, setTrackerError] = useState<string | null>(null);

  const [researchLoadingSymbol, setResearchLoadingSymbol] = useState<string | null>(null);
  const [researchError, setResearchError] = useState<string | null>(null);

  const loadTracker = useCallback(async () => {
    setTrackerLoading(true);
    setTrackerError(null);
    try {
      const res = await fetch('/api/forward-tracker');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load forward tracker');
      setTrackerEntries(json.entries || []);
    } catch (err) {
      setTrackerError(
        err instanceof Error ? err.message : 'Failed to load forward tracker'
      );
    } finally {
      setTrackerLoading(false);
    }
  }, []);

  const runScan = useCallback(
    async (refresh = false) => {
      setScanning(true);
      setScanError(null);
      try {
        const res = await fetch(`/api/scan${refresh ? '?refresh=1' : ''}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Universe scan failed');
        setScanData(json as UniverseScanResponse);
        loadTracker();
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Universe scan failed');
      } finally {
        setScanning(false);
      }
    },
    [loadTracker]
  );

  useEffect(() => {
    runScan(false);
  }, [runScan]);

  async function handleAddSymbol(symbol: string) {
    const res = await fetch('/api/universe/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Could not add symbol');
    await runScan(true);
  }

  async function handleRunResearch(
    symbol: string,
    companyName: string,
    force = false
  ) {
    setResearchLoadingSymbol(symbol);
    setResearchError(null);
    try {
      const res = await fetch(`/api/research/${encodeURIComponent(symbol)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyName, force }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gemini research failed');

      if (json.updatedStock) {
        const updated = json.updatedStock as BoomWatchStockResult;
        setScanData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            results: prev.results
              .map((r) => (r.symbol === updated.symbol ? updated : r))
              .sort((a, b) => b.boomWatchScore - a.boomWatchScore),
          };
        });
      }
    } catch (err) {
      setResearchError(
        err instanceof Error ? err.message : 'Gemini live research failed'
      );
    } finally {
      setResearchLoadingSymbol(null);
    }
  }

  async function handleDeleteTrackerEntry(id: string) {
    await fetch(`/api/forward-tracker/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    setTrackerEntries((prev) => prev.filter((e) => e.id !== id));
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onTabChange={(tab) => {
          setActiveTab(tab);
          if (tab === 'tracker') loadTracker();
        }}
        onRefreshScan={() => runScan(true)}
        scanning={scanning}
      />

      <main className="mx-auto max-w-[1380px] px-6 py-6">
        {activeTab === 'watchlist' && (
          <EarlyBoomWatchTab
            scanData={scanData}
            loading={scanning}
            error={scanError}
            onAddSymbol={handleAddSymbol}
            onRunResearch={handleRunResearch}
            researchLoadingSymbol={researchLoadingSymbol}
            researchError={researchError}
          />
        )}

        {activeTab === 'tracker' && (
          <ForwardTrackerTab
            entries={trackerEntries}
            loading={trackerLoading}
            error={trackerError}
            onRefresh={loadTracker}
            onDeleteEntry={handleDeleteTrackerEntry}
          />
        )}

        {activeTab === 'study' && <StudyModeTab />}

        {activeTab === 'thresholds' && <ThresholdsTab />}
      </main>
    </div>
  );
}

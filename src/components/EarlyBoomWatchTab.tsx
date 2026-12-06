import { Fragment, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  ACCUMULATION_VOL_RATIO_MIN,
  ALTMAN_Z_DISTRESS_THRESHOLD,
  BASE_MAX_RANGE_PCT,
  BREAKOUT_VOLUME_MULTIPLE,
  MAX_DEBT_TO_EQUITY,
  MAX_MARKET_CAP_CR,
  MAX_PROMOTER_PLEDGE_PCT,
  MIN_AVG_DAILY_TRADED_VALUE_CR,
  MIN_LATEST_Q_YOY_PROFIT_GROWTH,
  MIN_MARKET_CAP_CR,
  MIN_OCF_TO_NET_INCOME,
  MIN_PIOTROSKI_F_SCORE,
  RS_TOP_PERCENTILE,
  UP_DOWN_VOL_RATIO_MIN,
} from '../lib/scannerConstants';
import type { BoomWatchStockResult, UniverseScanResponse } from '../lib/types';

interface EarlyBoomWatchTabProps {
  scanData: UniverseScanResponse | null;
  loading: boolean;
  error: string | null;
  onAddSymbol: (symbol: string) => Promise<void>;
  onRunResearch: (symbol: string, companyName: string, force?: boolean) => Promise<void>;
  researchLoadingSymbol: string | null;
  researchError: string | null;
}

function fmtPct(val: number | null, digits = 1): string {
  if (val == null || !Number.isFinite(val)) return '—';
  const pct = val * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(digits)}%`;
}

function fmtNum(val: number | null, digits = 2, suffix = ''): string {
  if (val == null || !Number.isFinite(val)) return '—';
  return `${val.toFixed(digits)}${suffix}`;
}

function tierColorClass(tier: BoomWatchStockResult['tier']): string {
  switch (tier) {
    case 'High Fit':
      return 'text-emerald-700 font-semibold';
    case 'Developing':
      return 'text-teal-700 font-medium';
    case 'Speculative':
      return 'text-red-700 font-semibold';
    default:
      return 'text-slate-600 font-medium';
  }
}

export function EarlyBoomWatchTab({
  scanData,
  loading,
  error,
  onAddSymbol,
  onRunResearch,
  researchLoadingSymbol,
  researchError,
}: EarlyBoomWatchTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [minScore, setMinScore] = useState(0);
  const [hideSpeculative, setHideSpeculative] = useState(false);
  const [hideExtended, setHideExtended] = useState(false);
  const [onlyWithinCapRange, setOnlyWithinCapRange] = useState(false);
  const [expandedSymbol, setExpandedSymbol] = useState<string | null>(null);
  const [newSymbol, setNewSymbol] = useState('');
  const [addingSymbol, setAddingSymbol] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const results = scanData?.results ?? [];

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return results.filter((item) => {
      if (item.boomWatchScore < minScore) return false;
      if (hideSpeculative && item.tier === 'Speculative') return false;
      if (hideExtended && item.priceVolume.alreadyExtended) return false;
      if (onlyWithinCapRange && item.priceVolume.marketCapPass !== true) return false;
      if (q) {
        const hay = `${item.nseSymbol} ${item.companyName} ${item.sector || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [results, searchQuery, minScore, hideSpeculative, hideExtended, onlyWithinCapRange]);

  const stats = useMemo(() => {
    if (results.length === 0) {
      return { loaded: 0, matching: 0, medianScore: 0, speculative: 0 };
    }
    const sortedScores = [...results]
      .map((r) => r.boomWatchScore)
      .sort((a, b) => a - b);
    const mid = Math.floor(sortedScores.length / 2);
    const medianScore =
      sortedScores.length % 2 === 0
        ? Math.round((sortedScores[mid - 1] + sortedScores[mid]) / 2)
        : sortedScores[mid];
    const speculative = results.filter((r) => r.tier === 'Speculative').length;
    return {
      loaded: results.length,
      matching: filteredResults.length,
      medianScore,
      speculative,
    };
  }, [results, filteredResults]);

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!newSymbol.trim()) return;
    setAddingSymbol(true);
    setAddError(null);
    try {
      await onAddSymbol(newSymbol.trim());
      setNewSymbol('');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add symbol');
    } finally {
      setAddingSymbol(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 border border-slate-200 bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed text-slate-600">
          <strong className="font-semibold text-slate-900">Research watchlist only — not investment advice.</strong>{' '}
          This screen ranks NSE companies against early-stage price, volume, earnings, and balance-sheet criteria.
          High scores do not imply future gains or guarantee performance.
        </p>
        <div className="flex items-center gap-4 shrink-0">
          {scanData?.scannedAt && (
            <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
              Updated {new Date(scanData.scannedAt).toLocaleString()}
              {scanData.niftyLatest ? ` · Nifty ${scanData.niftyLatest.close.toFixed(0)}` : ''}
            </span>
          )}
          <a
            href="/api/download-zip"
            download="early-boom-watch.zip"
            className="text-xs font-medium text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap"
          >
            Download .zip
          </a>
        </div>
      </div>

      {/* 4-column summary KPI strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">Loaded NSE universe</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.loaded}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">Shown after filters</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-teal-700 tabular-nums">
            {stats.matching}
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">Median boom-watch score</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {stats.medianScore} / 100
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-500">Capped speculative</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {stats.speculative}
          </div>
        </div>
      </div>

      {/* Filter & Symbol Controls */}
      <div className="flex flex-col gap-4 border border-slate-200 bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter symbol or sector..."
              className="w-52 rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700">
            <span className="whitespace-nowrap">Min score:</span>
            <input
              type="range"
              min={0}
              max={80}
              step={5}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="w-24 accent-teal-700"
            />
            <span className="w-8 font-mono font-semibold text-slate-900 tabular-nums">
              {minScore}
            </span>
          </label>

          <button
            type="button"
            onClick={() => setHideSpeculative((v) => !v)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              hideSpeculative
                ? 'border-teal-700 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {hideSpeculative ? 'Hiding Speculative' : 'Hide Speculative'}
          </button>

          <button
            type="button"
            onClick={() => setHideExtended((v) => !v)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              hideExtended
                ? 'border-teal-700 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {hideExtended ? 'Hiding Extended' : 'Hide Extended'}
          </button>

          <button
            type="button"
            onClick={() => setOnlyWithinCapRange((v) => !v)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              onlyWithinCapRange
                ? 'border-teal-700 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {onlyWithinCapRange ? '300–5,000 Cr Only' : 'Filter 300–5,000 Cr'}
          </button>
        </div>

        <form onSubmit={handleAddSubmit} className="flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={newSymbol}
            onChange={(e) => setNewSymbol(e.target.value)}
            placeholder="Add NSE ticker (e.g. MAZDOCK)"
            className="w-48 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs uppercase text-slate-900 placeholder:normal-case placeholder:text-slate-400 focus:border-teal-700 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={addingSymbol || !newSymbol.trim()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {addingSymbol ? 'Adding...' : 'Add & Scan'}
          </button>
        </form>
      </div>

      {addError && (
        <div className="border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {addError}
        </div>
      )}

      {error && (
        <div className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {researchError && (
        <div className="border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          Gemini research notice: {researchError}
        </div>
      )}

      {/* Main Ranked Watchlist Table */}
      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="w-10 px-4 py-3 font-medium">#</th>
              <th className="px-4 py-3 font-medium">Stock</th>
              <th className="px-4 py-3 text-right font-medium">Price / 6M</th>
              <th className="px-4 py-3 text-right font-medium">MCap / Liq</th>
              <th className="px-4 py-3 text-right font-medium">Score / Status</th>
              <th className="px-4 py-3 font-medium">Signal Summary</th>
              <th className="w-28 px-4 py-3 text-right font-medium">Links</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading && results.length === 0 ? (
              Array.from({ length: 8 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse">
                  <td className="px-4 py-3.5">
                    <div className="h-3 w-4 bg-slate-200" />
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="h-3.5 w-36 bg-slate-200" />
                    <div className="mt-1.5 h-2.5 w-24 bg-slate-100" />
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="ml-auto h-3.5 w-16 bg-slate-200" />
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="ml-auto h-3.5 w-20 bg-slate-200" />
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="ml-auto h-3.5 w-14 bg-slate-200" />
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="h-3.5 w-48 bg-slate-100" />
                  </td>
                  <td className="px-4 py-3.5" />
                </tr>
              ))
            ) : filteredResults.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-10 text-center text-sm text-slate-500">
                  No stocks matched the current filter thresholds. Lower the minimum score or clear toggles to view all loaded NSE stocks.
                </td>
              </tr>
            ) : (
              filteredResults.map((stock, idx) => {
                const isExpanded = expandedSymbol === stock.symbol;
                const pv = stock.priceVolume;
                const isResearching = researchLoadingSymbol === stock.symbol;

                return (
                  <Fragment key={stock.symbol}>
                    <tr
                      onClick={() =>
                        setExpandedSymbol(isExpanded ? null : stock.symbol)
                      }
                      className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                        isExpanded ? 'bg-slate-50/80' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-slate-500 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          {idx + 1}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {stock.nseSymbol}
                          <span className="ml-2 font-normal text-slate-500">
                            {stock.companyName}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {stock.sector || 'Sector unavailable'}
                          {pv.alreadyExtended && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-medium text-amber-700">
                                Already extended
                              </span>
                            </>
                          )}
                          {pv.baseBreakoutPass && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-medium text-emerald-700">
                                Base breakout ({pv.breakoutDate})
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div className="font-medium text-slate-900">
                          ₹{pv.latestClose.toFixed(2)}
                        </div>
                        <div
                          className={`text-[11px] ${
                            (pv.return6mPct ?? 0) >= 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          {fmtPct(pv.return6mPct)} 6M
                          {pv.rsPercentile != null
                            ? ` · P${pv.rsPercentile.toFixed(0)}`
                            : ''}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div className="text-slate-900">
                          {pv.marketCapCr != null
                            ? `₹${pv.marketCapCr.toFixed(0)} Cr`
                            : '—'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {pv.avgDailyTradedValueCr != null
                            ? `₹${pv.avgDailyTradedValueCr.toFixed(2)} Cr/d`
                            : '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <div className="text-sm font-semibold text-slate-900">
                          {stock.boomWatchScore}
                          <span className="text-xs font-normal text-slate-400">
                            /100
                          </span>
                        </div>
                        <div className={`font-sans text-[11px] ${tierColorClass(stock.tier)}`}>
                          {stock.tier}
                        </div>
                      </td>

                      <td className="px-4 py-3 text-slate-600">
                        <div className="max-w-md truncate">
                          {stock.plainReasons[0]}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          <span>{stock.signalsFired.length} fired</span>
                          <span aria-hidden="true"> · </span>
                          <span>{stock.signalsFailed.length} failed</span>
                          <span aria-hidden="true"> · </span>
                          <span>{stock.missingData.length} missing</span>
                          {stock.pumpWarnings.anyTriggered && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-medium text-red-700">
                                {stock.pumpWarnings.reasons.length} warning
                              </span>
                            </>
                          )}
                        </div>
                      </td>

                      <td
                        className="px-4 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <a
                          href={stock.screenerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap"
                        >
                          Screener.in
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-50/60">
                        <td colSpan={7} className="px-6 py-5">
                          <div className="space-y-6">
                            {/* Rationale & Signal Lists */}
                            <div className="grid gap-6 border-b border-slate-200 pb-5 md:grid-cols-3">
                              <div>
                                <h4 className="text-xs font-semibold text-emerald-800">
                                  Signals Fired ({stock.signalsFired.length})
                                </h4>
                                <ul className="mt-2 space-y-1 text-xs text-slate-700">
                                  {stock.signalsFired.length === 0 ? (
                                    <li className="text-slate-400">None</li>
                                  ) : (
                                    stock.signalsFired.map((s, i) => (
                                      <li key={i}>• {s}</li>
                                    ))
                                  )}
                                </ul>
                              </div>

                              <div>
                                <h4 className="text-xs font-semibold text-slate-800">
                                  Signals Failed ({stock.signalsFailed.length})
                                </h4>
                                <ul className="mt-2 space-y-1 text-xs text-slate-600">
                                  {stock.signalsFailed.length === 0 ? (
                                    <li className="text-slate-400">None</li>
                                  ) : (
                                    stock.signalsFailed.map((s, i) => (
                                      <li key={i}>• {s}</li>
                                    ))
                                  )}
                                </ul>
                              </div>

                              <div>
                                <h4 className="text-xs font-semibold text-amber-800">
                                  Missing Data ({stock.missingData.length})
                                </h4>
                                <ul className="mt-2 space-y-1 text-xs text-slate-600">
                                  {stock.missingData.length === 0 ? (
                                    <li className="text-slate-400">Complete</li>
                                  ) : (
                                    stock.missingData.map((s, i) => (
                                      <li key={i}>• {s}</li>
                                    ))
                                  )}
                                </ul>
                              </div>
                            </div>

                            {/* Quantitative Pillars Grid */}
                            <div className="grid gap-6 border-b border-slate-200 pb-5 md:grid-cols-4">
                              <div>
                                <h4 className="text-xs font-semibold text-slate-900">
                                  A. Price & Volume ({stock.scoreBreakdown.sizeLiquidity + stock.scoreBreakdown.baseBreakout + stock.scoreBreakdown.accumulation + stock.scoreBreakdown.relativeStrength + stock.scoreBreakdown.notExtended}/65)
                                </h4>
                                <dl className="mt-2 space-y-1.5 text-xs">
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Market cap ({MIN_MARKET_CAP_CR}–{MAX_MARKET_CAP_CR} Cr)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {pv.marketCapCr != null ? `₹${pv.marketCapCr.toFixed(0)} Cr` : '—'}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">20d avg value (&gt;= {MIN_AVG_DAILY_TRADED_VALUE_CR} Cr)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {pv.avgDailyTradedValueCr != null ? `₹${pv.avgDailyTradedValueCr.toFixed(2)} Cr` : '—'}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">6M base range (&lt;= {(BASE_MAX_RANGE_PCT * 100).toFixed(0)}%)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {pv.baseRangePct != null ? `${(pv.baseRangePct * 100).toFixed(1)}%` : '—'}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Breakout vol (&gt;= {BREAKOUT_VOLUME_MULTIPLE}x)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtNum(pv.breakoutVolumeMultiple, 2, 'x')}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">20d / 120d vol (&gt;= {ACCUMULATION_VOL_RATIO_MIN}x)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtNum(pv.vol20to120Ratio, 2, 'x')}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">50d up/down vol (&gt;= {UP_DOWN_VOL_RATIO_MIN}x)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtNum(pv.upDownVolRatio50d, 2, 'x')}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">6M RS rank (&gt;= {RS_TOP_PERCENTILE}th)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {pv.rsPercentile != null ? `${pv.rsPercentile.toFixed(0)}th` : '—'}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Above 50d / 200d SMA</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {pv.aboveSma50 ? 'Yes' : 'No'} / {pv.aboveSma200 ? 'Yes' : 'No'}
                                    </dd>
                                  </div>
                                </dl>
                              </div>

                              <div>
                                <h4 className="text-xs font-semibold text-slate-900">
                                  B. Earnings Acceleration ({stock.scoreBreakdown.earningsAccel}/20)
                                </h4>
                                <dl className="mt-2 space-y-1.5 text-xs">
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Latest Qtr</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {stock.earnings.latestQuarterDate || '—'}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Latest YoY Profit (&gt; {(MIN_LATEST_Q_YOY_PROFIT_GROWTH * 100).toFixed(0)}%)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtPct(stock.earnings.latestYoYProfitGrowth)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Prior Q YoY Profit</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtPct(stock.earnings.prevYoYProfitGrowth)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Latest YoY Revenue</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtPct(stock.earnings.latestYoYRevGrowth)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Prior Q YoY Revenue</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtPct(stock.earnings.prevYoYRevGrowth)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Op Margin Expansion</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {stock.earnings.marginExpansionQuarters != null
                                        ? `${stock.earnings.marginExpansionQuarters} Qtrs`
                                        : '—'}
                                    </dd>
                                  </div>
                                </dl>
                              </div>

                              <div>
                                <h4 className="text-xs font-semibold text-slate-900">
                                  C. Safety & Quality ({stock.scoreBreakdown.safetyQuality}/15)
                                </h4>
                                <dl className="mt-2 space-y-1.5 text-xs">
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Debt / Equity (&lt;= {MAX_DEBT_TO_EQUITY})</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtNum(stock.safety.debtToEquity, 2)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">OCF / Profit (&gt;= {(MIN_OCF_TO_NET_INCOME * 100).toFixed(0)}%)</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {fmtPct(stock.safety.ocfToProfitRatio, 0)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Piotroski F (&gt;= {MIN_PIOTROSKI_F_SCORE})</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {stock.safety.piotroskiScore != null
                                        ? `${stock.safety.piotroskiScore}/${stock.safety.piotroskiAvailableCriteria}`
                                        : '—'}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Altman Z (&gt;= {ALTMAN_Z_DISTRESS_THRESHOLD})</dt>
                                    <dd className="font-mono tabular-nums text-slate-900">
                                      {stock.safety.isFinancial
                                        ? 'Skipped (Fin)'
                                        : fmtNum(stock.safety.altmanZScore, 2)}
                                    </dd>
                                  </div>
                                </dl>
                              </div>

                              <div>
                                <h4 className="text-xs font-semibold text-slate-900">
                                  D. Pump-and-Dump Checks
                                </h4>
                                <dl className="mt-2 space-y-1.5 text-xs">
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Upper-circuit proxy streak</dt>
                                    <dd
                                      className={`font-mono tabular-nums ${
                                        stock.pumpWarnings.consecutiveUpperCircuitFlag
                                          ? 'font-semibold text-red-700'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      {pv.consecutiveUpperCircuits} days
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">5-day return</dt>
                                    <dd
                                      className={`font-mono tabular-nums ${
                                        stock.pumpWarnings.fiveDaySpikeNoCatalystFlag
                                          ? 'font-semibold text-red-700'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      {fmtPct(pv.fiveDayReturnPct)}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">ASM / GSM list</dt>
                                    <dd className="font-mono text-slate-900">
                                      {stock.research == null
                                        ? 'Unchecked'
                                        : stock.research.onAsmGsmList === null
                                          ? 'null'
                                          : stock.research.onAsmGsmList
                                            ? 'YES (Flag)'
                                            : 'No'}
                                    </dd>
                                  </div>
                                  <div className="flex justify-between">
                                    <dt className="text-slate-500">Delivery %</dt>
                                    <dd className="font-mono text-slate-900">
                                      {stock.pumpWarnings.deliveryPct != null
                                        ? `${stock.pumpWarnings.deliveryPct.toFixed(1)}%`
                                        : 'null (N/A on Yahoo)'}
                                    </dd>
                                  </div>
                                </dl>
                              </div>
                            </div>

                            {/* Live Gemini Search Research Section */}
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                              <div className="space-y-2">
                                <div className="flex items-center gap-3">
                                  <h4 className="text-xs font-semibold text-slate-900">
                                    Live Research (Gemini with Google Search)
                                  </h4>
                                  {stock.research?.researchedAt && (
                                    <span className="font-mono text-[11px] text-slate-400">
                                      Fetched {new Date(stock.research.researchedAt).toLocaleString()}
                                    </span>
                                  )}
                                </div>

                                {stock.research ? (
                                  <div className="grid gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
                                    <div>
                                      <span className="text-slate-500">Promoter trend: </span>
                                      <span className="font-medium text-slate-900">
                                        {stock.research.promoterHoldingTrend ?? 'null'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-slate-500">Pledging (&lt;= {MAX_PROMOTER_PLEDGE_PCT}%): </span>
                                      <span className="font-mono font-medium text-slate-900">
                                        {stock.research.promoterPledgePct != null
                                          ? `${stock.research.promoterPledgePct}%`
                                          : 'null'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-slate-500">ASM/GSM: </span>
                                      <span className="font-medium text-slate-900">
                                        {stock.research.onAsmGsmList === null
                                          ? 'null'
                                          : stock.research.onAsmGsmList
                                            ? `Yes (${stock.research.asmGsmDetails || 'Listed'})`
                                            : 'Not listed'}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-slate-500">Catalyst: </span>
                                      <span className="font-medium text-slate-900">
                                        {stock.research.catalystSummary ?? 'null'}
                                      </span>
                                    </div>
                                  </div>
                                ) : (
                                  <p className="text-xs text-slate-500">
                                    Run live research to query promoter holding trends, pledging %, ASM/GSM status, and recent catalysts with grounded web sources.
                                  </p>
                                )}

                                {stock.research && stock.research.sources.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px]">
                                    <span className="text-slate-500">Sources:</span>
                                    {stock.research.sources.map((src, i) => (
                                      <a
                                        key={i}
                                        href={src.uri}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-teal-700 hover:underline"
                                      >
                                        <span className="max-w-[200px] truncate">{src.title}</span>
                                        <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                      </a>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <button
                                type="button"
                                disabled={isResearching}
                                onClick={() =>
                                  onRunResearch(
                                    stock.symbol,
                                    stock.companyName,
                                    Boolean(stock.research)
                                  )
                                }
                                className="inline-flex items-center gap-1.5 rounded-md border border-teal-700 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                              >
                                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                {isResearching
                                  ? 'Researching...'
                                  : stock.research
                                    ? 'Refresh research'
                                    : 'Run live research'}
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

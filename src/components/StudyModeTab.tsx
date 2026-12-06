import { useState } from 'react';
import { Play } from 'lucide-react';
import type { StudyModeResponse, StudySnapshot } from '../lib/types';

const PRESET_STUDIES = [
  { symbol: 'CUPID', date: '2023-09-01', label: 'CUPID · 2023-09-01' },
  { symbol: 'SHAKTIPUMP', date: '2023-10-01', label: 'SHAKTIPUMP · 2023-10-01' },
  { symbol: 'GRAVITA', date: '2023-05-01', label: 'GRAVITA · 2023-05-01' },
];

function fmtPct(val: number | null, digits = 1): string {
  if (val == null || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(digits)}%`;
}

function SnapshotCard({ snapshot }: { snapshot: StudySnapshot }) {
  const pv = snapshot.priceVolume;
  return (
    <div className="border border-slate-200 bg-white p-4">
      <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-2.5">
        <div>
          <h4 className="text-xs font-semibold text-slate-900">{snapshot.label}</h4>
          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
            {snapshot.asOfDate}
          </div>
        </div>
        <span
          className={`text-xs font-semibold ${
            snapshot.matchedProfile ? 'text-emerald-700' : 'text-slate-600'
          }`}
        >
          {snapshot.matchedProfile ? 'Profile Matched' : 'Did Not Match'}
        </span>
      </div>

      {snapshot.error ? (
        <p className="mt-3 text-xs text-amber-800">{snapshot.error}</p>
      ) : pv ? (
        <div className="mt-3 space-y-3 text-xs">
          <dl className="space-y-1">
            <div className="flex justify-between">
              <dt className="text-slate-500">Split-adj close</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                ₹{pv.latestClose.toFixed(2)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">Avg traded value</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {pv.avgDailyTradedValueCr != null
                  ? `₹${pv.avgDailyTradedValueCr.toFixed(2)} Cr`
                  : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">6M base range</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {pv.baseRangePct != null ? `${(pv.baseRangePct * 100).toFixed(1)}%` : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">20d/120d vol</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {pv.vol20to120Ratio != null ? `${pv.vol20to120Ratio.toFixed(2)}x` : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500">6M return / RS</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {pv.return6mPct != null ? `${(pv.return6mPct * 100).toFixed(1)}%` : '—'}
                {pv.rsPercentile != null ? ` (P${pv.rsPercentile.toFixed(0)})` : ''}
              </dd>
            </div>
          </dl>

          <div className="border-t border-slate-100 pt-2">
            <div className="font-semibold text-emerald-800">Fired ({snapshot.signalsFired.length})</div>
            <ul className="mt-1 space-y-0.5 text-[11px] text-slate-700">
              {snapshot.signalsFired.map((s, i) => (
                <li key={i}>• {s}</li>
              ))}
            </ul>
          </div>

          {snapshot.signalsFailed.length > 0 && (
            <div className="border-t border-slate-100 pt-2">
              <div className="font-semibold text-slate-700">Failed ({snapshot.signalsFailed.length})</div>
              <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500">
                {snapshot.signalsFailed.map((s, i) => (
                  <li key={i}>• {s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function StudyModeTab() {
  const [symbol, setSymbol] = useState('CUPID');
  const [date, setDate] = useState('2023-09-01');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<StudyModeResponse | null>(null);

  async function executeStudy(sym: string, studyDate: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/study', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: sym, date: studyDate }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Study mode request failed');
      }
      setResult(json as StudyModeResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Study mode failed');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    executeStudy(symbol, date);
  }

  return (
    <div className="space-y-6">
      <div className="border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Historical Study Mode (Price & Volume Only)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Test what a stock looked like 6 months and 3 months before a historical run-up began, and compare the 12-month hit rate of all matching peers against the universe base rate.
            </p>
            <div className="mt-2 font-mono text-[11px] text-slate-500">
              CLI equivalent: python3 momentum_scanner.py --study {symbol.toUpperCase() || 'CUPID'} {date || '2023-09-01'}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                NSE Symbol
              </label>
              <input
                type="text"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="mt-1 w-32 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs uppercase text-slate-900 focus:border-teal-700 focus:outline-none"
                placeholder="CUPID"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Study Date (YYYY-MM-DD)
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-teal-700 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !symbol.trim() || !date}
              className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              {loading ? 'Running study...' : 'Run study'}
            </button>
          </form>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="text-xs text-slate-500">Examples:</span>
          {PRESET_STUDIES.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setSymbol(p.symbol);
                setDate(p.date);
                executeStudy(p.symbol, p.date);
              }}
              className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 hover:bg-slate-100"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* Explicit Methodological Caveats */}
      <div className="border border-amber-200 bg-amber-50/70 px-5 py-4">
        <h3 className="text-xs font-semibold text-amber-950">
          Methodological Limitations (Read Before Interpreting)
        </h3>
        <ul className="mt-2 space-y-1 text-xs text-amber-900">
          <li>
            • <strong>Survivorship bias:</strong> The loaded universe only contains surviving NSE stocks listed today; delisted or failed stocks from the study date are absent.
          </li>
          <li>
            • <strong>Not point-in-time fundamentals:</strong> Yahoo Finance does not provide point-in-time historical quarterly statements or market cap, so Study Mode recomputes <strong>price and volume signals only</strong>.
          </li>
          <li>
            • <strong>No threshold tuning:</strong> One or two examples prove nothing. Threshold constants are fixed and must never be tuned to fit a single past winner.
          </li>
        </ul>
      </div>

      {error && (
        <div className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-6">
          {/* Hit rate vs Base rate & Target 12M Summary */}
          <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 border border-slate-200 bg-white sm:grid-cols-4 sm:divide-y-0">
            <div className="px-5 py-4">
              <div className="text-xs text-slate-500">
                {result.targetSymbol} Next 12M ({result.resolvedAsOfDate})
              </div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {fmtPct(result.targetForward12m.return12mPct)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                Nifty 12M: {fmtPct(result.targetForward12m.nifty12mPct)}
              </div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-slate-500">Other universe matches</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-teal-700 tabular-nums">
                {result.otherMatchesCount} / {result.universeScannedCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Matched same P&amp;V profile
              </div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-slate-500">Profile hit rate (100%+ gain)</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {result.profileHitRate100Pct != null
                  ? `${result.profileHitRate100Pct.toFixed(1)}%`
                  : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                Median 12M: {fmtPct(result.profileMatchMedian12mPct)}
              </div>
            </div>

            <div className="px-5 py-4">
              <div className="text-xs text-slate-500">Universe base rate (100%+ gain)</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {result.universeBaseRate100Pct != null
                  ? `${result.universeBaseRate100Pct.toFixed(1)}%`
                  : '—'}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                Median 12M: {fmtPct(result.universeMedian12mPct)}
              </div>
            </div>
          </div>

          {/* 3 Lookback Snapshots */}
          <div className="grid gap-4 md:grid-cols-3">
            <SnapshotCard snapshot={result.snapshots.minus6m} />
            <SnapshotCard snapshot={result.snapshots.minus3m} />
            <SnapshotCard snapshot={result.snapshots.onDate} />
          </div>

          {/* Matching Peers Table */}
          <div className="border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-xs font-semibold text-slate-900">
                Other Loaded NSE Stocks Matching Same Price &amp; Volume Profile on {result.resolvedAsOfDate}
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-2.5 font-medium">Stock</th>
                    <th className="px-4 py-2.5 text-right font-medium">Price on Date</th>
                    <th className="px-4 py-2.5 text-right font-medium">6M Base Range</th>
                    <th className="px-4 py-2.5 text-right font-medium">20d/120d Vol</th>
                    <th className="px-4 py-2.5 text-right font-medium">6M RS Pct</th>
                    <th className="px-4 py-2.5 text-right font-medium">Next 12M Return</th>
                    <th className="px-4 py-2.5 text-right font-medium">Max 12M High</th>
                    <th className="px-4 py-2.5 text-right font-medium">100%+</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {result.otherMatches.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-8 text-center text-slate-500">
                        Zero other stocks in the loaded universe matched the exact Price &amp; Volume profile on {result.resolvedAsOfDate}.
                      </td>
                    </tr>
                  ) : (
                    result.otherMatches.map((m) => (
                      <tr key={m.symbol} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-medium text-slate-900">
                          {m.nseSymbol}{' '}
                          <span className="font-normal text-slate-500">
                            {m.companyName}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          ₹{m.asOfPrice.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {m.baseRangePct != null
                            ? `${(m.baseRangePct * 100).toFixed(1)}%`
                            : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {m.vol20to120Ratio != null
                            ? `${m.vol20to120Ratio.toFixed(2)}x`
                            : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {m.rsPercentile != null
                            ? `${m.rsPercentile.toFixed(0)}th`
                            : '—'}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            (m.forward12mReturnPct ?? 0) >= 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          {fmtPct(m.forward12mReturnPct)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {fmtPct(m.max12mGainPct)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono">
                          {m.gained100Plus == null
                            ? '—'
                            : m.gained100Plus
                              ? 'Yes'
                              : 'No'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { RefreshCw, Trash2 } from 'lucide-react';
import { FORWARD_HORIZON_DAYS, FORWARD_TRACKER_GROUP } from '../lib/scannerConstants';
import type { ForwardTrackerEntry } from '../lib/types';

interface ForwardTrackerTabProps {
  entries: ForwardTrackerEntry[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onDeleteEntry: (id: string) => Promise<void>;
}

function fmtRet(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val)) return '—';
  return `${val >= 0 ? '+' : ''}${val.toFixed(1)}%`;
}

export function ForwardTrackerTab({
  entries,
  loading,
  error,
  onRefresh,
  onDeleteEntry,
}: ForwardTrackerTabProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Forward-Test Tracker ({FORWARD_TRACKER_GROUP})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Every scanned stock in Early Boom Watch is logged automatically as its own group and measured at 30, 90, 180, and 365 calendar days against Nifty 50 (^NSEI). Research log only — not advice.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh returns
        </button>
      </div>

      {error && (
        <div className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      <div className="overflow-x-auto border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="px-4 py-3 font-medium">Stock / Group</th>
              <th className="px-4 py-3 font-medium">Entry Date</th>
              <th className="px-4 py-3 text-right font-medium">Entry Px / Score</th>
              <th className="px-4 py-3 text-right font-medium">Since Entry vs Nifty</th>
              {FORWARD_HORIZON_DAYS.map((d) => (
                <th key={d} className="px-4 py-3 text-right font-medium">
                  {d}D vs Nifty
                </th>
              ))}
              <th className="w-12 px-3 py-3 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading && entries.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-6 py-8 text-center text-slate-500">
                  Loading forward tracker performance...
                </td>
              </tr>
            ) : entries.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-6 py-10 text-center text-slate-500">
                  No stocks logged yet. Run a universe scan in Early boom watch to populate the forward-test log.
                </td>
              </tr>
            ) : (
              entries.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {entry.nseSymbol}
                      <span className="ml-2 font-normal text-slate-500">
                        {entry.companyName}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {entry.group} · {entry.entryTier}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700 tabular-nums">
                    {entry.entryDate}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    <div className="text-slate-900">₹{entry.entryPrice.toFixed(2)}</div>
                    <div className="text-[11px] text-slate-500">
                      Score {entry.entryScore}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    <div
                      className={
                        (entry.sinceEntryReturnPct ?? 0) >= 0
                          ? 'font-medium text-emerald-700'
                          : 'font-medium text-red-700'
                      }
                    >
                      {fmtRet(entry.sinceEntryReturnPct)}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Nifty {fmtRet(entry.niftySinceEntryPct)}
                    </div>
                  </td>
                  {FORWARD_HORIZON_DAYS.map((days) => {
                    const h = entry.horizons?.find((x) => x.horizonDays === days);
                    if (!h || !h.elapsed) {
                      return (
                        <td
                          key={days}
                          className="px-4 py-3 text-right font-mono text-[11px] text-slate-400 tabular-nums"
                        >
                          Pending
                          <div className="text-[10px]">{h?.targetDate || '—'}</div>
                        </td>
                      );
                    }
                    return (
                      <td
                        key={days}
                        className="px-4 py-3 text-right font-mono tabular-nums"
                      >
                        <div
                          className={
                            (h.stockReturnPct ?? 0) >= 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }
                        >
                          {fmtRet(h.stockReturnPct)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Alpha {fmtRet(h.excessReturnPct)}
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.id)}
                      title="Remove entry"
                      className="inline-flex rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

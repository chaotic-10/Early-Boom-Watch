import fs from 'fs';
import path from 'path';
import {
  BENCHMARK_SYMBOL,
  FORWARD_HORIZON_DAYS,
  FORWARD_TRACKER_GROUP,
} from '../src/lib/scannerConstants.ts';
import type {
  BoomWatchStockResult,
  ForwardHorizonPerformance,
  ForwardTrackerEntry,
  OhlcvBar,
} from '../src/lib/types.ts';
import { fetchYahooChart } from './yahooClient.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const TRACKER_FILE = path.join(DATA_DIR, 'forward_tracker.json');

function ensureTrackerFile(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(TRACKER_FILE)) {
    fs.writeFileSync(TRACKER_FILE, JSON.stringify([], null, 2), 'utf-8');
  }
}

export function loadTrackerEntries(): ForwardTrackerEntry[] {
  ensureTrackerFile();
  try {
    const raw = fs.readFileSync(TRACKER_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ForwardTrackerEntry[]) : [];
  } catch {
    return [];
  }
}

export function saveTrackerEntries(entries: ForwardTrackerEntry[]): void {
  ensureTrackerFile();
  fs.writeFileSync(TRACKER_FILE, JSON.stringify(entries, null, 2), 'utf-8');
}

export function logScanResultsToTracker(
  results: BoomWatchStockResult[],
  niftyLatest: { date: string; close: number } | null
): ForwardTrackerEntry[] {
  const existing = loadTrackerEntries();
  const byKey = new Map(existing.map((e) => [`${e.symbol}:${e.entryDate}`, e]));

  for (const item of results) {
    const entryDate = item.priceVolume.asOfDate;
    const key = `${item.symbol}:${entryDate}`;
    if (!byKey.has(key)) {
      const entry: ForwardTrackerEntry = {
        id: `${item.nseSymbol}-${entryDate}`,
        group: FORWARD_TRACKER_GROUP,
        symbol: item.symbol,
        nseSymbol: item.nseSymbol,
        companyName: item.companyName,
        entryDate,
        entryPrice: item.priceVolume.latestClose,
        entryScore: item.boomWatchScore,
        entryTier: item.tier,
        niftyEntryPrice: niftyLatest?.close ?? null,
      };
      existing.push(entry);
      byKey.set(key, entry);
    }
  }

  saveTrackerEntries(existing);
  return existing;
}

export function removeTrackerEntry(id: string): ForwardTrackerEntry[] {
  const existing = loadTrackerEntries();
  const filtered = existing.filter((e) => e.id !== id);
  saveTrackerEntries(filtered);
  return filtered;
}

function addCalendarDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function findBarOnOrAfter(bars: OhlcvBar[], targetDate: string): OhlcvBar | null {
  for (const b of bars) {
    if (b.date >= targetDate) return b;
  }
  return null;
}

export async function enrichTrackerEntriesWithPerformance(
  entries: ForwardTrackerEntry[]
): Promise<ForwardTrackerEntry[]> {
  if (entries.length === 0) return [];

  const uniqueSymbols = Array.from(new Set(entries.map((e) => e.symbol)));
  const charts = new Map<string, OhlcvBar[]>();

  const niftyPromise = fetchYahooChart(BENCHMARK_SYMBOL, '2y')
    .then((c) => charts.set(BENCHMARK_SYMBOL, c.bars))
    .catch(() => charts.set(BENCHMARK_SYMBOL, []));

  await Promise.all([
    niftyPromise,
    ...uniqueSymbols.map(async (sym) => {
      try {
        const c = await fetchYahooChart(sym, '2y');
        charts.set(sym, c.bars);
      } catch {
        charts.set(sym, []);
      }
    }),
  ]);

  const niftyBars = charts.get(BENCHMARK_SYMBOL) || [];
  const latestNiftyBar = niftyBars.length > 0 ? niftyBars[niftyBars.length - 1] : null;
  const todayIso = new Date().toISOString().slice(0, 10);

  return entries.map((entry) => {
    const stockBars = charts.get(entry.symbol) || [];
    const latestStockBar =
      stockBars.length > 0 ? stockBars[stockBars.length - 1] : null;

    const niftyEntryBar =
      entry.niftyEntryPrice != null
        ? { close: entry.niftyEntryPrice, date: entry.entryDate }
        : findBarOnOrAfter(niftyBars, entry.entryDate);

    const sinceEntryReturnPct =
      latestStockBar && entry.entryPrice > 0
        ? ((latestStockBar.close - entry.entryPrice) / entry.entryPrice) * 100
        : null;

    const niftySinceEntryPct =
      latestNiftyBar && niftyEntryBar && niftyEntryBar.close > 0
        ? ((latestNiftyBar.close - niftyEntryBar.close) / niftyEntryBar.close) * 100
        : null;

    const horizons: ForwardHorizonPerformance[] = FORWARD_HORIZON_DAYS.map(
      (horizonDays) => {
        const targetDate = addCalendarDays(entry.entryDate, horizonDays);
        const elapsed = todayIso >= targetDate;
        if (!elapsed) {
          return {
            horizonDays,
            targetDate,
            elapsed: false,
            stockReturnPct: null,
            niftyReturnPct: null,
            excessReturnPct: null,
            stockPriceAtHorizon: null,
          };
        }

        const stockBar = findBarOnOrAfter(stockBars, targetDate);
        const niftyBar = findBarOnOrAfter(niftyBars, targetDate);

        const stockReturnPct =
          stockBar && entry.entryPrice > 0
            ? ((stockBar.close - entry.entryPrice) / entry.entryPrice) * 100
            : null;
        const niftyReturnPct =
          niftyBar && niftyEntryBar && niftyEntryBar.close > 0
            ? ((niftyBar.close - niftyEntryBar.close) / niftyEntryBar.close) * 100
            : null;
        const excessReturnPct =
          stockReturnPct != null && niftyReturnPct != null
            ? stockReturnPct - niftyReturnPct
            : null;

        return {
          horizonDays,
          targetDate,
          elapsed: true,
          stockReturnPct,
          niftyReturnPct,
          excessReturnPct,
          stockPriceAtHorizon: stockBar?.close ?? null,
        };
      }
    );

    return {
      ...entry,
      latestPrice: latestStockBar?.close ?? null,
      latestDate: latestStockBar?.date ?? null,
      sinceEntryReturnPct,
      niftySinceEntryPct,
      horizons,
    };
  });
}

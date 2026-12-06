import {
  BENCHMARK_SYMBOL,
  RS_WINDOW_TRADING_DAYS,
  STUDY_BIG_WINNER_RETURN,
  STUDY_FORWARD_12M_DAYS,
  STUDY_LOOKBACK_3M_DAYS,
  STUDY_LOOKBACK_6M_DAYS,
} from '../src/lib/scannerConstants.ts';
import type {
  OhlcvBar,
  PriceVolumeSignals,
  StudyModeResponse,
  StudyPeerMatch,
  StudySnapshot,
} from '../src/lib/types.ts';
import {
  computePriceVolumeSignals,
  normalizeNseSymbol,
  stripNseSuffix,
} from './scannerEngine.ts';
import { fetchYahooChart, type YahooChartData } from './yahooClient.ts';

function findBarIndexOnOrBefore(bars: OhlcvBar[], isoDate: string): number {
  let idx = -1;
  for (let i = 0; i < bars.length; i++) {
    if (bars[i].date <= isoDate) idx = i;
    else break;
  }
  return idx;
}

function computePercentileMap(
  universeBars: Map<string, OhlcvBar[]>,
  asOfDate: string
): Map<string, number> {
  const returns: Array<{ symbol: string; ret6m: number }> = [];
  for (const [sym, bars] of universeBars.entries()) {
    const idx = findBarIndexOnOrBefore(bars, asOfDate);
    if (idx > RS_WINDOW_TRADING_DAYS) {
      const startClose = bars[idx - RS_WINDOW_TRADING_DAYS].close;
      const endClose = bars[idx].close;
      if (startClose > 0) {
        returns.push({ symbol: sym, ret6m: endClose / startClose - 1 });
      }
    }
  }
  returns.sort((a, b) => a.ret6m - b.ret6m);
  const pctMap = new Map<string, number>();
  const denom = Math.max(1, returns.length - 1);
  returns.forEach((item, i) => {
    pctMap.set(item.symbol, returns.length === 1 ? 100 : (i / denom) * 100);
  });
  return pctMap;
}

function matchesStudyPriceVolumeProfile(pv: PriceVolumeSignals): boolean {
  return (
    pv.liquidityPass === true &&
    pv.relativeStrengthPass === true &&
    (pv.accumulationPass === true || pv.baseBreakoutPass === true) &&
    !pv.alreadyExtended
  );
}

function summarizeSnapshot(
  label: string,
  bars: OhlcvBar[],
  idx: number,
  rsPctMap: Map<string, number>,
  symbol: string
): StudySnapshot {
  if (idx < 30 || idx >= bars.length) {
    return {
      label,
      asOfDate: idx >= 0 && idx < bars.length ? bars[idx].date : 'Unavailable',
      priceVolume: null,
      signalsFired: [],
      signalsFailed: [],
      missingData: ['Insufficient historical OHLCV bars before this date'],
      matchedProfile: false,
      error: 'Insufficient price history at this lookback date',
    };
  }

  const sliced = bars.slice(0, idx + 1);
  const rsPercentile = rsPctMap.get(symbol) ?? null;
  const pv = computePriceVolumeSignals(sliced, null, rsPercentile);

  const signalsFired: string[] = [];
  const signalsFailed: string[] = [];
  const missingData: string[] = ['Historical market cap & fundamentals omitted (price/volume study only)'];

  if (pv.liquidityPass === true) {
    signalsFired.push(
      `Avg daily traded value ₹${pv.avgDailyTradedValueCr?.toFixed(2)} Cr (>= ₹2 Cr)`
    );
  } else if (pv.liquidityPass === false) {
    signalsFailed.push(
      `Avg daily traded value ₹${pv.avgDailyTradedValueCr?.toFixed(2)} Cr (< ₹2 Cr)`
    );
  } else {
    missingData.push('20-day traded value unavailable');
  }

  if (pv.baseBreakoutPass === true) {
    signalsFired.push(
      `6M base breakout (${(pv.baseRangePct! * 100).toFixed(1)}% range) on ${pv.breakoutVolumeMultiple?.toFixed(1)}x volume`
    );
  } else if (pv.baseTightPass === true) {
    signalsFired.push(
      `Tight 6M base (${(pv.baseRangePct! * 100).toFixed(1)}% <= 35%), no 2x breakout yet`
    );
  } else if (pv.baseRangePct != null) {
    signalsFailed.push(
      `6M range ${(pv.baseRangePct * 100).toFixed(1)}% (> 35% ceiling) or no breakout`
    );
  } else {
    missingData.push('126-day base history unavailable');
  }

  if (pv.volExpansionPass === true) {
    signalsFired.push(`20d/120d vol ratio ${pv.vol20to120Ratio?.toFixed(2)}x (>= 2.0x)`);
  } else if (pv.volExpansionPass === false) {
    signalsFailed.push(`20d/120d vol ratio ${pv.vol20to120Ratio?.toFixed(2)}x (< 2.0x)`);
  } else {
    missingData.push('120-day volume baseline unavailable');
  }

  if (pv.upDownVolPass === true) {
    signalsFired.push(`50d up/down vol ratio ${pv.upDownVolRatio50d?.toFixed(2)}x (>= 1.3x)`);
  } else if (pv.upDownVolPass === false) {
    signalsFailed.push(`50d up/down vol ratio ${pv.upDownVolRatio50d?.toFixed(2)}x (< 1.3x)`);
  } else {
    missingData.push('50-day up/down volume unavailable');
  }

  if (pv.rsTop20Pass === true) {
    signalsFired.push(`6M RS ${pv.rsPercentile?.toFixed(0)}th percentile (top 20%)`);
  } else if (pv.rsTop20Pass === false) {
    signalsFailed.push(`6M RS ${pv.rsPercentile?.toFixed(0)}th percentile (< 80th)`);
  } else {
    missingData.push('6M relative strength unavailable');
  }

  if (pv.aboveSma50 && pv.aboveSma200) {
    signalsFired.push('Above 50d and 200d SMAs');
  } else if (pv.aboveSma50 != null && pv.aboveSma200 != null) {
    signalsFailed.push('Not above both 50d and 200d SMAs');
  } else {
    missingData.push('200-day SMA history incomplete');
  }

  if (pv.alreadyExtended) {
    signalsFailed.push(`Already extended (${pv.extendedReasons.join('; ')})`);
  } else {
    signalsFired.push('Still early (not extended)');
  }

  return {
    label,
    asOfDate: pv.asOfDate,
    priceVolume: pv,
    signalsFired,
    signalsFailed,
    missingData,
    matchedProfile: matchesStudyPriceVolumeProfile(pv),
  };
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function measureForward12m(bars: OhlcvBar[], startIdx: number): {
  endPrice: number | null;
  returnPct: number | null;
  maxGainPct: number | null;
  gained100Plus: boolean | null;
} {
  if (startIdx < 0 || startIdx >= bars.length - 1) {
    return { endPrice: null, returnPct: null, maxGainPct: null, gained100Plus: null };
  }
  const startPrice = bars[startIdx].close;
  const endIdx = Math.min(bars.length - 1, startIdx + STUDY_FORWARD_12M_DAYS);
  // Require at least ~180 trading days forward if we are measuring a 12M window
  if (endIdx - startIdx < 120 || startPrice <= 0) {
    return { endPrice: null, returnPct: null, maxGainPct: null, gained100Plus: null };
  }
  const endPrice = bars[endIdx].close;
  const returnPct = ((endPrice - startPrice) / startPrice) * 100;
  let maxHigh = startPrice;
  for (let i = startIdx + 1; i <= endIdx; i++) {
    if (bars[i].high > maxHigh) maxHigh = bars[i].high;
  }
  const maxGainPct = ((maxHigh - startPrice) / startPrice) * 100;
  return {
    endPrice,
    returnPct,
    maxGainPct,
    gained100Plus: returnPct >= STUDY_BIG_WINNER_RETURN * 100,
  };
}

export async function runStudyMode(
  rawSymbol: string,
  studyDate: string,
  universeSymbols: string[]
): Promise<StudyModeResponse> {
  const targetSymbol = normalizeNseSymbol(rawSymbol);
  if (!targetSymbol) {
    throw new Error('Symbol is required for Study Mode');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(studyDate)) {
    throw new Error('Date must be in YYYY-MM-DD format');
  }

  const allSymbols = Array.from(
    new Set([targetSymbol, ...universeSymbols.map(normalizeNseSymbol)])
  );

  const chartMap = new Map<string, YahooChartData>();
  const barsMap = new Map<string, OhlcvBar[]>();

  const batchSize = 4;
  for (let i = 0; i < allSymbols.length; i += batchSize) {
    const batch = allSymbols.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (sym) => {
        try {
          const chart = await fetchYahooChart(sym, '10y');
          if (chart.bars.length > 0) {
            chartMap.set(sym, chart);
            barsMap.set(sym, chart.bars);
          }
        } catch {
          // Ignore unavailable symbols in historical scan
        }
      })
    );
  }

  let niftyBars: OhlcvBar[] = [];
  try {
    const nifty = await fetchYahooChart(BENCHMARK_SYMBOL, '10y');
    niftyBars = nifty.bars;
  } catch {
    niftyBars = [];
  }

  const targetBars = barsMap.get(targetSymbol);
  if (!targetBars || targetBars.length === 0) {
    throw new Error(`No historical price data found for ${targetSymbol}`);
  }

  const onDateIdx = findBarIndexOnOrBefore(targetBars, studyDate);
  if (onDateIdx < 30) {
    throw new Error(
      `Insufficient historical price data for ${targetSymbol} on or before ${studyDate} (earliest bar: ${targetBars[0].date})`
    );
  }

  const resolvedAsOfDate = targetBars[onDateIdx].date;
  const idxMinus3m = Math.max(0, onDateIdx - STUDY_LOOKBACK_3M_DAYS);
  const idxMinus6m = Math.max(0, onDateIdx - STUDY_LOOKBACK_6M_DAYS);
  const dateMinus3m = targetBars[idxMinus3m].date;
  const dateMinus6m = targetBars[idxMinus6m].date;

  const rsOnDate = computePercentileMap(barsMap, resolvedAsOfDate);
  const rsMinus3m = computePercentileMap(barsMap, dateMinus3m);
  const rsMinus6m = computePercentileMap(barsMap, dateMinus6m);

  const snapMinus6m = summarizeSnapshot(
    '6 months before study date',
    targetBars,
    idxMinus6m,
    rsMinus6m,
    targetSymbol
  );
  const snapMinus3m = summarizeSnapshot(
    '3 months before study date',
    targetBars,
    idxMinus3m,
    rsMinus3m,
    targetSymbol
  );
  const snapOnDate = summarizeSnapshot(
    'On study date',
    targetBars,
    onDateIdx,
    rsOnDate,
    targetSymbol
  );

  const targetFwd = measureForward12m(targetBars, onDateIdx);
  const niftyIdx = findBarIndexOnOrBefore(niftyBars, resolvedAsOfDate);
  const niftyFwd = niftyIdx >= 0 ? measureForward12m(niftyBars, niftyIdx) : null;

  // Scan all other stocks in the loaded universe as of resolvedAsOfDate
  const otherMatches: StudyPeerMatch[] = [];
  const allUniverseReturns12m: number[] = [];
  let universeScannedCount = 0;

  for (const [sym, bars] of barsMap.entries()) {
    const idx = findBarIndexOnOrBefore(bars, resolvedAsOfDate);
    if (idx < 126) continue;
    universeScannedCount++;

    const fwd = measureForward12m(bars, idx);
    if (sym !== targetSymbol && fwd.returnPct != null) {
      allUniverseReturns12m.push(fwd.returnPct);
    }

    if (sym === targetSymbol) continue;

    const sliced = bars.slice(0, idx + 1);
    const pv = computePriceVolumeSignals(sliced, null, rsOnDate.get(sym) ?? null);
    if (matchesStudyPriceVolumeProfile(pv)) {
      const meta = chartMap.get(sym);
      otherMatches.push({
        symbol: sym,
        nseSymbol: stripNseSuffix(sym),
        companyName: meta?.longName || meta?.shortName || stripNseSuffix(sym),
        asOfPrice: pv.latestClose,
        forward12mPrice: fwd.endPrice,
        forward12mReturnPct: fwd.returnPct,
        max12mGainPct: fwd.maxGainPct,
        gained100Plus: fwd.gained100Plus,
        rsPercentile: pv.rsPercentile,
        vol20to120Ratio: pv.vol20to120Ratio,
        baseRangePct: pv.baseRangePct,
      });
    }
  }

  otherMatches.sort(
    (a, b) => (b.forward12mReturnPct ?? -999) - (a.forward12mReturnPct ?? -999)
  );

  const matchReturns = otherMatches
    .map((m) => m.forward12mReturnPct)
    .filter((x): x is number => x != null);
  const match100PlusCount = otherMatches.filter((m) => m.gained100Plus === true).length;
  const profileHitRate100Pct =
    matchReturns.length > 0 ? (match100PlusCount / matchReturns.length) * 100 : null;

  const base100PlusCount = allUniverseReturns12m.filter(
    (r) => r >= STUDY_BIG_WINNER_RETURN * 100
  ).length;
  const universeBaseRate100Pct =
    allUniverseReturns12m.length > 0
      ? (base100PlusCount / allUniverseReturns12m.length) * 100
      : null;

  return {
    targetSymbol,
    studyDate,
    resolvedAsOfDate,
    snapshots: {
      minus6m: snapMinus6m,
      minus3m: snapMinus3m,
      onDate: snapOnDate,
    },
    targetForward12m: {
      startPrice: targetBars[onDateIdx].close,
      endPrice: targetFwd.endPrice,
      return12mPct: targetFwd.returnPct,
      max12mGainPct: targetFwd.maxGainPct,
      gained100Plus: targetFwd.gained100Plus,
      nifty12mPct: niftyFwd?.returnPct ?? null,
    },
    universeScannedCount,
    otherMatchesCount: otherMatches.length,
    otherMatches,
    profileHitRate100Pct,
    profileMatchMedian12mPct: median(matchReturns),
    universeBaseRate100Pct,
    universeMedian12mPct: median(allUniverseReturns12m),
    disclaimers: [
      'Survivorship bias: the loaded universe only contains currently listed NSE symbols and omits companies that delisted, merged, or failed after the study date.',
      'Not point-in-time fundamentals: Yahoo Finance does not provide point-in-time historical quarterly statements or market cap, so Study Mode evaluates price and volume signals only.',
      'No overfitting: one or two historical examples prove nothing. Threshold constants are fixed and must not be tuned to fit a single past winner.',
    ],
  };
}

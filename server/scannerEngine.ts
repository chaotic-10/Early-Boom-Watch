import {
  ACCUMULATION_VOL_RATIO_MIN,
  ALTMAN_Z_DISTRESS_THRESHOLD,
  BASE_MAX_RANGE_PCT,
  BASE_WINDOW_TRADING_DAYS,
  BREAKOUT_LOOKBACK_DAYS,
  BREAKOUT_VOLUME_MULTIPLE,
  CONSECUTIVE_UPPER_CIRCUIT_DAYS,
  EXTENDED_6M_RETURN_MAX,
  EXTENDED_ABOVE_SMA50_MAX,
  FIVE_DAY_SPIKE_DAYS,
  FIVE_DAY_SPIKE_THRESHOLD,
  INR_PER_CRORE,
  LIQUIDITY_AVG_DAYS,
  MAX_DEBT_TO_EQUITY,
  MAX_MARKET_CAP_CR,
  MAX_PROMOTER_PLEDGE_PCT,
  MIN_AVG_DAILY_TRADED_VALUE_CR,
  MIN_LATEST_Q_YOY_PROFIT_GROWTH,
  MIN_MARGIN_EXPANSION_QUARTERS,
  MIN_MARKET_CAP_CR,
  MIN_OCF_TO_NET_INCOME,
  MIN_PIOTROSKI_F_SCORE,
  MIN_SAFE_DELIVERY_PCT,
  RS_TOP_PERCENTILE,
  RS_WINDOW_TRADING_DAYS,
  SCORE_WEIGHT_ACCUMULATION,
  SCORE_WEIGHT_BASE_BREAKOUT,
  SCORE_WEIGHT_EARNINGS_ACCEL,
  SCORE_WEIGHT_NOT_EXTENDED,
  SCORE_WEIGHT_RELATIVE_STRENGTH,
  SCORE_WEIGHT_SAFETY_QUALITY,
  SCORE_WEIGHT_SIZE_LIQUIDITY,
  SMA_FAST_DAYS,
  SMA_SLOW_DAYS,
  SPECULATIVE_TIER,
  UP_DOWN_VOL_RATIO_MIN,
  UP_DOWN_VOL_WINDOW_DAYS,
  UPPER_CIRCUIT_CLOSE_TO_HIGH_MIN,
  UPPER_CIRCUIT_MAX_INTRADAY_RANGE,
  UPPER_CIRCUIT_MIN_DAY_GAIN,
  VOL_LONG_DAYS,
  VOL_SHORT_DAYS,
} from '../src/lib/scannerConstants.ts';
import type {
  BoomWatchStockResult,
  EarningsSignals,
  GeminiResearchResult,
  OhlcvBar,
  PriceVolumeSignals,
  PumpDumpWarnings,
  SafetySignals,
  WatchlistTier,
} from '../src/lib/types.ts';
import type { TimeSeriesPoint, YahooFundamentalsData } from './yahooClient.ts';

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

export function normalizeNseSymbol(raw: string): string {
  const clean = raw.trim().toUpperCase();
  if (!clean) return '';
  if (clean.startsWith('^') || clean.includes('.')) return clean;
  return `${clean}.NS`;
}

export function stripNseSuffix(symbol: string): string {
  return symbol.replace(/\.(NS|BO)$/i, '');
}

export function computePriceVolumeSignals(
  bars: OhlcvBar[],
  marketCapInr: number | null,
  rsPercentile: number | null
): PriceVolumeSignals {
  const n = bars.length;
  const latestBar = bars[n - 1];
  const latestClose = latestBar.close;

  const marketCapCr = marketCapInr != null ? marketCapInr / INR_PER_CRORE : null;
  const marketCapPass =
    marketCapCr != null
      ? marketCapCr >= MIN_MARKET_CAP_CR && marketCapCr <= MAX_MARKET_CAP_CR
      : null;

  // Liquidity: average traded value over LIQUIDITY_AVG_DAYS
  let avgDailyTradedValueCr: number | null = null;
  if (n >= LIQUIDITY_AVG_DAYS) {
    const recent = bars.slice(n - LIQUIDITY_AVG_DAYS);
    const tradedValues = recent.map((b) => b.close * b.volume);
    const avgVal = mean(tradedValues);
    if (avgVal != null) avgDailyTradedValueCr = avgVal / INR_PER_CRORE;
  }
  const liquidityPass =
    avgDailyTradedValueCr != null
      ? avgDailyTradedValueCr >= MIN_AVG_DAILY_TRADED_VALUE_CR
      : null;

  // Base breakout: 126-day tight base <= 35% followed by close > base top on >= 2x 20d avg vol
  let baseRangePct: number | null = null;
  let baseHigh: number | null = null;
  let baseLow: number | null = null;
  let baseTightPass: boolean | null = null;
  let breakoutDate: string | null = null;
  let breakoutVolumeMultiple: number | null = null;
  let baseBreakoutPass: boolean | null = null;

  if (n >= BASE_WINDOW_TRADING_DAYS + BREAKOUT_LOOKBACK_DAYS) {
    let foundBreakout = false;
    for (let offset = 0; offset < BREAKOUT_LOOKBACK_DAYS; offset++) {
      const idx = n - 1 - offset;
      const baseSlice = bars.slice(idx - BASE_WINDOW_TRADING_DAYS, idx);
      const bHigh = Math.max(...baseSlice.map((b) => b.high));
      const bLow = Math.min(...baseSlice.map((b) => b.low));
      const rangePct = bLow > 0 ? (bHigh - bLow) / bLow : 999;

      const volSlice = bars.slice(Math.max(0, idx - VOL_SHORT_DAYS), idx);
      const preAvgVol = mean(volSlice.map((b) => b.volume)) || 0;
      const volMult = preAvgVol > 0 ? bars[idx].volume / preAvgVol : 0;

      if (
        rangePct <= BASE_MAX_RANGE_PCT &&
        bars[idx].close > bHigh &&
        volMult >= BREAKOUT_VOLUME_MULTIPLE
      ) {
        baseRangePct = rangePct;
        baseHigh = bHigh;
        baseLow = bLow;
        baseTightPass = true;
        breakoutDate = bars[idx].date;
        breakoutVolumeMultiple = volMult;
        baseBreakoutPass = true;
        foundBreakout = true;
        break;
      }
    }

    if (!foundBreakout) {
      const baseSlice = bars.slice(n - 1 - BASE_WINDOW_TRADING_DAYS, n - 1);
      baseHigh = Math.max(...baseSlice.map((b) => b.high));
      baseLow = Math.min(...baseSlice.map((b) => b.low));
      baseRangePct = baseLow > 0 ? (baseHigh - baseLow) / baseLow : null;
      baseTightPass = baseRangePct != null ? baseRangePct <= BASE_MAX_RANGE_PCT : null;
      const preAvgVol =
        mean(bars.slice(n - 1 - VOL_SHORT_DAYS, n - 1).map((b) => b.volume)) || 0;
      breakoutVolumeMultiple = preAvgVol > 0 ? latestBar.volume / preAvgVol : null;
      baseBreakoutPass = false;
    }
  }

  // Accumulation: 20d avg vol >= 2x 120d avg vol + 50d up/down vol ratio >= 1.3x
  const vol20dAvg = n >= VOL_SHORT_DAYS ? mean(bars.slice(n - VOL_SHORT_DAYS).map((b) => b.volume)) : null;
  const vol120dAvg = n >= VOL_LONG_DAYS ? mean(bars.slice(n - VOL_LONG_DAYS).map((b) => b.volume)) : null;
  const vol20to120Ratio =
    vol20dAvg != null && vol120dAvg != null && vol120dAvg > 0
      ? vol20dAvg / vol120dAvg
      : null;
  const volExpansionPass =
    vol20to120Ratio != null ? vol20to120Ratio >= ACCUMULATION_VOL_RATIO_MIN : null;

  let upDownVolRatio50d: number | null = null;
  if (n > UP_DOWN_VOL_WINDOW_DAYS) {
    let upVol = 0;
    let downVol = 0;
    for (let i = n - UP_DOWN_VOL_WINDOW_DAYS; i < n; i++) {
      if (bars[i].close > bars[i - 1].close) upVol += bars[i].volume;
      else if (bars[i].close < bars[i - 1].close) downVol += bars[i].volume;
    }
    if (downVol > 0) upDownVolRatio50d = upVol / downVol;
    else if (upVol > 0) upDownVolRatio50d = 99;
  }
  const upDownVolPass =
    upDownVolRatio50d != null ? upDownVolRatio50d >= UP_DOWN_VOL_RATIO_MIN : null;
  const accumulationPass =
    volExpansionPass != null && upDownVolPass != null
      ? volExpansionPass && upDownVolPass
      : null;

  // Relative strength: 6M return top 20% + above 50d & 200d SMAs
  let return6mPct: number | null = null;
  if (n > RS_WINDOW_TRADING_DAYS) {
    const pastClose = bars[n - 1 - RS_WINDOW_TRADING_DAYS].close;
    if (pastClose > 0) return6mPct = latestClose / pastClose - 1;
  }
  const rsTop20Pass =
    rsPercentile != null ? rsPercentile >= RS_TOP_PERCENTILE : null;

  const sma50 = n >= SMA_FAST_DAYS ? mean(bars.slice(n - SMA_FAST_DAYS).map((b) => b.close)) : null;
  const sma200 = n >= SMA_SLOW_DAYS ? mean(bars.slice(n - SMA_SLOW_DAYS).map((b) => b.close)) : null;
  const aboveSma50 = sma50 != null ? latestClose > sma50 : null;
  const aboveSma200 = sma200 != null ? latestClose > sma200 : null;
  const relativeStrengthPass =
    rsTop20Pass != null && aboveSma50 != null && aboveSma200 != null
      ? rsTop20Pass && aboveSma50 && aboveSma200
      : null;

  // Still early: flag "already extended"
  const pctAboveSma50 =
    sma50 != null && sma50 > 0 ? (latestClose - sma50) / sma50 : null;
  const extendedReasons: string[] = [];
  if (return6mPct != null && return6mPct > EXTENDED_6M_RETURN_MAX) {
    extendedReasons.push(
      `Up ${(return6mPct * 100).toFixed(1)}% in 6M (> ${(EXTENDED_6M_RETURN_MAX * 100).toFixed(0)}%)`
    );
  }
  if (pctAboveSma50 != null && pctAboveSma50 > EXTENDED_ABOVE_SMA50_MAX) {
    extendedReasons.push(
      `${(pctAboveSma50 * 100).toFixed(1)}% above 50d SMA (> ${(EXTENDED_ABOVE_SMA50_MAX * 100).toFixed(0)}%)`
    );
  }
  const alreadyExtended = extendedReasons.length > 0;

  // Pump-and-dump technical checks: consecutive upper-circuit proxy days & 5-day rise
  let maxConsecutiveCircuits = 0;
  let currentStreak = 0;
  const circuitLookback = Math.max(1, n - 20);
  for (let i = circuitLookback; i < n; i++) {
    const prev = bars[i - 1];
    const cur = bars[i];
    const dayGain = prev.close > 0 ? (cur.close - prev.close) / prev.close : 0;
    const intradayRange = cur.close > 0 ? (cur.high - cur.low) / cur.close : 1;
    const closeToHigh = cur.high > 0 ? cur.close / cur.high : 0;
    const isCircuitProxy =
      dayGain >= UPPER_CIRCUIT_MIN_DAY_GAIN &&
      intradayRange <= UPPER_CIRCUIT_MAX_INTRADAY_RANGE &&
      closeToHigh >= UPPER_CIRCUIT_CLOSE_TO_HIGH_MIN;
    if (isCircuitProxy) {
      currentStreak++;
      if (currentStreak > maxConsecutiveCircuits) {
        maxConsecutiveCircuits = currentStreak;
      }
    } else {
      currentStreak = 0;
    }
  }

  let fiveDayReturnPct: number | null = null;
  if (n > FIVE_DAY_SPIKE_DAYS) {
    const base5 = bars[n - 1 - FIVE_DAY_SPIKE_DAYS].close;
    if (base5 > 0) fiveDayReturnPct = latestClose / base5 - 1;
  }

  return {
    asOfDate: latestBar.date,
    latestClose,
    marketCapCr,
    marketCapPass,
    avgDailyTradedValueCr,
    liquidityPass,
    baseRangePct,
    baseHigh,
    baseLow,
    baseTightPass,
    breakoutDate,
    breakoutVolumeMultiple,
    baseBreakoutPass,
    vol20dAvg,
    vol120dAvg,
    vol20to120Ratio,
    volExpansionPass,
    upDownVolRatio50d,
    upDownVolPass,
    accumulationPass,
    return6mPct,
    rsPercentile,
    rsTop20Pass,
    sma50,
    sma200,
    aboveSma50,
    aboveSma200,
    relativeStrengthPass,
    pctAboveSma50,
    alreadyExtended,
    extendedReasons,
    consecutiveUpperCircuits: maxConsecutiveCircuits,
    fiveDayReturnPct,
  };
}

function findYearAgoPoint(
  series: TimeSeriesPoint[],
  targetDate: string
): TimeSeriesPoint | null {
  const targetMs = new Date(targetDate).getTime();
  const oneYearMs = 365 * 24 * 3600 * 1000;
  let best: TimeSeriesPoint | null = null;
  let bestDiff = Infinity;
  for (const pt of series) {
    const diff = Math.abs(targetMs - new Date(pt.asOfDate).getTime() - oneYearMs);
    if (diff < 45 * 24 * 3600 * 1000 && diff < bestDiff) {
      best = pt;
      bestDiff = diff;
    }
  }
  return best;
}

export function computeEarningsSignals(fund: YahooFundamentalsData): EarningsSignals {
  const netInc = fund.quarterlyNetIncome;
  const rev = fund.quarterlyRevenue;
  const opInc =
    fund.quarterlyOperatingIncome.length > 0
      ? fund.quarterlyOperatingIncome
      : fund.quarterlyEbit;

  let latestQuarterDate: string | null = null;
  let prevQuarterDate: string | null = null;
  let latestYoYProfitGrowth: number | null = null;
  let prevYoYProfitGrowth: number | null = null;

  if (netInc.length >= 2) {
    const q0 = netInc[netInc.length - 1];
    const q1 = netInc[netInc.length - 2];
    latestQuarterDate = q0.asOfDate;
    prevQuarterDate = q1.asOfDate;

    const q0Prior = findYearAgoPoint(netInc, q0.asOfDate);
    if (q0Prior && q0Prior.value > 0) {
      latestYoYProfitGrowth = (q0.value - q0Prior.value) / Math.abs(q0Prior.value);
    }
    const q1Prior = findYearAgoPoint(netInc, q1.asOfDate);
    if (q1Prior && q1Prior.value > 0) {
      prevYoYProfitGrowth = (q1.value - q1Prior.value) / Math.abs(q1Prior.value);
    }
  }

  const profitGrowthPass =
    latestYoYProfitGrowth != null && prevYoYProfitGrowth != null
      ? latestYoYProfitGrowth > MIN_LATEST_Q_YOY_PROFIT_GROWTH &&
        latestYoYProfitGrowth > prevYoYProfitGrowth
      : null;

  let latestYoYRevGrowth: number | null = null;
  let prevYoYRevGrowth: number | null = null;
  if (rev.length >= 2) {
    const r0 = rev[rev.length - 1];
    const r1 = rev[rev.length - 2];
    const r0Prior = findYearAgoPoint(rev, r0.asOfDate);
    if (r0Prior && r0Prior.value > 0) {
      latestYoYRevGrowth = (r0.value - r0Prior.value) / r0Prior.value;
    }
    const r1Prior = findYearAgoPoint(rev, r1.asOfDate);
    if (r1Prior && r1Prior.value > 0) {
      prevYoYRevGrowth = (r1.value - r1Prior.value) / r1Prior.value;
    }
  }

  const revenueAcceleratingPass =
    latestYoYRevGrowth != null && prevYoYRevGrowth != null
      ? latestYoYRevGrowth > prevYoYRevGrowth
      : null;

  // Operating margin expansion over recent quarters
  const revByDate = new Map(rev.map((r) => [r.asOfDate, r.value]));
  const operatingMarginsRecent: Array<{ date: string; marginPct: number }> = [];
  for (const op of opInc) {
    const rVal = revByDate.get(op.asOfDate);
    if (rVal && rVal > 0) {
      operatingMarginsRecent.push({
        date: op.asOfDate,
        marginPct: (op.value / rVal) * 100,
      });
    }
  }

  let marginExpansionQuarters: number | null = null;
  let marginExpansionPass: boolean | null = null;
  if (operatingMarginsRecent.length >= 3) {
    let streak = 0;
    for (let i = operatingMarginsRecent.length - 1; i >= 1; i--) {
      if (operatingMarginsRecent[i].marginPct > operatingMarginsRecent[i - 1].marginPct) {
        streak++;
      } else {
        break;
      }
    }
    marginExpansionQuarters = streak;
    marginExpansionPass = streak >= MIN_MARGIN_EXPANSION_QUARTERS;
  }

  return {
    latestQuarterDate,
    prevQuarterDate,
    latestYoYProfitGrowth,
    prevYoYProfitGrowth,
    profitGrowthPass,
    latestYoYRevGrowth,
    prevYoYRevGrowth,
    revenueAcceleratingPass,
    marginExpansionQuarters,
    operatingMarginsRecent: operatingMarginsRecent.slice(-5),
    marginExpansionPass,
  };
}

export function computeSafetySignals(
  fund: YahooFundamentalsData,
  marketCapInr: number | null
): SafetySignals {
  const sectorStr = (fund.sector || '').toLowerCase();
  const industryStr = (fund.industry || '').toLowerCase();
  const isFinancial =
    sectorStr.includes('financial') ||
    industryStr.includes('bank') ||
    industryStr.includes('nbfc') ||
    industryStr.includes('insurance') ||
    industryStr.includes('credit');

  // Debt-to-equity
  let debtToEquity: number | null = fund.debtToEquityRatio;
  if (debtToEquity == null && fund.quarterlyTotalDebt.length > 0 && fund.quarterlyEquity.length > 0) {
    const latestDebt = fund.quarterlyTotalDebt[fund.quarterlyTotalDebt.length - 1].value;
    const latestEq = fund.quarterlyEquity[fund.quarterlyEquity.length - 1].value;
    if (latestEq > 0) debtToEquity = latestDebt / latestEq;
  }
  const debtToEquityPass =
    debtToEquity != null ? debtToEquity <= MAX_DEBT_TO_EQUITY : null;

  // OCF >= 60% of Net Income
  let ocf = fund.operatingCashflow;
  let pat = fund.netIncomeTtm;
  if (ocf == null && fund.annualOperatingCashFlow.length > 0) {
    ocf = fund.annualOperatingCashFlow[fund.annualOperatingCashFlow.length - 1].value;
  }
  if (pat == null && fund.annualNetIncome.length > 0) {
    pat = fund.annualNetIncome[fund.annualNetIncome.length - 1].value;
  }
  const ocfToProfitRatio =
    ocf != null && pat != null && pat > 0 ? ocf / pat : null;
  const ocfPass =
    ocfToProfitRatio != null ? ocfToProfitRatio >= MIN_OCF_TO_NET_INCOME : null;

  // Piotroski F-score (up to 9 annual criteria)
  let fScore = 0;
  let fAvailable = 0;
  const ni = fund.annualNetIncome;
  const ocfArr = fund.annualOperatingCashFlow;
  const ta = fund.annualTotalAssets;
  const td = fund.annualTotalDebt;
  const ca = fund.annualCurrentAssets;
  const cl = fund.annualCurrentLiabilities;
  const sh = fund.annualShares;
  const gp = fund.annualGrossProfit;
  const rv = fund.annualRevenue;

  const latestNi = ni.length >= 1 ? ni[ni.length - 1].value : null;
  const prevNi = ni.length >= 2 ? ni[ni.length - 2].value : null;
  const latestOcf = ocfArr.length >= 1 ? ocfArr[ocfArr.length - 1].value : ocf;
  const latestTa = ta.length >= 1 ? ta[ta.length - 1].value : null;
  const prevTa = ta.length >= 2 ? ta[ta.length - 2].value : null;

  if (latestNi != null) {
    fAvailable++;
    if (latestNi > 0) fScore++; // 1. Positive NI
  }
  if (latestOcf != null) {
    fAvailable++;
    if (latestOcf > 0) fScore++; // 2. Positive OCF
  }
  if (latestNi != null && prevNi != null && latestTa && prevTa && latestTa > 0 && prevTa > 0) {
    fAvailable++;
    if (latestNi / latestTa > prevNi / prevTa) fScore++; // 3. Higher ROA
  }
  if (latestOcf != null && latestNi != null) {
    fAvailable++;
    if (latestOcf > latestNi) fScore++; // 4. Accruals (OCF > NI)
  }
  if (td.length >= 2 && latestTa && prevTa && latestTa > 0 && prevTa > 0) {
    fAvailable++;
    if (td[td.length - 1].value / latestTa <= td[td.length - 2].value / prevTa) fScore++; // 5. Lower leverage
  }
  if (ca.length >= 2 && cl.length >= 2 && cl[cl.length - 1].value > 0 && cl[cl.length - 2].value > 0) {
    fAvailable++;
    if (ca[ca.length - 1].value / cl[cl.length - 1].value > ca[ca.length - 2].value / cl[cl.length - 2].value) {
      fScore++; // 6. Higher current ratio
    }
  }
  if (sh.length >= 2) {
    fAvailable++;
    if (sh[sh.length - 1].value <= sh[sh.length - 2].value) fScore++; // 7. No dilution
  }
  if (gp.length >= 2 && rv.length >= 2 && rv[rv.length - 1].value > 0 && rv[rv.length - 2].value > 0) {
    fAvailable++;
    if (gp[gp.length - 1].value / rv[rv.length - 1].value > gp[gp.length - 2].value / rv[rv.length - 2].value) {
      fScore++; // 8. Higher gross margin
    }
  }
  if (rv.length >= 2 && latestTa && prevTa && latestTa > 0 && prevTa > 0) {
    fAvailable++;
    if (rv[rv.length - 1].value / latestTa > rv[rv.length - 2].value / prevTa) fScore++; // 9. Higher asset turnover
  }

  const piotroskiScore = fAvailable >= 5 ? fScore : null;
  const piotroskiPass =
    piotroskiScore != null ? piotroskiScore >= MIN_PIOTROSKI_F_SCORE : null;

  // Altman Z-score (skip for financials)
  let altmanZScore: number | null = null;
  let altmanPass: boolean | null = null;
  let altmanSkippedReason: string | null = null;

  if (isFinancial) {
    altmanSkippedReason = 'Skipped for financial sector companies';
  } else {
    const qTa =
      fund.quarterlyTotalAssets.length > 0
        ? fund.quarterlyTotalAssets[fund.quarterlyTotalAssets.length - 1].value
        : latestTa;
    const qEq =
      fund.quarterlyEquity.length > 0
        ? fund.quarterlyEquity[fund.quarterlyEquity.length - 1].value
        : null;
    const qWc =
      fund.quarterlyWorkingCapital.length > 0
        ? fund.quarterlyWorkingCapital[fund.quarterlyWorkingCapital.length - 1].value
        : fund.quarterlyCurrentAssets.length > 0 && fund.quarterlyCurrentLiabilities.length > 0
          ? fund.quarterlyCurrentAssets[fund.quarterlyCurrentAssets.length - 1].value -
            fund.quarterlyCurrentLiabilities[fund.quarterlyCurrentLiabilities.length - 1].value
          : null;
    const qRe =
      fund.quarterlyRetainedEarnings.length > 0
        ? fund.quarterlyRetainedEarnings[fund.quarterlyRetainedEarnings.length - 1].value
        : null;

    // TTM EBIT and TTM Revenue from last 4 quarters if available, else latest annual
    const ttmEbit =
      fund.quarterlyEbit.length >= 4
        ? fund.quarterlyEbit.slice(-4).reduce((s, p) => s + p.value, 0)
        : fund.quarterlyOperatingIncome.length >= 4
          ? fund.quarterlyOperatingIncome.slice(-4).reduce((s, p) => s + p.value, 0)
          : null;
    const ttmRev =
      fund.quarterlyRevenue.length >= 4
        ? fund.quarterlyRevenue.slice(-4).reduce((s, p) => s + p.value, 0)
        : rv.length > 0
          ? rv[rv.length - 1].value
          : null;

    const totalLiab = qTa != null && qEq != null ? qTa - qEq : null;
    if (
      qTa &&
      qTa > 0 &&
      qWc != null &&
      qRe != null &&
      ttmEbit != null &&
      ttmRev != null &&
      marketCapInr != null &&
      totalLiab != null &&
      totalLiab > 0
    ) {
      const z =
        1.2 * (qWc / qTa) +
        1.4 * (qRe / qTa) +
        3.3 * (ttmEbit / qTa) +
        0.6 * (marketCapInr / totalLiab) +
        1.0 * (ttmRev / qTa);
      altmanZScore = z;
      altmanPass = z >= ALTMAN_Z_DISTRESS_THRESHOLD;
    }
  }

  return {
    sector: fund.sector,
    isFinancial,
    debtToEquity,
    debtToEquityPass,
    ocfToProfitRatio,
    ocfPass,
    piotroskiScore,
    piotroskiAvailableCriteria: fAvailable,
    piotroskiPass,
    altmanZScore,
    altmanPass,
    altmanSkippedReason,
  };
}

export function evaluatePumpWarnings(
  pv: PriceVolumeSignals,
  research: GeminiResearchResult | null,
  deliveryPct: number | null = null
): PumpDumpWarnings {
  const reasons: string[] = [];

  const consecutiveUpperCircuitFlag =
    pv.consecutiveUpperCircuits >= CONSECUTIVE_UPPER_CIRCUIT_DAYS;
  if (consecutiveUpperCircuitFlag) {
    reasons.push(
      `${pv.consecutiveUpperCircuits} consecutive circuit-like days (>= ${(UPPER_CIRCUIT_MIN_DAY_GAIN * 100).toFixed(1)}% gain, tight intraday range)`
    );
  }

  const hasCatalyst =
    research?.catalystCategory != null && research.catalystCategory !== 'none';
  const fiveDaySpikeNoCatalystFlag =
    pv.fiveDayReturnPct != null &&
    pv.fiveDayReturnPct > FIVE_DAY_SPIKE_THRESHOLD &&
    !hasCatalyst;
  if (fiveDaySpikeNoCatalystFlag) {
    reasons.push(
      `Up ${(pv.fiveDayReturnPct! * 100).toFixed(1)}% in ${FIVE_DAY_SPIKE_DAYS} days with no verified catalyst`
    );
  }

  const asmGsmFlag = research?.onAsmGsmList === true;
  if (asmGsmFlag) {
    reasons.push(
      `Listed under NSE ASM/GSM surveillance${research?.asmGsmDetails ? ` (${research.asmGsmDetails})` : ''}`
    );
  }

  const sub300CrMarketCapFlag =
    pv.marketCapCr != null && pv.marketCapCr < MIN_MARKET_CAP_CR;
  if (sub300CrMarketCapFlag) {
    reasons.push(
      `Market cap ₹${pv.marketCapCr!.toFixed(0)} Cr is under ₹${MIN_MARKET_CAP_CR} Cr`
    );
  }

  const lowDeliveryFlag =
    deliveryPct != null ? deliveryPct < MIN_SAFE_DELIVERY_PCT : null;
  if (lowDeliveryFlag) {
    reasons.push(
      `Low delivery ${deliveryPct!.toFixed(1)}% (< ${MIN_SAFE_DELIVERY_PCT}%)`
    );
  }

  return {
    consecutiveUpperCircuitFlag,
    fiveDaySpikeNoCatalystFlag,
    asmGsmFlag,
    sub300CrMarketCapFlag,
    lowDeliveryFlag,
    deliveryPct,
    anyTriggered: reasons.length > 0,
    reasons,
  };
}

export function scoreStock(params: {
  symbol: string;
  companyName: string;
  sector: string | null;
  industry: string | null;
  pv: PriceVolumeSignals;
  earnings: EarningsSignals;
  safety: SafetySignals;
  research: GeminiResearchResult | null;
}): BoomWatchStockResult {
  const { symbol, companyName, sector, industry, pv, earnings, safety, research } =
    params;

  const signalsFired: string[] = [];
  const signalsFailed: string[] = [];
  const missingData: string[] = [];
  const plainReasons: string[] = [];

  // 1. Size & liquidity (12 pts)
  let sizeLiquidity = 0;
  if (pv.marketCapCr == null) missingData.push('Market cap unavailable');
  else if (pv.marketCapPass) {
    sizeLiquidity += SCORE_WEIGHT_SIZE_LIQUIDITY * 0.5;
    signalsFired.push(
      `Market cap ₹${pv.marketCapCr.toFixed(0)} Cr within ₹${MIN_MARKET_CAP_CR}–${MAX_MARKET_CAP_CR} Cr`
    );
  } else {
    signalsFailed.push(
      `Market cap ₹${pv.marketCapCr.toFixed(0)} Cr outside ₹${MIN_MARKET_CAP_CR}–${MAX_MARKET_CAP_CR} Cr`
    );
  }

  if (pv.avgDailyTradedValueCr == null) missingData.push('20-day traded value unavailable');
  else if (pv.liquidityPass) {
    sizeLiquidity += SCORE_WEIGHT_SIZE_LIQUIDITY * 0.5;
    signalsFired.push(
      `Avg daily liquidity ₹${pv.avgDailyTradedValueCr.toFixed(2)} Cr (>= ₹${MIN_AVG_DAILY_TRADED_VALUE_CR} Cr)`
    );
  } else {
    signalsFailed.push(
      `Avg daily liquidity ₹${pv.avgDailyTradedValueCr.toFixed(2)} Cr (< ₹${MIN_AVG_DAILY_TRADED_VALUE_CR} Cr)`
    );
  }

  // 2. Base breakout (18 pts)
  let baseBreakout = 0;
  if (pv.baseRangePct == null) {
    missingData.push('6-month price history insufficient for base check');
  } else if (pv.baseBreakoutPass) {
    baseBreakout = SCORE_WEIGHT_BASE_BREAKOUT;
    signalsFired.push(
      `6M base breakout (${(pv.baseRangePct * 100).toFixed(1)}% range) on ${pv.breakoutVolumeMultiple?.toFixed(1)}x 20d avg volume`
    );
    plainReasons.push(
      `Broke out of a tight ${(pv.baseRangePct * 100).toFixed(1)}% 6-month range on ${pv.breakoutVolumeMultiple?.toFixed(1)}x volume (${pv.breakoutDate}).`
    );
  } else {
    if (pv.baseTightPass) {
      baseBreakout = Math.round(SCORE_WEIGHT_BASE_BREAKOUT * 0.4);
      signalsFired.push(
        `Tight 6M base (${(pv.baseRangePct * 100).toFixed(1)}% <= 35%), awaiting 2x breakout close`
      );
      plainReasons.push(
        `Trading inside a tight ${(pv.baseRangePct * 100).toFixed(1)}% 6-month base; breakout volume trigger not yet met.`
      );
    } else {
      signalsFailed.push(
        `6M range ${(pv.baseRangePct * 100).toFixed(1)}% (> 35% base ceiling) or no breakout`
      );
    }
  }

  // 3. Accumulation (15 pts)
  let accumulation = 0;
  if (pv.vol20to120Ratio == null) missingData.push('120-day volume baseline unavailable');
  else if (pv.volExpansionPass) {
    accumulation += Math.round(SCORE_WEIGHT_ACCUMULATION * 0.53);
    signalsFired.push(
      `20d/120d volume ratio ${pv.vol20to120Ratio.toFixed(2)}x (>= ${ACCUMULATION_VOL_RATIO_MIN}x)`
    );
  } else {
    signalsFailed.push(
      `20d/120d volume ratio ${pv.vol20to120Ratio.toFixed(2)}x (< ${ACCUMULATION_VOL_RATIO_MIN}x)`
    );
  }

  if (pv.upDownVolRatio50d == null) missingData.push('50-day up/down volume ratio unavailable');
  else if (pv.upDownVolPass) {
    accumulation += Math.round(SCORE_WEIGHT_ACCUMULATION * 0.47);
    signalsFired.push(
      `50d up/down volume ratio ${pv.upDownVolRatio50d.toFixed(2)}x (>= ${UP_DOWN_VOL_RATIO_MIN}x)`
    );
  } else {
    signalsFailed.push(
      `50d up/down volume ratio ${pv.upDownVolRatio50d.toFixed(2)}x (< ${UP_DOWN_VOL_RATIO_MIN}x)`
    );
  }

  // 4. Relative strength (15 pts)
  let relativeStrength = 0;
  if (pv.rsPercentile == null) missingData.push('6-month return percentile unavailable');
  else if (pv.rsTop20Pass) {
    relativeStrength += Math.round(SCORE_WEIGHT_RELATIVE_STRENGTH * 0.6);
    signalsFired.push(
      `6M relative strength at ${pv.rsPercentile.toFixed(0)}th percentile (top 20% of universe)`
    );
  } else {
    signalsFailed.push(
      `6M relative strength at ${pv.rsPercentile.toFixed(0)}th percentile (< 80th percentile)`
    );
  }

  if (pv.aboveSma50 == null || pv.aboveSma200 == null) {
    missingData.push('50-day or 200-day SMA history incomplete');
  } else if (pv.aboveSma50 && pv.aboveSma200) {
    relativeStrength += Math.round(SCORE_WEIGHT_RELATIVE_STRENGTH * 0.4);
    signalsFired.push('Price above both 50-day and 200-day moving averages');
  } else {
    signalsFailed.push(
      `Below ${!pv.aboveSma50 && !pv.aboveSma200 ? '50d & 200d' : !pv.aboveSma50 ? '50d' : '200d'} moving average`
    );
  }

  // 5. Still early (5 pts)
  let notExtended = 0;
  if (!pv.alreadyExtended) {
    notExtended = SCORE_WEIGHT_NOT_EXTENDED;
    signalsFired.push('Still early: within 100% 6M gain and 40% above 50d SMA');
  } else {
    signalsFailed.push(`Already extended (${pv.extendedReasons.join('; ')})`);
    plainReasons.push(`Flagged as already extended: ${pv.extendedReasons.join('; ')}.`);
  }

  // 6. Earnings acceleration (20 pts)
  let earningsAccel = 0;
  if (earnings.latestYoYProfitGrowth == null || earnings.prevYoYProfitGrowth == null) {
    missingData.push(
      earnings.latestYoYProfitGrowth != null
        ? 'Prior quarter YoY profit growth unavailable (limited quarterly history)'
        : 'Quarterly profit YoY comparison unavailable'
    );
    if (
      earnings.latestYoYProfitGrowth != null &&
      earnings.latestYoYProfitGrowth > MIN_LATEST_Q_YOY_PROFIT_GROWTH
    ) {
      earningsAccel += 4;
      signalsFired.push(
        `Latest quarter YoY profit +${(earnings.latestYoYProfitGrowth * 100).toFixed(1)}% (> 25%, prior Q YoY missing)`
      );
    }
  } else if (earnings.profitGrowthPass) {
    earningsAccel += 8;
    signalsFired.push(
      `Profit accelerating: ${(earnings.latestYoYProfitGrowth * 100).toFixed(1)}% YoY vs ${(earnings.prevYoYProfitGrowth * 100).toFixed(1)}% prior Q`
    );
  } else {
    signalsFailed.push(
      `Profit YoY ${(earnings.latestYoYProfitGrowth * 100).toFixed(1)}% vs ${(earnings.prevYoYProfitGrowth * 100).toFixed(1)}% prior Q`
    );
  }

  if (earnings.latestYoYRevGrowth == null || earnings.prevYoYRevGrowth == null) {
    missingData.push('Two-quarter YoY revenue growth comparison unavailable');
  } else if (earnings.revenueAcceleratingPass) {
    earningsAccel += 6;
    signalsFired.push(
      `Revenue accelerating: ${(earnings.latestYoYRevGrowth * 100).toFixed(1)}% YoY vs ${(earnings.prevYoYRevGrowth * 100).toFixed(1)}% prior Q`
    );
  } else {
    signalsFailed.push(
      `Revenue YoY ${(earnings.latestYoYRevGrowth * 100).toFixed(1)}% vs ${(earnings.prevYoYRevGrowth * 100).toFixed(1)}% prior Q`
    );
  }

  if (earnings.marginExpansionPass == null) {
    missingData.push('Operating margin multi-quarter history unavailable');
  } else if (earnings.marginExpansionPass) {
    earningsAccel += 6;
    signalsFired.push(
      `Operating margin expanded for ${earnings.marginExpansionQuarters} consecutive quarters`
    );
  } else {
    signalsFailed.push(
      `Operating margin expanded ${earnings.marginExpansionQuarters} quarters (< ${MIN_MARGIN_EXPANSION_QUARTERS} required)`
    );
  }

  // 7. Safety & quality (15 pts)
  let safetyQuality = 0;
  if (safety.debtToEquity == null) missingData.push('Debt-to-equity unavailable');
  else if (safety.debtToEquityPass) {
    safetyQuality += 4;
    signalsFired.push(`Debt-to-equity ${safety.debtToEquity.toFixed(2)} (<= ${MAX_DEBT_TO_EQUITY})`);
  } else {
    signalsFailed.push(`Debt-to-equity ${safety.debtToEquity.toFixed(2)} (> ${MAX_DEBT_TO_EQUITY})`);
  }

  if (safety.ocfToProfitRatio == null) missingData.push('Operating cash flow / profit ratio unavailable');
  else if (safety.ocfPass) {
    safetyQuality += 4;
    signalsFired.push(
      `OCF is ${(safety.ocfToProfitRatio * 100).toFixed(0)}% of net profit (>= 60%)`
    );
  } else {
    signalsFailed.push(
      `OCF is ${(safety.ocfToProfitRatio * 100).toFixed(0)}% of net profit (< 60%)`
    );
  }

  if (safety.piotroskiScore == null) {
    missingData.push(`Piotroski F-score incomplete (${safety.piotroskiAvailableCriteria}/9 criteria)`);
  } else if (safety.piotroskiPass) {
    safetyQuality += 4;
    signalsFired.push(
      `Piotroski F-score ${safety.piotroskiScore}/${safety.piotroskiAvailableCriteria} (>= ${MIN_PIOTROSKI_F_SCORE})`
    );
  } else {
    signalsFailed.push(
      `Piotroski F-score ${safety.piotroskiScore}/${safety.piotroskiAvailableCriteria} (< ${MIN_PIOTROSKI_F_SCORE})`
    );
  }

  if (safety.isFinancial) {
    safetyQuality += 3;
    signalsFired.push('Altman Z-score skipped (financial sector)');
  } else if (safety.altmanZScore == null) {
    missingData.push('Altman Z-score inputs incomplete');
  } else if (safety.altmanPass) {
    safetyQuality += 3;
    signalsFired.push(
      `Altman Z-score ${safety.altmanZScore.toFixed(2)} (above ${ALTMAN_Z_DISTRESS_THRESHOLD} distress zone)`
    );
  } else {
    signalsFailed.push(
      `Altman Z-score ${safety.altmanZScore.toFixed(2)} (< ${ALTMAN_Z_DISTRESS_THRESHOLD} distress zone)`
    );
  }

  if (research) {
    if (research.promoterPledgePct != null) {
      if (research.promoterPledgePct <= MAX_PROMOTER_PLEDGE_PCT) {
        signalsFired.push(
          `Promoter pledging ${research.promoterPledgePct.toFixed(1)}% (<= ${MAX_PROMOTER_PLEDGE_PCT}%)`
        );
      } else {
        signalsFailed.push(
          `Promoter pledging ${research.promoterPledgePct.toFixed(1)}% (> ${MAX_PROMOTER_PLEDGE_PCT}%)`
        );
      }
    }
    if (research.catalystSummary && research.catalystCategory && research.catalystCategory !== 'none') {
      signalsFired.push(`Catalyst noted: ${research.catalystSummary}`);
    }
  } else {
    missingData.push('Live Gemini Search check (pledging, ASM/GSM, catalyst) not yet run');
  }

  const pumpWarnings = evaluatePumpWarnings(pv, research, null);

  const rawScoreBeforeCap = Math.min(
    100,
    Math.round(
      sizeLiquidity +
        baseBreakout +
        accumulation +
        relativeStrength +
        notExtended +
        earningsAccel +
        safetyQuality
    )
  );

  const cappedSpeculative = pumpWarnings.anyTriggered;
  const boomWatchScore = rawScoreBeforeCap;
  let tier: WatchlistTier;
  if (cappedSpeculative) {
    tier = SPECULATIVE_TIER;
    plainReasons.unshift(`Capped at Speculative: ${pumpWarnings.reasons.join('; ')}.`);
  } else if (boomWatchScore >= 65) {
    tier = 'High Fit';
  } else if (boomWatchScore >= 42) {
    tier = 'Developing';
  } else {
    tier = 'Partial';
  }

  if (plainReasons.length === 0) {
    plainReasons.push(
      `Scored ${boomWatchScore}/100 with ${signalsFired.length} criteria passed, ${signalsFailed.length} failed, and ${missingData.length} missing fields.`
    );
  }

  const nseSymbol = stripNseSuffix(symbol);

  return {
    symbol,
    nseSymbol,
    companyName,
    sector,
    industry,
    screenerUrl: `https://www.screener.in/company/${encodeURIComponent(nseSymbol)}/`,
    boomWatchScore,
    rawScoreBeforeCap,
    tier,
    cappedSpeculative,
    signalsFired,
    signalsFailed,
    missingData,
    plainReasons,
    priceVolume: pv,
    earnings,
    safety,
    pumpWarnings,
    research,
    scoreBreakdown: {
      sizeLiquidity: Math.round(sizeLiquidity),
      baseBreakout: Math.round(baseBreakout),
      accumulation: Math.round(accumulation),
      relativeStrength: Math.round(relativeStrength),
      notExtended: Math.round(notExtended),
      earningsAccel: Math.round(earningsAccel),
      safetyQuality: Math.round(safetyQuality),
    },
  };
}

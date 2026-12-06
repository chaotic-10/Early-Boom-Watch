export interface OhlcvBar {
  date: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PriceVolumeSignals {
  asOfDate: string;
  latestClose: number;
  marketCapCr: number | null;
  marketCapPass: boolean | null;
  avgDailyTradedValueCr: number | null;
  liquidityPass: boolean | null;
  baseRangePct: number | null;
  baseHigh: number | null;
  baseLow: number | null;
  baseTightPass: boolean | null;
  breakoutDate: string | null;
  breakoutVolumeMultiple: number | null;
  baseBreakoutPass: boolean | null;
  vol20dAvg: number | null;
  vol120dAvg: number | null;
  vol20to120Ratio: number | null;
  volExpansionPass: boolean | null;
  upDownVolRatio50d: number | null;
  upDownVolPass: boolean | null;
  accumulationPass: boolean | null;
  return6mPct: number | null;
  rsPercentile: number | null;
  rsTop20Pass: boolean | null;
  sma50: number | null;
  sma200: number | null;
  aboveSma50: boolean | null;
  aboveSma200: boolean | null;
  relativeStrengthPass: boolean | null;
  pctAboveSma50: number | null;
  alreadyExtended: boolean;
  extendedReasons: string[];
  consecutiveUpperCircuits: number;
  fiveDayReturnPct: number | null;
}

export interface EarningsSignals {
  latestQuarterDate: string | null;
  prevQuarterDate: string | null;
  latestYoYProfitGrowth: number | null;
  prevYoYProfitGrowth: number | null;
  profitGrowthPass: boolean | null;
  latestYoYRevGrowth: number | null;
  prevYoYRevGrowth: number | null;
  revenueAcceleratingPass: boolean | null;
  marginExpansionQuarters: number | null;
  operatingMarginsRecent: Array<{ date: string; marginPct: number }>;
  marginExpansionPass: boolean | null;
}

export interface SafetySignals {
  sector: string | null;
  isFinancial: boolean;
  debtToEquity: number | null;
  debtToEquityPass: boolean | null;
  ocfToProfitRatio: number | null;
  ocfPass: boolean | null;
  piotroskiScore: number | null;
  piotroskiAvailableCriteria: number;
  piotroskiPass: boolean | null;
  altmanZScore: number | null;
  altmanPass: boolean | null; // null if missing or skipped for financials
  altmanSkippedReason: string | null;
}

export interface GeminiResearchResult {
  symbol: string;
  companyName: string;
  researchedAt: string;
  promoterHoldingTrend: string | null;
  promoterPledgePct: number | null;
  pledgeWithinLimit: boolean | null;
  onAsmGsmList: boolean | null;
  asmGsmDetails: string | null;
  catalystSummary: string | null;
  catalystCategory: 'order_win' | 'capacity_expansion' | 'export_contract' | 'regulatory' | 'none' | null;
  sources: Array<{ title: string; uri: string }>;
  error?: string;
}

export interface PumpDumpWarnings {
  consecutiveUpperCircuitFlag: boolean;
  fiveDaySpikeNoCatalystFlag: boolean;
  asmGsmFlag: boolean;
  sub300CrMarketCapFlag: boolean;
  lowDeliveryFlag: boolean | null;
  deliveryPct: number | null;
  anyTriggered: boolean;
  reasons: string[];
}

export type WatchlistTier = 'High Fit' | 'Developing' | 'Partial' | 'Speculative';

export interface BoomWatchStockResult {
  symbol: string;
  nseSymbol: string;
  companyName: string;
  sector: string | null;
  industry: string | null;
  screenerUrl: string;
  boomWatchScore: number;
  rawScoreBeforeCap: number;
  tier: WatchlistTier;
  cappedSpeculative: boolean;
  signalsFired: string[];
  signalsFailed: string[];
  missingData: string[];
  plainReasons: string[];
  priceVolume: PriceVolumeSignals;
  earnings: EarningsSignals;
  safety: SafetySignals;
  pumpWarnings: PumpDumpWarnings;
  research: GeminiResearchResult | null;
  scoreBreakdown: {
    sizeLiquidity: number;
    baseBreakout: number;
    accumulation: number;
    relativeStrength: number;
    notExtended: number;
    earningsAccel: number;
    safetyQuality: number;
  };
}

export interface UniverseScanResponse {
  scannedAt: string;
  universeCount: number;
  results: BoomWatchStockResult[];
  failedSymbols: Array<{ symbol: string; error: string }>;
  niftyLatest: { date: string; close: number } | null;
}

export interface ForwardHorizonPerformance {
  horizonDays: number;
  targetDate: string;
  elapsed: boolean;
  stockReturnPct: number | null;
  niftyReturnPct: number | null;
  excessReturnPct: number | null;
  stockPriceAtHorizon: number | null;
}

export interface ForwardTrackerEntry {
  id: string;
  group: 'early_boom_watch';
  symbol: string;
  nseSymbol: string;
  companyName: string;
  entryDate: string;
  entryPrice: number;
  entryScore: number;
  entryTier: WatchlistTier;
  niftyEntryPrice: number | null;
  latestPrice?: number | null;
  latestDate?: string | null;
  sinceEntryReturnPct?: number | null;
  niftySinceEntryPct?: number | null;
  horizons?: ForwardHorizonPerformance[];
}

export interface StudySnapshot {
  label: string;
  asOfDate: string;
  priceVolume: PriceVolumeSignals | null;
  signalsFired: string[];
  signalsFailed: string[];
  missingData: string[];
  matchedProfile: boolean;
  error?: string;
}

export interface StudyPeerMatch {
  symbol: string;
  nseSymbol: string;
  companyName: string;
  asOfPrice: number;
  forward12mPrice: number | null;
  forward12mReturnPct: number | null;
  max12mGainPct: number | null;
  gained100Plus: boolean | null;
  rsPercentile: number | null;
  vol20to120Ratio: number | null;
  baseRangePct: number | null;
}

export interface StudyModeResponse {
  targetSymbol: string;
  studyDate: string;
  resolvedAsOfDate: string;
  snapshots: {
    minus6m: StudySnapshot;
    minus3m: StudySnapshot;
    onDate: StudySnapshot;
  };
  targetForward12m: {
    startPrice: number | null;
    endPrice: number | null;
    return12mPct: number | null;
    max12mGainPct: number | null;
    gained100Plus: boolean | null;
    nifty12mPct: number | null;
  };
  universeScannedCount: number;
  otherMatchesCount: number;
  otherMatches: StudyPeerMatch[];
  profileHitRate100Pct: number | null;
  profileMatchMedian12mPct: number | null;
  universeBaseRate100Pct: number | null;
  universeMedian12mPct: number | null;
  disclaimers: string[];
}

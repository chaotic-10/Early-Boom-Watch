import type { OhlcvBar } from '../src/lib/types.ts';

const YAHOO_USER_AGENT = 'Mozilla/5.0';

interface YahooAuthState {
  cookie: string;
  crumb: string;
  fetchedAt: number;
}

let cachedAuth: YahooAuthState | null = null;
let pendingAuthPromise: Promise<YahooAuthState | null> | null = null;
const AUTH_TTL_MS = 20 * 60 * 1000;

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const chartCache = new Map<string, CacheEntry<YahooChartData>>();
const fundamentalsCache = new Map<string, CacheEntry<YahooFundamentalsData>>();
const CACHE_TTL_MS = 15 * 60 * 1000;

export interface YahooChartData {
  symbol: string;
  currency: string | null;
  longName: string | null;
  shortName: string | null;
  regularMarketPrice: number | null;
  bars: OhlcvBar[];
}

export interface TimeSeriesPoint {
  asOfDate: string;
  value: number;
}

export interface YahooFundamentalsData {
  symbol: string;
  companyName: string | null;
  sector: string | null;
  industry: string | null;
  marketCap: number | null;
  sharesOutstanding: number | null;
  debtToEquityRatio: number | null;
  operatingCashflow: number | null;
  netIncomeTtm: number | null;
  quarterlyRevenue: TimeSeriesPoint[];
  quarterlyNetIncome: TimeSeriesPoint[];
  quarterlyOperatingIncome: TimeSeriesPoint[];
  quarterlyEbit: TimeSeriesPoint[];
  quarterlyTotalDebt: TimeSeriesPoint[];
  quarterlyEquity: TimeSeriesPoint[];
  quarterlyTotalAssets: TimeSeriesPoint[];
  quarterlyCurrentAssets: TimeSeriesPoint[];
  quarterlyCurrentLiabilities: TimeSeriesPoint[];
  quarterlyRetainedEarnings: TimeSeriesPoint[];
  quarterlyWorkingCapital: TimeSeriesPoint[];
  annualRevenue: TimeSeriesPoint[];
  annualGrossProfit: TimeSeriesPoint[];
  annualNetIncome: TimeSeriesPoint[];
  annualOperatingCashFlow: TimeSeriesPoint[];
  annualTotalAssets: TimeSeriesPoint[];
  annualCurrentAssets: TimeSeriesPoint[];
  annualCurrentLiabilities: TimeSeriesPoint[];
  annualTotalDebt: TimeSeriesPoint[];
  annualShares: TimeSeriesPoint[];
}

async function getYahooAuth(forceRefresh = false): Promise<YahooAuthState | null> {
  if (!forceRefresh && cachedAuth && Date.now() - cachedAuth.fetchedAt < AUTH_TTL_MS) {
    return cachedAuth;
  }
  if (!forceRefresh && pendingAuthPromise) {
    return pendingAuthPromise;
  }

  pendingAuthPromise = (async () => {
    try {
      const r1 = await fetch('https://fc.yahoo.com', {
        headers: { 'User-Agent': YAHOO_USER_AGENT },
      });
      const setCookies =
        typeof r1.headers.getSetCookie === 'function'
          ? r1.headers.getSetCookie()
          : [r1.headers.get('set-cookie')].filter((x): x is string => Boolean(x));
      const cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
      if (!cookie) return null;

      const r2 = await fetch('https://query1.finance.yahoo.com/v1/test/getcrumb', {
        headers: {
          'User-Agent': YAHOO_USER_AGENT,
          Cookie: cookie,
        },
      });
      if (!r2.ok) return null;
      const crumb = (await r2.text()).trim();
      if (!crumb || crumb.includes('<html')) return null;

      cachedAuth = { cookie, crumb, fetchedAt: Date.now() };
      return cachedAuth;
    } catch {
      return null;
    } finally {
      pendingAuthPromise = null;
    }
  })();

  return pendingAuthPromise;
}

export async function fetchYahooChart(
  symbol: string,
  range = '2y',
  forceRefresh = false
): Promise<YahooChartData> {
  const cacheKey = `${symbol}:${range}`;
  const existing = chartCache.get(cacheKey);
  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < CACHE_TTL_MS) {
    return existing.data;
  }

  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let res: Response | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const host = hosts[attempt % hosts.length];
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(
      symbol
    )}?range=${encodeURIComponent(range)}&interval=1d&events=div,split`;
    res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      continue;
    }
    break;
  }
  if (!res || !res.ok) {
    throw new Error(`Chart fetch failed for ${symbol} (HTTP ${res?.status ?? 'ERR'})`);
  }

  const json = (await res.json()) as {
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          currency?: string;
          longName?: string;
          shortName?: string;
          regularMarketPrice?: number;
        };
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
      error?: { description?: string };
    };
  };

  const result = json.chart?.result?.[0];
  if (!result || !result.timestamp || !result.indicators?.quote?.[0]) {
    throw new Error(json.chart?.error?.description || `No chart data for ${symbol}`);
  }

  const timestamps = result.timestamp;
  const quote = result.indicators.quote[0];
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];
  const volumes = quote.volume || [];

  const byDate = new Map<string, OhlcvBar>();
  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    const v = volumes[i];
    if (
      o == null ||
      h == null ||
      l == null ||
      c == null ||
      !Number.isFinite(c) ||
      c <= 0
    ) {
      continue;
    }
    const date = new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
    byDate.set(date, {
      date,
      open: o,
      high: h,
      low: l,
      close: c,
      volume: v != null && Number.isFinite(v) ? v : 0,
    });
  }

  const bars = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const data: YahooChartData = {
    symbol,
    currency: result.meta?.currency ?? null,
    longName: result.meta?.longName ?? null,
    shortName: result.meta?.shortName ?? null,
    regularMarketPrice: result.meta?.regularMarketPrice ?? null,
    bars,
  };

  chartCache.set(cacheKey, { data, fetchedAt: Date.now() });
  return data;
}

function extractSeries(
  results: Array<Record<string, unknown>>,
  typeKey: string
): TimeSeriesPoint[] {
  const entry = results.find((r) => {
    const meta = r.meta as { type?: string[] } | undefined;
    return meta?.type?.[0] === typeKey;
  });
  if (!entry) return [];
  const rawArr = entry[typeKey] as
    | Array<{ asOfDate?: string; reportedValue?: { raw?: number } }>
    | undefined;
  if (!Array.isArray(rawArr)) return [];

  const points: TimeSeriesPoint[] = [];
  for (const item of rawArr) {
    if (item?.asOfDate && typeof item.reportedValue?.raw === 'number') {
      points.push({
        asOfDate: item.asOfDate,
        value: item.reportedValue.raw,
      });
    }
  }
  return points.sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));
}

export async function fetchYahooFundamentals(
  symbol: string,
  forceRefresh = false
): Promise<YahooFundamentalsData> {
  const existing = fundamentalsCache.get(symbol);
  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < CACHE_TTL_MS) {
    return existing.data;
  }

  const period1 = Math.floor(Date.now() / 1000) - 5 * 365 * 24 * 3600;
  const period2 = Math.floor(Date.now() / 1000) + 86400;

  const tsTypes = [
    'quarterlyTotalRevenue',
    'quarterlyNetIncome',
    'quarterlyOperatingIncome',
    'quarterlyEBIT',
    'quarterlyTotalDebt',
    'quarterlyStockholdersEquity',
    'quarterlyTotalAssets',
    'quarterlyCurrentAssets',
    'quarterlyCurrentLiabilities',
    'quarterlyRetainedEarnings',
    'quarterlyWorkingCapital',
    'annualTotalRevenue',
    'annualGrossProfit',
    'annualNetIncome',
    'annualOperatingCashFlow',
    'annualTotalAssets',
    'annualCurrentAssets',
    'annualCurrentLiabilities',
    'annualTotalDebt',
    'annualOrdinarySharesNumber',
  ].join(',');

  const tsUrl = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(
    symbol
  )}?type=${tsTypes}&period1=${period1}&period2=${period2}`;

  const auth = await getYahooAuth();
  const qsPromise = (async () => {
    if (!auth) return null;
    try {
      const qsUrl = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
        symbol
      )}?modules=price,summaryProfile,financialData,defaultKeyStatistics,cashflowStatementHistory,balanceSheetHistory&crumb=${encodeURIComponent(
        auth.crumb
      )}`;
      const res = await fetch(qsUrl, {
        headers: {
          'User-Agent': YAHOO_USER_AGENT,
          Cookie: auth.cookie,
        },
      });
      if (res.status === 401) {
        const refreshed = await getYahooAuth(true);
        if (!refreshed) return null;
        const retry = await fetch(
          `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
            symbol
          )}?modules=price,summaryProfile,financialData,defaultKeyStatistics,cashflowStatementHistory,balanceSheetHistory&crumb=${encodeURIComponent(
            refreshed.crumb
          )}`,
          {
            headers: {
              'User-Agent': YAHOO_USER_AGENT,
              Cookie: refreshed.cookie,
            },
          }
        );
        if (!retry.ok) return null;
        return (await retry.json()) as Record<string, unknown>;
      }
      if (!res.ok) return null;
      return (await res.json()) as Record<string, unknown>;
    } catch {
      return null;
    }
  })();

  const tsPromise = (async () => {
    try {
      const res = await fetch(tsUrl, { headers: { 'User-Agent': YAHOO_USER_AGENT } });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        timeseries?: { result?: Array<Record<string, unknown>> };
      };
      return json.timeseries?.result || [];
    } catch {
      return [];
    }
  })();

  const [qsJson, tsResults] = await Promise.all([qsPromise, tsPromise]);

  const qsRes = (
    qsJson?.quoteSummary as { result?: Array<Record<string, unknown>> } | undefined
  )?.result?.[0];

  const priceMod = qsRes?.price as
    | {
        longName?: string;
        shortName?: string;
        marketCap?: { raw?: number };
      }
    | undefined;
  const profileMod = qsRes?.summaryProfile as
    | { sector?: string; industry?: string }
    | undefined;
  const finMod = qsRes?.financialData as
    | {
        debtToEquity?: { raw?: number };
        operatingCashflow?: { raw?: number };
      }
    | undefined;
  const statsMod = qsRes?.defaultKeyStatistics as
    | {
        sharesOutstanding?: { raw?: number };
        netIncomeToCommon?: { raw?: number };
      }
    | undefined;

  const data: YahooFundamentalsData = {
    symbol,
    companyName: priceMod?.longName || priceMod?.shortName || null,
    sector: profileMod?.sector ?? null,
    industry: profileMod?.industry ?? null,
    marketCap: priceMod?.marketCap?.raw ?? null,
    sharesOutstanding: statsMod?.sharesOutstanding?.raw ?? null,
    debtToEquityRatio:
      typeof finMod?.debtToEquity?.raw === 'number'
        ? finMod.debtToEquity.raw / 100
        : null,
    operatingCashflow: finMod?.operatingCashflow?.raw ?? null,
    netIncomeTtm: statsMod?.netIncomeToCommon?.raw ?? null,
    quarterlyRevenue: extractSeries(tsResults, 'quarterlyTotalRevenue'),
    quarterlyNetIncome: extractSeries(tsResults, 'quarterlyNetIncome'),
    quarterlyOperatingIncome: extractSeries(tsResults, 'quarterlyOperatingIncome'),
    quarterlyEbit: extractSeries(tsResults, 'quarterlyEBIT'),
    quarterlyTotalDebt: extractSeries(tsResults, 'quarterlyTotalDebt'),
    quarterlyEquity: extractSeries(tsResults, 'quarterlyStockholdersEquity'),
    quarterlyTotalAssets: extractSeries(tsResults, 'quarterlyTotalAssets'),
    quarterlyCurrentAssets: extractSeries(tsResults, 'quarterlyCurrentAssets'),
    quarterlyCurrentLiabilities: extractSeries(tsResults, 'quarterlyCurrentLiabilities'),
    quarterlyRetainedEarnings: extractSeries(tsResults, 'quarterlyRetainedEarnings'),
    quarterlyWorkingCapital: extractSeries(tsResults, 'quarterlyWorkingCapital'),
    annualRevenue: extractSeries(tsResults, 'annualTotalRevenue'),
    annualGrossProfit: extractSeries(tsResults, 'annualGrossProfit'),
    annualNetIncome: extractSeries(tsResults, 'annualNetIncome'),
    annualOperatingCashFlow: extractSeries(tsResults, 'annualOperatingCashFlow'),
    annualTotalAssets: extractSeries(tsResults, 'annualTotalAssets'),
    annualCurrentAssets: extractSeries(tsResults, 'annualCurrentAssets'),
    annualCurrentLiabilities: extractSeries(tsResults, 'annualCurrentLiabilities'),
    annualTotalDebt: extractSeries(tsResults, 'annualTotalDebt'),
    annualShares: extractSeries(tsResults, 'annualOrdinarySharesNumber'),
  };

  fundamentalsCache.set(symbol, { data, fetchedAt: Date.now() });
  return data;
}

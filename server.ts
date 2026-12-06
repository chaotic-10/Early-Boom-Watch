import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  BENCHMARK_SYMBOL,
  DEFAULT_NSE_UNIVERSE,
  RS_WINDOW_TRADING_DAYS,
} from './src/lib/scannerConstants.ts';
import type {
  BoomWatchStockResult,
  OhlcvBar,
  UniverseScanResponse,
} from './src/lib/types.ts';
import {
  enrichTrackerEntriesWithPerformance,
  loadTrackerEntries,
  logScanResultsToTracker,
  removeTrackerEntry,
} from './server/forwardTracker.ts';
import {
  getAllCachedResearch,
  getCachedResearch,
  runLiveGeminiResearch,
} from './server/geminiResearch.ts';
import {
  computeEarningsSignals,
  computePriceVolumeSignals,
  computeSafetySignals,
  normalizeNseSymbol,
  scoreStock,
  stripNseSuffix,
} from './server/scannerEngine.ts';
import { runStudyMode } from './server/studyEngine.ts';
import {
  fetchYahooChart,
  fetchYahooFundamentals,
  type YahooChartData,
  type YahooFundamentalsData,
} from './server/yahooClient.ts';

const PORT = 3000;
const app = express();
app.use(express.json());

let lastScanResult: UniverseScanResponse | null = null;
let customUniverseSymbols: string[] = [...DEFAULT_NSE_UNIVERSE];

async function runUniverseScan(
  symbols: string[],
  forceRefresh = false
): Promise<UniverseScanResponse> {
  const normalized = Array.from(
    new Set(symbols.map(normalizeNseSymbol).filter(Boolean))
  );

  const charts = new Map<string, YahooChartData>();
  const fundamentals = new Map<string, YahooFundamentalsData>();
  const failedSymbols: Array<{ symbol: string; error: string }> = [];

  const batchSize = 4;
  for (let i = 0; i < normalized.length; i += batchSize) {
    const batch = normalized.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (sym) => {
        try {
          const [chart, fund] = await Promise.all([
            fetchYahooChart(sym, '2y', forceRefresh),
            fetchYahooFundamentals(sym, forceRefresh),
          ]);
          if (chart.bars.length < 30) {
            failedSymbols.push({ symbol: sym, error: 'Insufficient price history' });
            return;
          }
          charts.set(sym, chart);
          fundamentals.set(sym, fund);
        } catch (err) {
          failedSymbols.push({
            symbol: sym,
            error: err instanceof Error ? err.message : 'Fetch error',
          });
        }
      })
    );
  }

  let niftyLatest: { date: string; close: number } | null = null;
  try {
    const nifty = await fetchYahooChart(BENCHMARK_SYMBOL, '6mo', forceRefresh);
    if (nifty.bars.length > 0) {
      const last = nifty.bars[nifty.bars.length - 1];
      niftyLatest = { date: last.date, close: last.close };
    }
  } catch {
    niftyLatest = null;
  }

  // Compute 6-month return percentile across all loaded symbols
  const returns6m: Array<{ symbol: string; ret: number }> = [];
  for (const [sym, chart] of charts.entries()) {
    const bars = chart.bars;
    if (bars.length > RS_WINDOW_TRADING_DAYS) {
      const past = bars[bars.length - 1 - RS_WINDOW_TRADING_DAYS].close;
      const cur = bars[bars.length - 1].close;
      if (past > 0) returns6m.push({ symbol: sym, ret: cur / past - 1 });
    }
  }
  returns6m.sort((a, b) => a.ret - b.ret);
  const rsMap = new Map<string, number>();
  const denom = Math.max(1, returns6m.length - 1);
  returns6m.forEach((item, idx) => {
    rsMap.set(item.symbol, returns6m.length === 1 ? 100 : (idx / denom) * 100);
  });

  const researchCache = getAllCachedResearch();
  const results: BoomWatchStockResult[] = [];

  for (const [sym, chart] of charts.entries()) {
    const fund = fundamentals.get(sym)!;
    const latestClose = chart.bars[chart.bars.length - 1].close;
    const mcap =
      fund.marketCap ??
      (fund.sharesOutstanding ? latestClose * fund.sharesOutstanding : null);

    const pv = computePriceVolumeSignals(
      chart.bars,
      mcap,
      rsMap.get(sym) ?? null
    );
    const earnings = computeEarningsSignals(fund);
    const safety = computeSafetySignals(fund, mcap);
    const research = researchCache[sym] ?? null;

    const scored = scoreStock({
      symbol: sym,
      companyName:
        fund.companyName || chart.longName || chart.shortName || stripNseSuffix(sym),
      sector: fund.sector,
      industry: fund.industry,
      pv,
      earnings,
      safety,
      research,
    });
    results.push(scored);
  }

  results.sort((a, b) => b.boomWatchScore - a.boomWatchScore);

  const response: UniverseScanResponse = {
    scannedAt: new Date().toISOString(),
    universeCount: results.length,
    results,
    failedSymbols,
    niftyLatest,
  };

  lastScanResult = response;
  // Automatically log watchlist stocks into the Forward-Test Tracker as its own group
  logScanResultsToTracker(results, niftyLatest);

  return response;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, universeSize: customUniverseSymbols.length });
});

app.get('/api/download-zip', (_req, res) => {
  const zipPath = path.resolve(process.cwd(), 'early-boom-watch.zip');
  res.download(zipPath, 'early-boom-watch.zip');
});

app.get('/api/universe', (_req, res) => {
  res.json({ symbols: customUniverseSymbols });
});

app.post('/api/universe/add', (req, res) => {
  const raw = typeof req.body?.symbol === 'string' ? req.body.symbol : '';
  const sym = normalizeNseSymbol(raw);
  if (!sym || !/^[A-Z0-9^._-]{2,20}$/.test(sym)) {
    res.status(400).json({ error: 'Please provide a valid NSE ticker symbol.' });
    return;
  }
  if (!customUniverseSymbols.includes(sym)) {
    customUniverseSymbols.push(sym);
  }
  res.json({ symbol: sym, symbols: customUniverseSymbols });
});

app.get('/api/scan', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    if (!forceRefresh && lastScanResult) {
      // Refresh research cache attachment in case new Gemini research ran
      const cache = getAllCachedResearch();
      const updated = lastScanResult.results.map((item) => {
        const resEntry = cache[item.symbol] ?? item.research;
        if (resEntry === item.research) return item;
        return scoreStock({
          symbol: item.symbol,
          companyName: item.companyName,
          sector: item.sector,
          industry: item.industry,
          pv: item.priceVolume,
          earnings: item.earnings,
          safety: item.safety,
          research: resEntry,
        });
      });
      updated.sort((a, b) => b.boomWatchScore - a.boomWatchScore);
      lastScanResult = { ...lastScanResult, results: updated };
      res.json(lastScanResult);
      return;
    }
    const scan = await runUniverseScan(customUniverseSymbols, forceRefresh);
    res.json(scan);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Universe scan failed',
    });
  }
});

app.post('/api/research/:symbol', async (req, res) => {
  try {
    const rawSym = req.params.symbol;
    const symbol = normalizeNseSymbol(rawSym);
    const nseSymbol = stripNseSuffix(symbol);
    const existingItem = lastScanResult?.results.find((r) => r.symbol === symbol);
    const companyName =
      (typeof req.body?.companyName === 'string' && req.body.companyName.trim()) ||
      existingItem?.companyName ||
      nseSymbol;

    const forceRefresh = req.body?.force === true;
    const cached = !forceRefresh ? getCachedResearch(symbol) : null;
    const research =
      cached || (await runLiveGeminiResearch(symbol, nseSymbol, companyName));

    if (lastScanResult && existingItem) {
      const rescored = scoreStock({
        symbol: existingItem.symbol,
        companyName: existingItem.companyName,
        sector: existingItem.sector,
        industry: existingItem.industry,
        pv: existingItem.priceVolume,
        earnings: existingItem.earnings,
        safety: existingItem.safety,
        research,
      });
      lastScanResult = {
        ...lastScanResult,
        results: lastScanResult.results
          .map((r) => (r.symbol === symbol ? rescored : r))
          .sort((a, b) => b.boomWatchScore - a.boomWatchScore),
      };
      res.json({ research, updatedStock: rescored });
      return;
    }

    res.json({ research, updatedStock: null });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini research failed';
    res.status(500).json({ error: msg });
  }
});

app.get('/api/forward-tracker', async (_req, res) => {
  try {
    const entries = loadTrackerEntries();
    const enriched = await enrichTrackerEntriesWithPerformance(entries);
    res.json({ entries: enriched });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load forward tracker',
    });
  }
});

app.delete('/api/forward-tracker/:id', (req, res) => {
  const remaining = removeTrackerEntry(req.params.id);
  res.json({ ok: true, count: remaining.length });
});

app.post('/api/study', async (req, res) => {
  try {
    const symbol = typeof req.body?.symbol === 'string' ? req.body.symbol : '';
    const date = typeof req.body?.date === 'string' ? req.body.date : '';
    const studyResult = await runStudyMode(symbol, date, customUniverseSymbols);
    res.json(studyResult);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Study mode failed',
    });
  }
});

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Early Boom Watch server listening on http://localhost:${PORT}`);
  });
}

startServer();

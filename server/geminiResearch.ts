import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { MAX_PROMOTER_PLEDGE_PCT } from '../src/lib/scannerConstants.ts';
import type { GeminiResearchResult } from '../src/lib/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const RESEARCH_CACHE_FILE = path.join(DATA_DIR, 'research_cache.json');

function loadResearchCache(): Record<string, GeminiResearchResult> {
  try {
    if (!fs.existsSync(RESEARCH_CACHE_FILE)) return {};
    const raw = fs.readFileSync(RESEARCH_CACHE_FILE, 'utf-8');
    return JSON.parse(raw) as Record<string, GeminiResearchResult>;
  } catch {
    return {};
  }
}

function saveResearchCache(cache: Record<string, GeminiResearchResult>): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(RESEARCH_CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
}

export function getCachedResearch(symbol: string): GeminiResearchResult | null {
  const cache = loadResearchCache();
  return cache[symbol] ?? null;
}

export function getAllCachedResearch(): Record<string, GeminiResearchResult> {
  return loadResearchCache();
}

function extractJsonFromText(text: string): Record<string, unknown> | null {
  const cleaned = text
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function runLiveGeminiResearch(
  symbol: string,
  nseSymbol: string,
  companyName: string
): Promise<GeminiResearchResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment secrets.');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const prompt = `Research the NSE-listed Indian company "${companyName}" (NSE ticker: ${nseSymbol}).
Search recent Indian equity filings, NSE/BSE announcements, Screener.in, Trendlyne, and financial news to determine:
1. Promoter holding trend over recent quarters (e.g., "Stable at ~45.2%", "Increased by +1.2% QoQ to 52%", or null if uncertain).
2. Promoter share pledging percentage as a number (e.g., 0, 4.5, or null if uncertain).
3. Whether the stock is currently on NSE ASM (Additional Surveillance Measure) or GSM (Graded Surveillance Measure) lists (true, false, or null if uncertain), with brief details if true.
4. Any concrete recent CATALYST such as large order wins, capacity expansion, new export contracts, or favorable regulatory change. If none found or uncertain, return null for catalystSummary and "none" or null for catalystCategory.

Use null whenever you are not sure. Do NOT guess or fabricate numbers.
Return ONLY a JSON object with these exact keys:
{
  "promoterHoldingTrend": string | null,
  "promoterPledgePct": number | null,
  "onAsmGsmList": boolean | null,
  "asmGsmDetails": string | null,
  "catalystSummary": string | null,
  "catalystCategory": "order_win" | "capacity_expansion" | "export_contract" | "regulatory" | "none" | null
}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
      systemInstruction:
        'You are an objective Indian equity research analyst. Only report verifiable facts from search results. Use null whenever uncertain. Never use promotional or predictive language.',
    },
  });

  const rawText = response.text || '';
  const parsed = extractJsonFromText(rawText) || {};

  const chunks =
    response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const sources: Array<{ title: string; uri: string }> = [];
  const seenUris = new Set<string>();
  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    const title = chunk.web?.title || uri || 'Source';
    if (uri && !seenUris.has(uri)) {
      seenUris.add(uri);
      sources.push({ title, uri });
    }
  }

  const pledgePct =
    typeof parsed.promoterPledgePct === 'number' &&
    Number.isFinite(parsed.promoterPledgePct)
      ? parsed.promoterPledgePct
      : null;

  const allowedCategories = new Set([
    'order_win',
    'capacity_expansion',
    'export_contract',
    'regulatory',
    'none',
  ]);
  const rawCat =
    typeof parsed.catalystCategory === 'string' &&
    allowedCategories.has(parsed.catalystCategory)
      ? (parsed.catalystCategory as GeminiResearchResult['catalystCategory'])
      : null;

  const result: GeminiResearchResult = {
    symbol,
    companyName,
    researchedAt: new Date().toISOString(),
    promoterHoldingTrend:
      typeof parsed.promoterHoldingTrend === 'string'
        ? parsed.promoterHoldingTrend
        : null,
    promoterPledgePct: pledgePct,
    pledgeWithinLimit:
      pledgePct != null ? pledgePct <= MAX_PROMOTER_PLEDGE_PCT : null,
    onAsmGsmList:
      typeof parsed.onAsmGsmList === 'boolean' ? parsed.onAsmGsmList : null,
    asmGsmDetails:
      typeof parsed.asmGsmDetails === 'string' ? parsed.asmGsmDetails : null,
    catalystSummary:
      typeof parsed.catalystSummary === 'string' ? parsed.catalystSummary : null,
    catalystCategory: rawCat,
    sources: sources.slice(0, 8),
  };

  const cache = loadResearchCache();
  cache[symbol] = result;
  saveResearchCache(cache);

  return result;
}

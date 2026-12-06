#!/usr/bin/env python3
"""
NSE Early Boom Watch — Research Scanner & Historical Study Mode CLI.
This is a research tool, not investment advice. Never predicts future returns.
"""

import argparse
import concurrent.futures
import datetime as dt
import json
import statistics
import sys
import urllib.parse
import urllib.request

# ==============================================================================
# NAMED THRESHOLD CONSTANTS (Keep identical to src/lib/scannerConstants.ts)
# ==============================================================================
INR_PER_CRORE = 10_000_000

# A. Early-stage price and volume signals
MIN_MARKET_CAP_CR = 300
MAX_MARKET_CAP_CR = 5000
MIN_AVG_DAILY_TRADED_VALUE_CR = 2.0
LIQUIDITY_AVG_DAYS = 20

BASE_WINDOW_TRADING_DAYS = 126  # ~6 months
BASE_MAX_RANGE_PCT = 0.35       # 35% max range
BREAKOUT_LOOKBACK_DAYS = 5      # check last 5 sessions for breakout close
BREAKOUT_VOLUME_MULTIPLE = 2.0  # >= 2x 20-day avg volume

VOL_SHORT_DAYS = 20
VOL_LONG_DAYS = 120
ACCUMULATION_VOL_RATIO_MIN = 2.0  # 20d avg vol >= 2x 120d avg vol
UP_DOWN_VOL_WINDOW_DAYS = 50
UP_DOWN_VOL_RATIO_MIN = 1.3       # up-day volume >= 1.3x down-day volume

RS_WINDOW_TRADING_DAYS = 126      # ~6 months
RS_TOP_PERCENTILE = 80.0          # top 20% of loaded universe
SMA_FAST_DAYS = 50
SMA_SLOW_DAYS = 200

EXTENDED_6M_RETURN_MAX = 1.00     # > 100% in 6M -> already extended
EXTENDED_ABOVE_SMA50_MAX = 0.40   # > 40% above 50d SMA -> already extended

# B. Earnings acceleration
MIN_LATEST_Q_YOY_PROFIT_GROWTH = 0.25
MIN_MARGIN_EXPANSION_QUARTERS = 2

# C. Safety and quality
MAX_DEBT_TO_EQUITY = 0.7
MIN_OCF_TO_NET_INCOME = 0.60
MIN_PIOTROSKI_F_SCORE = 6
ALTMAN_Z_DISTRESS_THRESHOLD = 1.81
MAX_PROMOTER_PLEDGE_PCT = 10.0

# D. Pump-and-dump warnings
CONSECUTIVE_UPPER_CIRCUIT_DAYS = 3
UPPER_CIRCUIT_MIN_DAY_GAIN = 0.045
UPPER_CIRCUIT_MAX_INTRADAY_RANGE = 0.015
UPPER_CIRCUIT_CLOSE_TO_HIGH_MIN = 0.995
FIVE_DAY_SPIKE_DAYS = 5
FIVE_DAY_SPIKE_THRESHOLD = 0.20
MIN_SAFE_DELIVERY_PCT = 25.0

# F. Study mode constants
STUDY_LOOKBACK_6M_DAYS = 126
STUDY_LOOKBACK_3M_DAYS = 63
STUDY_FORWARD_12M_DAYS = 252
STUDY_BIG_WINNER_RETURN = 1.00  # 100%+ gain over next 12M
BENCHMARK_SYMBOL = "^NSEI"

USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)

DEFAULT_NSE_UNIVERSE = [
    "CUPID.NS", "GRAVITA.NS", "SHAKTIPUMP.NS", "ELECON.NS", "TDPOWERSYS.NS",
    "VOLTAMP.NS", "ACE.NS", "HBLENGINE.NS", "ELECTCAST.NS", "APARINDS.NS",
    "KAYNES.NS", "PGEL.NS", "WELCORP.NS", "KIRLOSENG.NS", "DATAPATTNS.NS",
    "NEULANDLAB.NS", "MARKSANS.NS", "ARVIND.NS", "GOKEX.NS", "ANANTRAJ.NS",
    "TITAGARH.NS", "TEXRAIL.NS", "JWL.NS", "OLECTRA.NS", "PRAJIND.NS",
    "GABRIEL.NS", "SUBROS.NS", "FIEMIND.NS", "RALLIS.NS", "DEEPAKFERT.NS",
    "PCBL.NS", "BALMLAWRIE.NS", "IONEXCHANG.NS", "VAIBHAVGBL.NS", "SAFARI.NS",
    "WONDERLA.NS", "THOMASCOOK.NS", "LEMONTREE.NS", "MANINFRA.NS", "NCC.NS",
    "HGINFRA.NS", "PNCINFRA.NS", "KNRCON.NS", "AHLUCONT.NS", "SANGHVIMOV.NS",
    "GREAVESCOT.NS", "GENUSPOWER.NS", "WABAG.NS",
]


def normalize_symbol(raw: str) -> str:
    clean = raw.strip().upper()
    if not clean:
        return ""
    if clean.startswith("^") or "." in clean:
        return clean
    return f"{clean}.NS"


def fetch_yahoo_chart(symbol: str, range_str: str = "10y"):
    import time
    hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]
    last_err = None
    payload = None
    for attempt in range(4):
        host = hosts[attempt % len(hosts)]
        url = (
            f"https://{host}/v8/finance/chart/"
            f"{urllib.parse.quote(symbol)}?range={range_str}&interval=1d&events=div,split"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                break
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code == 429:
                time.sleep(0.8 * (attempt + 1))
                continue
            raise
        except Exception as e:
            last_err = e
            time.sleep(0.4 * (attempt + 1))
    if payload is None:
        raise last_err or RuntimeError(f"Failed to fetch {symbol}")

    res = (payload.get("chart") or {}).get("result", [None])[0]
    if not res:
        return None
    ts = res.get("timestamp") or []
    quote = ((res.get("indicators") or {}).get("quote") or [{}])[0]
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    vols = quote.get("volume") or []

    by_date = {}
    for i, t in enumerate(ts):
        o = opens[i] if i < len(opens) else None
        h = highs[i] if i < len(highs) else None
        l = lows[i] if i < len(lows) else None
        c = closes[i] if i < len(closes) else None
        v = vols[i] if i < len(vols) else 0
        if o is None or h is None or l is None or c is None or c <= 0:
            continue
        date_str = dt.datetime.fromtimestamp(t, tz=dt.timezone.utc).strftime("%Y-%m-%d")
        by_date[date_str] = {
            "date": date_str,
            "open": float(o),
            "high": float(h),
            "low": float(l),
            "close": float(c),
            "volume": float(v or 0),
        }

    bars = [by_date[d] for d in sorted(by_date.keys())]
    meta = res.get("meta") or {}
    return {
        "symbol": symbol,
        "name": meta.get("longName") or meta.get("shortName") or symbol,
        "bars": bars,
    }


def find_idx_on_or_before(bars, iso_date: str) -> int:
    idx = -1
    for i, b in enumerate(bars):
        if b["date"] <= iso_date:
            idx = i
        else:
            break
    return idx


def compute_rs_percentiles(universe_bars: dict, as_of_date: str) -> dict:
    rets = []
    for sym, bars in universe_bars.items():
        idx = find_idx_on_or_before(bars, as_of_date)
        if idx > RS_WINDOW_TRADING_DAYS:
            start_c = bars[idx - RS_WINDOW_TRADING_DAYS]["close"]
            end_c = bars[idx]["close"]
            if start_c > 0:
                rets.append((sym, end_c / start_c - 1.0))
    rets.sort(key=lambda x: x[1])
    denom = max(1, len(rets) - 1)
    return {
        sym: (100.0 if len(rets) == 1 else (i / denom) * 100.0)
        for i, (sym, _) in enumerate(rets)
    }


def compute_price_volume_signals(bars, rs_percentile):
    n = len(bars)
    latest = bars[-1]
    close = latest["close"]

    avg_traded_cr = None
    if n >= LIQUIDITY_AVG_DAYS:
        recent = bars[-LIQUIDITY_AVG_DAYS:]
        avg_traded_cr = statistics.mean(b["close"] * b["volume"] for b in recent) / INR_PER_CRORE
    liquidity_pass = avg_traded_cr >= MIN_AVG_DAILY_TRADED_VALUE_CR if avg_traded_cr is not None else None

    base_range_pct = None
    base_tight_pass = None
    base_breakout_pass = None
    breakout_date = None
    breakout_vol_mult = None

    if n >= BASE_WINDOW_TRADING_DAYS + BREAKOUT_LOOKBACK_DAYS:
        found = False
        for offset in range(BREAKOUT_LOOKBACK_DAYS):
            idx = n - 1 - offset
            base_slice = bars[idx - BASE_WINDOW_TRADING_DAYS : idx]
            b_high = max(b["high"] for b in base_slice)
            b_low = min(b["low"] for b in base_slice)
            rng = (b_high - b_low) / b_low if b_low > 0 else 999.0
            pre_vol = statistics.mean(b["volume"] for b in bars[max(0, idx - VOL_SHORT_DAYS) : idx]) or 0.0
            vol_mult = bars[idx]["volume"] / pre_vol if pre_vol > 0 else 0.0
            if rng <= BASE_MAX_RANGE_PCT and bars[idx]["close"] > b_high and vol_mult >= BREAKOUT_VOLUME_MULTIPLE:
                base_range_pct = rng
                base_tight_pass = True
                base_breakout_pass = True
                breakout_date = bars[idx]["date"]
                breakout_vol_mult = vol_mult
                found = True
                break
        if not found:
            base_slice = bars[n - 1 - BASE_WINDOW_TRADING_DAYS : n - 1]
            b_high = max(b["high"] for b in base_slice)
            b_low = min(b["low"] for b in base_slice)
            base_range_pct = (b_high - b_low) / b_low if b_low > 0 else None
            base_tight_pass = base_range_pct <= BASE_MAX_RANGE_PCT if base_range_pct is not None else None
            pre_vol = statistics.mean(b["volume"] for b in bars[n - 1 - VOL_SHORT_DAYS : n - 1]) or 0.0
            breakout_vol_mult = latest["volume"] / pre_vol if pre_vol > 0 else None
            base_breakout_pass = False

    vol20 = statistics.mean(b["volume"] for b in bars[-VOL_SHORT_DAYS:]) if n >= VOL_SHORT_DAYS else None
    vol120 = statistics.mean(b["volume"] for b in bars[-VOL_LONG_DAYS:]) if n >= VOL_LONG_DAYS else None
    vol_ratio = (vol20 / vol120) if (vol20 is not None and vol120 and vol120 > 0) else None
    vol_exp_pass = vol_ratio >= ACCUMULATION_VOL_RATIO_MIN if vol_ratio is not None else None

    up_down_ratio = None
    if n > UP_DOWN_VOL_WINDOW_DAYS:
        up_v = sum(bars[i]["volume"] for i in range(n - UP_DOWN_VOL_WINDOW_DAYS, n) if bars[i]["close"] > bars[i - 1]["close"])
        dn_v = sum(bars[i]["volume"] for i in range(n - UP_DOWN_VOL_WINDOW_DAYS, n) if bars[i]["close"] < bars[i - 1]["close"])
        up_down_ratio = (up_v / dn_v) if dn_v > 0 else (99.0 if up_v > 0 else None)
    up_down_pass = up_down_ratio >= UP_DOWN_VOL_RATIO_MIN if up_down_ratio is not None else None
    accum_pass = (vol_exp_pass and up_down_pass) if (vol_exp_pass is not None and up_down_pass is not None) else None

    ret_6m = (close / bars[n - 1 - RS_WINDOW_TRADING_DAYS]["close"] - 1.0) if n > RS_WINDOW_TRADING_DAYS else None
    rs_pass = rs_percentile >= RS_TOP_PERCENTILE if rs_percentile is not None else None
    sma50 = statistics.mean(b["close"] for b in bars[-SMA_FAST_DAYS:]) if n >= SMA_FAST_DAYS else None
    sma200 = statistics.mean(b["close"] for b in bars[-SMA_SLOW_DAYS:]) if n >= SMA_SLOW_DAYS else None
    above_sma50 = close > sma50 if sma50 is not None else None
    above_sma200 = close > sma200 if sma200 is not None else None
    rs_full_pass = bool(rs_pass and above_sma50 and above_sma200) if None not in (rs_pass, above_sma50, above_sma200) else None

    pct_above_sma50 = ((close - sma50) / sma50) if (sma50 and sma50 > 0) else None
    ext_reasons = []
    if ret_6m is not None and ret_6m > EXTENDED_6M_RETURN_MAX:
        ext_reasons.append(f"6M +{ret_6m*100:.1f}%")
    if pct_above_sma50 is not None and pct_above_sma50 > EXTENDED_ABOVE_SMA50_MAX:
        ext_reasons.append(f"+{pct_above_sma50*100:.1f}% vs 50d SMA")
    already_extended = len(ext_reasons) > 0

    matched = bool(
        liquidity_pass is True
        and rs_full_pass is True
        and (accum_pass is True or base_breakout_pass is True)
        and not already_extended
    )

    return {
        "as_of_date": latest["date"],
        "close": close,
        "avg_traded_cr": avg_traded_cr,
        "liquidity_pass": liquidity_pass,
        "base_range_pct": base_range_pct,
        "base_tight_pass": base_tight_pass,
        "base_breakout_pass": base_breakout_pass,
        "breakout_date": breakout_date,
        "breakout_vol_mult": breakout_vol_mult,
        "vol_20_120_ratio": vol_ratio,
        "vol_exp_pass": vol_exp_pass,
        "up_down_ratio": up_down_ratio,
        "up_down_pass": up_down_pass,
        "accum_pass": accum_pass,
        "ret_6m": ret_6m,
        "rs_percentile": rs_percentile,
        "above_sma50": above_sma50,
        "above_sma200": above_sma200,
        "rs_full_pass": rs_full_pass,
        "already_extended": already_extended,
        "ext_reasons": ext_reasons,
        "matched_profile": matched,
    }


def measure_forward_12m(bars, start_idx: int):
    if start_idx < 0 or start_idx >= len(bars) - 1:
        return None
    end_idx = min(len(bars) - 1, start_idx + STUDY_FORWARD_12M_DAYS)
    if end_idx - start_idx < 120:
        return None
    start_c = bars[start_idx]["close"]
    end_c = bars[end_idx]["close"]
    if start_c <= 0:
        return None
    return (end_c / start_c - 1.0) * 100.0


def print_snapshot(title: str, pv: dict):
    print(f"\n--- {title} ({pv['as_of_date']}) ---")
    print(f"  Close: {pv['close']:.2f} | Avg Traded Value: {pv['avg_traded_cr']:.2f} Cr ({'PASS' if pv['liquidity_pass'] else 'FAIL'})")
    rng_txt = f"{pv['base_range_pct']*100:.1f}%" if pv["base_range_pct"] is not None else "N/A"
    print(f"  6M Base Range: {rng_txt} | Base Breakout: {'PASS (' + str(pv['breakout_date']) + ')' if pv['base_breakout_pass'] else 'NO'}")
    v_txt = f"{pv['vol_20_120_ratio']:.2f}x" if pv["vol_20_120_ratio"] is not None else "N/A"
    ud_txt = f"{pv['up_down_ratio']:.2f}x" if pv["up_down_ratio"] is not None else "N/A"
    print(f"  20d/120d Vol: {v_txt} | 50d Up/Down Vol: {ud_txt} | Accumulation: {pv['accum_pass']}")
    r6_txt = f"{pv['ret_6m']*100:.1f}%" if pv["ret_6m"] is not None else "N/A"
    rs_txt = f"{pv['rs_percentile']:.0f}th pct" if pv["rs_percentile"] is not None else "N/A"
    print(f"  6M Return: {r6_txt} ({rs_txt}) | Above 50d/200d SMA: {pv['above_sma50']}/{pv['above_sma200']}")
    print(f"  Already Extended: {pv['already_extended']} ({', '.join(pv['ext_reasons']) if pv['ext_reasons'] else 'Still early'})")
    print(f"  Matched P&V Profile: {pv['matched_profile']}")


def run_study(raw_symbol: str, study_date: str):
    target_sym = normalize_symbol(raw_symbol)
    symbols = list(dict.fromkeys([target_sym] + DEFAULT_NSE_UNIVERSE))

    print(f"Loading 10y daily history for {len(symbols)} NSE symbols...")
    charts = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        futs = {pool.submit(fetch_yahoo_chart, s, "10y"): s for s in symbols}
        for fut in concurrent.futures.as_completed(futs):
            sym = futs[fut]
            try:
                data = fut.result()
                if data and data["bars"]:
                    charts[sym] = data
            except Exception:
                pass

    if target_sym not in charts:
        print(f"Error: could not load historical price data for {target_sym}", file=sys.stderr)
        sys.exit(1)

    universe_bars = {s: d["bars"] for s, d in charts.items()}
    target_bars = universe_bars[target_sym]
    idx_on = find_idx_on_or_before(target_bars, study_date)
    if idx_on < 30:
        print(f"Error: insufficient price history for {target_sym} on or before {study_date}", file=sys.stderr)
        sys.exit(1)

    resolved_date = target_bars[idx_on]["date"]
    idx_3m = max(0, idx_on - STUDY_LOOKBACK_3M_DAYS)
    idx_6m = max(0, idx_on - STUDY_LOOKBACK_6M_DAYS)

    rs_on = compute_rs_percentiles(universe_bars, resolved_date)
    rs_3m = compute_rs_percentiles(universe_bars, target_bars[idx_3m]["date"])
    rs_6m = compute_rs_percentiles(universe_bars, target_bars[idx_6m]["date"])

    print("=" * 72)
    print(f"EARLY BOOM WATCH — STUDY MODE: {target_sym} as of {resolved_date}")
    print("Note: Research tool only, not investment advice. Evaluates Price & Volume ONLY.")
    print("=" * 72)

    if idx_6m >= 30:
        print_snapshot("1. 6 MONTHS BEFORE", compute_price_volume_signals(target_bars[: idx_6m + 1], rs_6m.get(target_sym)))
    if idx_3m >= 30:
        print_snapshot("2. 3 MONTHS BEFORE", compute_price_volume_signals(target_bars[: idx_3m + 1], rs_3m.get(target_sym)))
    print_snapshot("3. ON STUDY DATE", compute_price_volume_signals(target_bars[: idx_on + 1], rs_on.get(target_sym)))

    t_fwd = measure_forward_12m(target_bars, idx_on)
    print(f"\nTarget {target_sym} subsequent 12M return: {f'{t_fwd:+.1f}%' if t_fwd is not None else 'N/A'}")

    other_matches = []
    all_universe_fwd = []
    for sym, bars in universe_bars.items():
        idx = find_idx_on_or_before(bars, resolved_date)
        if idx < 126:
            continue
        fwd = measure_forward_12m(bars, idx)
        if sym != target_sym and fwd is not None:
            all_universe_fwd.append(fwd)
        if sym == target_sym:
            continue
        pv = compute_price_volume_signals(bars[: idx + 1], rs_on.get(sym))
        if pv["matched_profile"]:
            other_matches.append((sym, charts[sym]["name"], pv, fwd))

    print("\n" + "=" * 72)
    print(f"UNIVERSE CROSS-SECTION AS OF {resolved_date} ({len(universe_bars)} loaded symbols)")
    print(f"Other stocks matching the same Price & Volume profile: {len(other_matches)}")
    for sym, name, pv, fwd in sorted(other_matches, key=lambda x: x[3] if x[3] is not None else -999, reverse=True):
        fwd_str = f"{fwd:+.1f}%" if fwd is not None else "N/A"
        win_tag = " [100%+]" if (fwd is not None and fwd >= STUDY_BIG_WINNER_RETURN * 100) else ""
        print(f"  - {sym:<14} | RS {pv['rs_percentile']:.0f}th | Vol {pv['vol_20_120_ratio']:.2f}x | 12M Fwd: {fwd_str}{win_tag}")

    match_fwds = [x[3] for x in other_matches if x[3] is not None]
    hit_rate = (sum(1 for r in match_fwds if r >= STUDY_BIG_WINNER_RETURN * 100) / len(match_fwds) * 100) if match_fwds else None
    base_rate = (sum(1 for r in all_universe_fwd if r >= STUDY_BIG_WINNER_RETURN * 100) / len(all_universe_fwd) * 100) if all_universe_fwd else None

    print("\nHit Rate (100%+ gain in next 12M):")
    print(f"  Profile Matches: {f'{hit_rate:.1f}% ({sum(1 for r in match_fwds if r >= 100)}/{len(match_fwds)})' if hit_rate is not None else 'N/A'}")
    print(f"  Universe Base Rate: {f'{base_rate:.1f}% ({sum(1 for r in all_universe_fwd if r >= 100)}/{len(all_universe_fwd)})' if base_rate is not None else 'N/A'}")

    print("\nIMPORTANT METHODOLOGICAL LIMITATIONS:")
    print("  1. Survivorship bias: today's universe omits delisted/failed stocks from that date.")
    print("  2. Historical fundamentals are NOT point-in-time on Yahoo Finance (P&V signals only).")
    print("  3. One or two examples prove nothing; do not tune thresholds to fit a single stock.")


def main():
    parser = argparse.ArgumentParser(description="NSE Early Boom Watch Research Scanner")
    parser.add_argument(
        "--study",
        nargs=2,
        metavar=("SYMBOL", "YYYY-MM-DD"),
        help="Study mode: inspect price/volume signals 6M & 3M before YYYY-MM-DD and scan universe peers.",
    )
    args = parser.parse_args()

    if args.study:
        run_study(args.study[0], args.study[1])
    else:
        print("Run with --study SYMBOL YYYY-MM-DD (e.g., python3 momentum_scanner.py --study CUPID 2023-09-01)")
        print("Or start the full interactive web dashboard with: npm run dev")


if __name__ == "__main__":
    main()

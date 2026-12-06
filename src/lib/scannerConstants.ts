// All Early Boom Watch thresholds and weights as named constants.

export const INR_PER_CRORE = 10_000_000;

// A. Early-stage price and volume signals
export const MIN_MARKET_CAP_CR = 300;
export const MAX_MARKET_CAP_CR = 5000;
export const MIN_AVG_DAILY_TRADED_VALUE_CR = 2;
export const LIQUIDITY_AVG_DAYS = 20;

export const BASE_WINDOW_TRADING_DAYS = 126; // ~6 months
export const BASE_MAX_RANGE_PCT = 0.35; // 35% range max
export const BREAKOUT_LOOKBACK_DAYS = 5; // check recent 5 trading sessions for breakout close
export const BREAKOUT_VOLUME_MULTIPLE = 2.0; // >= 2x 20-day average volume

export const VOL_SHORT_DAYS = 20;
export const VOL_LONG_DAYS = 120;
export const ACCUMULATION_VOL_RATIO_MIN = 2.0; // 20d avg vol >= 2x 120d avg vol
export const UP_DOWN_VOL_WINDOW_DAYS = 50;
export const UP_DOWN_VOL_RATIO_MIN = 1.3; // up-day vol >= 1.3x down-day vol

export const RS_WINDOW_TRADING_DAYS = 126; // ~6 months
export const RS_TOP_PERCENTILE = 80; // top 20% of loaded universe
export const SMA_FAST_DAYS = 50;
export const SMA_SLOW_DAYS = 200;

export const EXTENDED_6M_RETURN_MAX = 1.00; // > 100% in 6M -> already extended
export const EXTENDED_ABOVE_SMA50_MAX = 0.40; // > 40% above 50d SMA -> already extended

// B. Earnings acceleration
export const MIN_LATEST_Q_YOY_PROFIT_GROWTH = 0.25; // > 25% YoY
export const MIN_MARGIN_EXPANSION_QUARTERS = 2; // expanded for at least 2 quarters

// C. Safety and quality
export const MAX_DEBT_TO_EQUITY = 0.7;
export const MIN_OCF_TO_NET_INCOME = 0.60; // 60% of profit
export const MIN_PIOTROSKI_F_SCORE = 6;
export const ALTMAN_Z_DISTRESS_THRESHOLD = 1.81; // Z < 1.81 = distress zone
export const MAX_PROMOTER_PLEDGE_PCT = 10;

// D. Pump-and-dump warnings (caps status at "Speculative")
export const CONSECUTIVE_UPPER_CIRCUIT_DAYS = 3;
export const UPPER_CIRCUIT_MIN_DAY_GAIN = 0.045; // >= 4.5% daily gain
export const UPPER_CIRCUIT_MAX_INTRADAY_RANGE = 0.015; // <= 1.5% intraday spread (locked)
export const UPPER_CIRCUIT_CLOSE_TO_HIGH_MIN = 0.995; // closed within 0.5% of day high
export const FIVE_DAY_SPIKE_DAYS = 5;
export const FIVE_DAY_SPIKE_THRESHOLD = 0.20; // > 20% rise in 5 days
export const MIN_SAFE_DELIVERY_PCT = 25; // < 25% delivery flagged if available

// E. Scoring weights (sum = 100)
export const SCORE_WEIGHT_SIZE_LIQUIDITY = 12;
export const SCORE_WEIGHT_BASE_BREAKOUT = 18;
export const SCORE_WEIGHT_ACCUMULATION = 15;
export const SCORE_WEIGHT_RELATIVE_STRENGTH = 15;
export const SCORE_WEIGHT_NOT_EXTENDED = 5;
export const SCORE_WEIGHT_EARNINGS_ACCEL = 20;
export const SCORE_WEIGHT_SAFETY_QUALITY = 15;

export const SPECULATIVE_TIER = 'Speculative' as const;
export const FORWARD_TRACKER_GROUP = 'early_boom_watch' as const;
export const FORWARD_HORIZON_DAYS = [30, 90, 180, 365] as const;

// F. Study mode
export const STUDY_LOOKBACK_6M_DAYS = 126;
export const STUDY_LOOKBACK_3M_DAYS = 63;
export const STUDY_FORWARD_12M_DAYS = 252;
export const STUDY_BIG_WINNER_RETURN = 1.00; // 100%+ over next 12M
export const BENCHMARK_SYMBOL = '^NSEI';

export const DEFAULT_NSE_UNIVERSE: readonly string[] = [
  'CUPID.NS',
  'GRAVITA.NS',
  'SHAKTIPUMP.NS',
  'ELECON.NS',
  'TDPOWERSYS.NS',
  'VOLTAMP.NS',
  'ACE.NS',
  'HBLENGINE.NS',
  'ELECTCAST.NS',
  'APARINDS.NS',
  'KAYNES.NS',
  'PGEL.NS',
  'WELCORP.NS',
  'KIRLOSENG.NS',
  'DATAPATTNS.NS',
  'NEULANDLAB.NS',
  'MARKSANS.NS',
  'ARVIND.NS',
  'GOKEX.NS',
  'ANANTRAJ.NS',
  'TITAGARH.NS',
  'TEXRAIL.NS',
  'JWL.NS',
  'OLECTRA.NS',
  'PRAJIND.NS',
  'GABRIEL.NS',
  'SUBROS.NS',
  'FIEMIND.NS',
  'RALLIS.NS',
  'DEEPAKFERT.NS',
  'PCBL.NS',
  'BALMLAWRIE.NS',
  'IONEXCHANG.NS',
  'VAIBHAVGBL.NS',
  'SAFARI.NS',
  'WONDERLA.NS',
  'THOMASCOOK.NS',
  'LEMONTREE.NS',
  'MANINFRA.NS',
  'NCC.NS',
  'HGINFRA.NS',
  'PNCINFRA.NS',
  'KNRCON.NS',
  'AHLUCONT.NS',
  'SANGHVIMOV.NS',
  'GREAVESCOT.NS',
  'GENUSPOWER.NS',
  'WABAG.NS',
];

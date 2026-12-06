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
  STUDY_BIG_WINNER_RETURN,
  STUDY_FORWARD_12M_DAYS,
  STUDY_LOOKBACK_3M_DAYS,
  STUDY_LOOKBACK_6M_DAYS,
  UP_DOWN_VOL_RATIO_MIN,
  UP_DOWN_VOL_WINDOW_DAYS,
} from '../lib/scannerConstants';

const THRESHOLD_GROUPS = [
  {
    section: 'A. Early-stage price and volume signals',
    rows: [
      ['MIN_MARKET_CAP_CR', `${MIN_MARKET_CAP_CR} Cr INR`, 'Minimum market capitalization'],
      ['MAX_MARKET_CAP_CR', `${MAX_MARKET_CAP_CR} Cr INR`, 'Maximum market capitalization'],
      ['MIN_AVG_DAILY_TRADED_VALUE_CR', `${MIN_AVG_DAILY_TRADED_VALUE_CR} Cr INR`, `Minimum ${LIQUIDITY_AVG_DAYS}-day average daily traded value`],
      ['BASE_WINDOW_TRADING_DAYS', `${BASE_WINDOW_TRADING_DAYS} days`, 'Minimum consolidation window (~6 months)'],
      ['BASE_MAX_RANGE_PCT', `${(BASE_MAX_RANGE_PCT * 100).toFixed(0)}%`, 'Maximum high-to-low base range'],
      ['BREAKOUT_LOOKBACK_DAYS', `${BREAKOUT_LOOKBACK_DAYS} days`, 'Window checking recent close above base top'],
      ['BREAKOUT_VOLUME_MULTIPLE', `${BREAKOUT_VOLUME_MULTIPLE}x`, 'Breakout day volume vs 20-day average'],
      ['ACCUMULATION_VOL_RATIO_MIN', `${ACCUMULATION_VOL_RATIO_MIN}x`, '20-day avg volume vs 120-day avg volume'],
      ['UP_DOWN_VOL_RATIO_MIN', `${UP_DOWN_VOL_RATIO_MIN}x (${UP_DOWN_VOL_WINDOW_DAYS}d)`, 'Total up-day volume vs down-day volume'],
      ['RS_TOP_PERCENTILE', `${RS_TOP_PERCENTILE}th (${RS_WINDOW_TRADING_DAYS}d)`, 'Top 20% 6-month return in loaded universe'],
      ['SMA_FAST_DAYS / SMA_SLOW_DAYS', `${SMA_FAST_DAYS}d / ${SMA_SLOW_DAYS}d`, 'Price must sit above both moving averages'],
      ['EXTENDED_6M_RETURN_MAX', `${(EXTENDED_6M_RETURN_MAX * 100).toFixed(0)}%`, 'Flags "already extended" above 100% 6M gain'],
      ['EXTENDED_ABOVE_SMA50_MAX', `${(EXTENDED_ABOVE_SMA50_MAX * 100).toFixed(0)}%`, 'Flags "already extended" > 40% above 50d SMA'],
    ],
  },
  {
    section: 'B. Earnings acceleration',
    rows: [
      ['MIN_LATEST_Q_YOY_PROFIT_GROWTH', `${(MIN_LATEST_Q_YOY_PROFIT_GROWTH * 100).toFixed(0)}%`, 'Minimum latest quarter YoY profit growth and higher than prior Q'],
      ['MIN_MARGIN_EXPANSION_QUARTERS', `${MIN_MARGIN_EXPANSION_QUARTERS} quarters`, 'Consecutive quarters of operating margin expansion'],
    ],
  },
  {
    section: 'C. Safety and quality',
    rows: [
      ['MAX_DEBT_TO_EQUITY', `${MAX_DEBT_TO_EQUITY}`, 'Maximum Debt-to-Equity ratio'],
      ['MIN_OCF_TO_NET_INCOME', `${(MIN_OCF_TO_NET_INCOME * 100).toFixed(0)}%`, 'Minimum Operating Cash Flow / Net Profit'],
      ['MIN_PIOTROSKI_F_SCORE', `${MIN_PIOTROSKI_F_SCORE}`, 'Minimum Piotroski F-score'],
      ['ALTMAN_Z_DISTRESS_THRESHOLD', `${ALTMAN_Z_DISTRESS_THRESHOLD}`, 'Minimum Altman Z-score outside distress zone (skipped for financials)'],
      ['MAX_PROMOTER_PLEDGE_PCT', `${MAX_PROMOTER_PLEDGE_PCT}%`, 'Maximum promoter share pledging via Gemini live research'],
    ],
  },
  {
    section: 'D. Pump-and-dump warnings (caps at Speculative)',
    rows: [
      ['CONSECUTIVE_UPPER_CIRCUIT_DAYS', `${CONSECUTIVE_UPPER_CIRCUIT_DAYS} days`, 'Consecutive circuit-like locked gain sessions'],
      ['FIVE_DAY_SPIKE_THRESHOLD', `${(FIVE_DAY_SPIKE_THRESHOLD * 100).toFixed(0)}% (${FIVE_DAY_SPIKE_DAYS}d)`, '5-day rise > 20% with no verified catalyst'],
      ['MIN_SAFE_DELIVERY_PCT', `${MIN_SAFE_DELIVERY_PCT}%`, 'Delivery percentage floor when delivery data is available'],
    ],
  },
  {
    section: 'E. Boom-watch score weights (100 total) & Study constants',
    rows: [
      ['SCORE_WEIGHT_SIZE_LIQUIDITY', `${SCORE_WEIGHT_SIZE_LIQUIDITY} pts`, 'Market cap + liquidity'],
      ['SCORE_WEIGHT_BASE_BREAKOUT', `${SCORE_WEIGHT_BASE_BREAKOUT} pts`, '6M tight base + breakout volume'],
      ['SCORE_WEIGHT_ACCUMULATION', `${SCORE_WEIGHT_ACCUMULATION} pts`, 'Volume expansion + up/down accumulation'],
      ['SCORE_WEIGHT_RELATIVE_STRENGTH', `${SCORE_WEIGHT_RELATIVE_STRENGTH} pts`, 'Top 20% RS + above 50d & 200d SMAs'],
      ['SCORE_WEIGHT_NOT_EXTENDED', `${SCORE_WEIGHT_NOT_EXTENDED} pts`, 'Still early bonus'],
      ['SCORE_WEIGHT_EARNINGS_ACCEL', `${SCORE_WEIGHT_EARNINGS_ACCEL} pts`, 'Profit/revenue acceleration + margin expansion'],
      ['SCORE_WEIGHT_SAFETY_QUALITY', `${SCORE_WEIGHT_SAFETY_QUALITY} pts`, 'Leverage, OCF, Piotroski, Altman Z'],
      ['STUDY_LOOKBACKS / FORWARD', `-${STUDY_LOOKBACK_6M_DAYS}d / -${STUDY_LOOKBACK_3M_DAYS}d / +${STUDY_FORWARD_12M_DAYS}d`, `Hit rate measures ${(STUDY_BIG_WINNER_RETURN * 100).toFixed(0)}%+ 12M gain`],
    ],
  },
];

export function ThresholdsTab() {
  return (
    <div className="space-y-6">
      <div className="border border-slate-200 bg-white px-5 py-4">
        <h2 className="text-base font-semibold text-slate-900">
          Named Threshold Constants
        </h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Every quantitative rule is defined as a named constant at the top of{' '}
          <code className="font-mono text-slate-800">src/lib/scannerConstants.ts</code> and{' '}
          <code className="font-mono text-slate-800">momentum_scanner.py</code>. Constants are fixed and not tuned to fit individual stocks.
        </p>
      </div>

      <div className="space-y-4">
        {THRESHOLD_GROUPS.map((group) => (
          <div key={group.section} className="border border-slate-200 bg-white">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
              <h3 className="text-xs font-semibold text-slate-900">
                {group.section}
              </h3>
            </div>
            <table className="w-full border-collapse text-left text-xs">
              <tbody className="divide-y divide-slate-200">
                {group.rows.map(([name, value, desc]) => (
                  <tr key={name}>
                    <td className="w-72 px-5 py-2.5 font-mono text-[11px] font-medium text-slate-900">
                      {name}
                    </td>
                    <td className="w-48 px-5 py-2.5 font-mono text-xs font-semibold text-teal-800 tabular-nums">
                      {value}
                    </td>
                    <td className="px-5 py-2.5 text-slate-600">{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}

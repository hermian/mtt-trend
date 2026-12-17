export interface IchimokuPoint {
  tenkan: number | null;
  kijun: number | null;
  /** 선행스팬1 (이미 +26봉 선행 이동 반영된 인덱스 기준) */
  spanA: number | null;
  /** 선행스팬2 (이미 +26봉 선행 이동 반영된 인덱스 기준) */
  spanB: number | null;
  /** 후행스팬 (-26봉 후행 이동 반영된 인덱스 기준) */
  chikou: number | null;
}

export interface IchimokuResult {
  dates: string[];
  points: IchimokuPoint[]; // length = input.length + displacement (future cloud)
}

function midpoint(
  bars: { high: number; low: number }[],
  endIdx: number,
  period: number
): number | null {
  if (endIdx < period - 1) return null;
  let hi = -Infinity;
  let lo = Infinity;
  for (let j = endIdx - period + 1; j <= endIdx; j++) {
    if (bars[j].high > hi) hi = bars[j].high;
    if (bars[j].low < lo) lo = bars[j].low;
  }
  return Number.isFinite(hi) && Number.isFinite(lo) ? (hi + lo) / 2 : null;
}

/**
 * 일목균형표 (9 / 26 / 52, 선행/후행 26봉) 계산.
 * 반환 points 길이는 bars.length + displacement(26) 이며,
 * 뒤의 26개는 마지막 봉 이후 미래 구름대(Span A/B)이다.
 */
export function calculateIchimoku(
  bars: { date: string; high: number; low: number; close: number }[],
  tenkanPeriod = 9,
  kijunPeriod = 26,
  spanBPeriod = 52,
  displacement = 26
): IchimokuResult {
  const n = bars.length;
  if (n === 0) return { dates: [], points: [] };

  const totalLen = n + displacement;
  const points: IchimokuPoint[] = Array.from({ length: totalLen }, () => ({
    tenkan: null,
    kijun: null,
    spanA: null,
    spanB: null,
    chikou: null,
  }));

  for (let i = 0; i < n; i++) {
    const t = midpoint(bars, i, tenkanPeriod);
    const k = midpoint(bars, i, kijunPeriod);
    const sb = midpoint(bars, i, spanBPeriod);

    points[i].tenkan = t;
    points[i].kijun = k;

    const fwd = i + displacement;
    if (fwd < totalLen) {
      points[fwd].spanA = t !== null && k !== null ? (t + k) / 2 : null;
      points[fwd].spanB = sb;
    }

    if (i >= displacement) {
      points[i - displacement].chikou = bars[i].close;
    }
  }

  return {
    dates: bars.map((b) => b.date),
    points,
  };
}

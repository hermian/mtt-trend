export interface RsiPoint {
  time: string;
  rsi: number;
}

export interface RsiConfig {
  period?: number; // 기본값 4
}

export interface RsiResult {
  points: RsiPoint[];
  series: { time: string; value: number }[];
}

/**
 * Calculates Wilder's RSI (Relative Strength Index).
 *
 * All N points are preserved (early warmup points use available changes)
 * to maintain 1:1 timeline alignment with lightweight-charts multi-pane sync.
 */
export function calculateRsi(
  rawPoints: { time: string; close: number }[],
  config: RsiConfig = {}
): RsiResult {
  const period = Math.max(1, Math.round(config.period ?? 4));

  if (!rawPoints || rawPoints.length === 0) {
    return { points: [], series: [] };
  }

  // Filter valid items
  const validPoints = rawPoints.filter(
    (p) => p.time && p.close != null && Number.isFinite(p.close)
  );

  const n = validPoints.length;
  if (n === 0) {
    return { points: [], series: [] };
  }

  const gains: number[] = new Array(n).fill(0);
  const losses: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const change = validPoints[i].close - validPoints[i - 1].close;
    if (change > 0) {
      gains[i] = change;
    } else {
      losses[i] = -change;
    }
  }

  const calcRsiVal = (ag: number, al: number): number => {
    if (ag + al === 0) return 50.0;
    if (al === 0) return 100.0;
    if (ag === 0) return 0.0;
    const rs = ag / al;
    return Number((100.0 - 100.0 / (1.0 + rs)).toFixed(2));
  };

  const points: RsiPoint[] = [];
  const series: { time: string; value: number }[] = [];

  // Index 0: baseline neutral (50.0)
  points.push({ time: validPoints[0].time, rsi: 50.0 });
  series.push({ time: validPoints[0].time, value: 50.0 });

  // 1 <= i < period: Warmup with available changes to keep timeline 1:1 aligned
  for (let i = 1; i < Math.min(period, n); i++) {
    let sumG = 0;
    let sumL = 0;
    for (let j = 1; j <= i; j++) {
      sumG += gains[j];
      sumL += losses[j];
    }
    const curAg = sumG / i;
    const curAl = sumL / i;
    const val = calcRsiVal(curAg, curAl);
    points.push({ time: validPoints[i].time, rsi: val });
    series.push({ time: validPoints[i].time, value: val });
  }

  // i >= period: Standard Wilder RSI
  if (period < n) {
    let sumG = 0;
    let sumL = 0;
    for (let j = 1; j <= period; j++) {
      sumG += gains[j];
      sumL += losses[j];
    }
    let avgGain = sumG / period;
    let avgLoss = sumL / period;
    const firstVal = calcRsiVal(avgGain, avgLoss);
    points.push({ time: validPoints[period].time, rsi: firstVal });
    series.push({ time: validPoints[period].time, value: firstVal });

    for (let i = period + 1; i < n; i++) {
      avgGain = (avgGain * (period - 1) + gains[i]) / period;
      avgLoss = (avgLoss * (period - 1) + losses[i]) / period;
      const rsiVal = calcRsiVal(avgGain, avgLoss);
      points.push({ time: validPoints[i].time, rsi: rsiVal });
      series.push({ time: validPoints[i].time, value: rsiVal });
    }
  }

  return { points, series };
}

export interface EmaInputPoint {
  time: string;
  close: number;
}

export interface EmaPoint {
  time: string;
  value: number;
}

/**
 * Calculates Exponential Moving Average (EMA) for a sorted time series.
 */
export function calculateEma(
  rawPoints: EmaInputPoint[],
  period: number
): EmaPoint[] {
  if (!rawPoints || rawPoints.length === 0 || period <= 0) return [];

  const valid = rawPoints.filter(
    (p) => p.time && p.close != null && Number.isFinite(p.close)
  );
  if (valid.length === 0) return [];

  const alpha = 2 / (period + 1);
  const result: EmaPoint[] = new Array(valid.length);
  let ema = valid[0].close;
  result[0] = { time: valid[0].time, value: ema };

  for (let i = 1; i < valid.length; i++) {
    ema = valid[i].close * alpha + ema * (1 - alpha);
    result[i] = { time: valid[i].time, value: ema };
  }

  return result;
}

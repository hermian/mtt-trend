export interface MansfieldInputPoint {
  time: string;
  close: number;
}

export interface MansfieldPoint {
  time: string;
  rs: number | null;
  benchmarkClose: number | null;
}

export type SeriesDataPoint =
  | { time: string; value: number }
  | { time: string };

export interface MansfieldResult {
  points: MansfieldPoint[];
  rsSeries: SeriesDataPoint[];
  benchmarkSeries: SeriesDataPoint[];
}

export function getMansfieldWindow(interval: string): number {
  switch (interval.toUpperCase()) {
    case "1D":
      return 200;
    case "1W":
      return 52;
    case "1M":
      return 12;
    case "1Q":
      return 4;
    case "1Y":
      return 2;
    default:
      return 200;
  }
}

/**
 * Calculates Mansfield Relative Strength vs benchmark index close.
 *
 * Preserves 1:1 bar alignment with stockPoints (emitting whitespace { time }
 * when a metric is not yet available) so lightweight-charts multi-pane logicalRange
 * stays synchronized without altering any other chart's length.
 */
export function calculateMansfieldRs(
  stockPoints: MansfieldInputPoint[],
  benchmarkPoints: { time: string; close: number }[],
  interval: string = "1D"
): MansfieldResult {
  if (!stockPoints || stockPoints.length === 0) {
    return { points: [], rsSeries: [], benchmarkSeries: [] };
  }

  const windowSize = getMansfieldWindow(interval);

  const benchSorted = [...benchmarkPoints]
    .filter((b) => b.time && b.close != null && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));

  const n = stockPoints.length;
  const benchCloseAtIdx: (number | null)[] = new Array(n).fill(null);

  let bIdx = 0;
  let lastBenchClose: number | null = null;
  for (let i = 0; i < n; i++) {
    const t = stockPoints[i].time;
    while (bIdx < benchSorted.length && benchSorted[bIdx].time <= t) {
      lastBenchClose = benchSorted[bIdx].close;
      bIdx++;
    }
    benchCloseAtIdx[i] = lastBenchClose;
  }

  // RP = (stockClose / benchmarkClose) * 100 & Rolling SMA(RP, windowSize)
  const rpValues: (number | null)[] = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const sc = stockPoints[i].close;
    const bc = benchCloseAtIdx[i];
    if (sc != null && Number.isFinite(sc) && bc != null && bc > 0) {
      rpValues[i] = (sc / bc) * 100;
    }
  }

  const rsValues: (number | null)[] = new Array(n).fill(null);
  const validRpQueue: number[] = [];
  let rpSum = 0;

  for (let i = 0; i < n; i++) {
    const rp = rpValues[i];
    if (rp === null) continue;
    validRpQueue.push(rp);
    rpSum += rp;
    if (validRpQueue.length > windowSize) {
      rpSum -= validRpQueue.shift()!;
    }
    if (validRpQueue.length >= Math.min(windowSize, 20) || validRpQueue.length === windowSize) {
      const sma = rpSum / validRpQueue.length;
      if (sma > 0) {
        rsValues[i] = Number(((rp / sma - 1) * 100).toFixed(2));
      }
    }
  }

  const points: MansfieldPoint[] = [];
  const rsSeries: SeriesDataPoint[] = [];
  const benchmarkSeries: SeriesDataPoint[] = [];

  for (let i = 0; i < n; i++) {
    const time = stockPoints[i].time;
    const rs = rsValues[i];
    const bc = benchCloseAtIdx[i];

    points.push({ time, rs, benchmarkClose: bc });
    rsSeries.push(rs !== null ? { time, value: rs } : { time });
    benchmarkSeries.push(bc !== null ? { time, value: bc } : { time });
  }

  return { points, rsSeries, benchmarkSeries };
}

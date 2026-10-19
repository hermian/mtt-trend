export interface AdxBar {
  time: string;
  high: number;
  low: number;
  close: number;
}

export interface AdxPoint {
  time: string;
  adx: number;
  pdi: number;
  mdi: number;
}

export interface AdxConfig {
  period?: number; // 기본 14 (Wilder's DMI / ADX 기본 주기)
}

export interface AdxResult {
  points: AdxPoint[];
  adxSeries: { time: string; value: number }[];
  pdiSeries: { time: string; value: number }[];
  mdiSeries: { time: string; value: number }[];
}

/**
 * Calculates Wilder's DMI & ADX:
 * - True Range (TR)
 * - +DM (Positive Directional Movement)
 * - -DM (Negative Directional Movement)
 * - Smoothed using Wilder's RMA (period 14)
 * - +DI (PDI) = (+DM_smooth / TR_smooth) * 100
 * - -DI (MDI) = (-DM_smooth / TR_smooth) * 100
 * - DX = (|PDI - MDI| / (PDI + MDI)) * 100
 * - ADX = Wilder's RMA(DX, period)
 */
export function calculateAdx(
  bars: AdxBar[],
  config: AdxConfig = {}
): AdxResult {
  const period = config.period ?? 14;

  if (!bars || bars.length === 0) {
    return { points: [], adxSeries: [], pdiSeries: [], mdiSeries: [] };
  }

  const validBars = bars.filter(
    (b) =>
      b &&
      b.time &&
      b.high != null &&
      b.low != null &&
      b.close != null &&
      Number.isFinite(b.high) &&
      Number.isFinite(b.low) &&
      Number.isFinite(b.close)
  );

  const n = validBars.length;
  if (n === 0) {
    return { points: [], adxSeries: [], pdiSeries: [], mdiSeries: [] };
  }

  const tr: number[] = new Array(n);
  const plusDm: number[] = new Array(n);
  const minusDm: number[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const cur = validBars[i];
    if (i === 0) {
      tr[i] = cur.high - cur.low;
      plusDm[i] = 0;
      minusDm[i] = 0;
    } else {
      const prev = validBars[i - 1];
      const hDiff = cur.high - prev.high;
      const lDiff = prev.low - cur.low;

      plusDm[i] = hDiff > lDiff && hDiff > 0 ? hDiff : 0;
      minusDm[i] = lDiff > hDiff && lDiff > 0 ? lDiff : 0;

      tr[i] = Math.max(
        cur.high - cur.low,
        Math.abs(cur.high - prev.close),
        Math.abs(cur.low - prev.close)
      );
    }
  }

  // Wilder's RMA smoothing for TR, plusDm, minusDm
  const smoothTr: number[] = new Array(n);
  const smoothPlusDm: number[] = new Array(n);
  const smoothMinusDm: number[] = new Array(n);

  let sumTr = 0;
  let sumPlus = 0;
  let sumMinus = 0;

  for (let i = 0; i < n; i++) {
    if (i < period) {
      sumTr += tr[i];
      sumPlus += plusDm[i];
      sumMinus += minusDm[i];
      smoothTr[i] = sumTr / (i + 1);
      smoothPlusDm[i] = sumPlus / (i + 1);
      smoothMinusDm[i] = sumMinus / (i + 1);
    } else {
      smoothTr[i] = (smoothTr[i - 1] * (period - 1) + tr[i]) / period;
      smoothPlusDm[i] = (smoothPlusDm[i - 1] * (period - 1) + plusDm[i]) / period;
      smoothMinusDm[i] = (smoothMinusDm[i - 1] * (period - 1) + minusDm[i]) / period;
    }
  }

  const pdi: number[] = new Array(n);
  const mdi: number[] = new Array(n);
  const dx: number[] = new Array(n);

  for (let i = 0; i < n; i++) {
    const trVal = smoothTr[i];
    pdi[i] = trVal > 0 ? (smoothPlusDm[i] / trVal) * 100 : 0;
    mdi[i] = trVal > 0 ? (smoothMinusDm[i] / trVal) * 100 : 0;

    const diSum = pdi[i] + mdi[i];
    const diDiff = Math.abs(pdi[i] - mdi[i]);
    dx[i] = diSum > 0 ? (diDiff / diSum) * 100 : 0;
  }

  // Wilder's RMA smoothing on DX for ADX
  const adx: number[] = new Array(n);
  let sumDx = 0;

  for (let i = 0; i < n; i++) {
    if (i < period) {
      sumDx += dx[i];
      adx[i] = sumDx / (i + 1);
    } else {
      adx[i] = (adx[i - 1] * (period - 1) + dx[i]) / period;
    }
  }

  const points: AdxPoint[] = [];
  const adxSeries: { time: string; value: number }[] = [];
  const pdiSeries: { time: string; value: number }[] = [];
  const mdiSeries: { time: string; value: number }[] = [];

  for (let i = 0; i < n; i++) {
    const time = validBars[i].time;
    const adxVal = Number(adx[i].toFixed(2));
    const pdiVal = Number(pdi[i].toFixed(2));
    const mdiVal = Number(mdi[i].toFixed(2));

    points.push({ time, adx: adxVal, pdi: pdiVal, mdi: mdiVal });
    adxSeries.push({ time, value: adxVal });
    pdiSeries.push({ time, value: pdiVal });
    mdiSeries.push({ time, value: mdiVal });
  }

  return { points, adxSeries, pdiSeries, mdiSeries };
}

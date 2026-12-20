/**
 * Tom Williams VSA (Volume Spread Analysis) — Effort, Result & Confirmation.
 *
 * Rules:
 * 1. Effort: volume >= volMult * SMA(volume, volMaPeriod)  (default 2.0x, 20 bars)
 * 2. Result: range (high - low) >= rangeMult * SMA(range, rangeMaPeriod) (default 1.5x, 20 bars)
 *    - Strength candidate (long): closePos >= 2/3 (upper third close)
 *    - Supply candidate (short, close < EMA200): closePos <= 1/3 (lower third close)
 * 3. Confirmation (within confirmBars, default 5):
 *    - Long B: close > candidate.high (invalidated if low < candidate.low first)
 *    - Short S: close < candidate.low (invalidated if high > candidate.high first)
 * 4. Exit:
 *    - Buying Climax (BC): new N-bar high + effort + closePos <= 0.5
 *    - Fallback: close < prior N-bar lowest low, or low <= stopPrice
 *    - Stopping Volume (SV) for short: new N-bar low + effort + closePos >= 2/3
 */

export interface VsaOhlcvBar {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface VsaConfig {
  volMaPeriod: number;
  volMult: number;
  rangeMaPeriod: number;
  rangeMult: number;
  confirmBars: number;
  exitLookback: number;
  showShort: boolean;
}

export const DEFAULT_VSA_CONFIG: VsaConfig = {
  volMaPeriod: 20,
  volMult: 2.0,
  rangeMaPeriod: 20,
  rangeMult: 1.5,
  confirmBars: 5,
  exitLookback: 20,
  showShort: false,
};

export type VsaSignalKind =
  | "strength_candidate"
  | "buy_confirm"
  | "buying_climax"
  | "long_stop"
  | "long_exit"
  | "supply_candidate"
  | "sell_confirm"
  | "stopping_volume"
  | "short_stop"
  | "short_exit";

export interface VsaSignalEvent {
  time: string;
  kind: VsaSignalKind;
  price: number;
  stopPrice?: number;
  stopDistPct?: number;
}

export type VsaSegmentKind = "confirm_long" | "stop_long" | "confirm_short" | "stop_short";

export interface VsaSegment {
  kind: VsaSegmentKind;
  startTime: string;
  endTime: string;
  price: number;
  active: boolean;
}

export type VsaPositionState = "idle" | "pending_long" | "in_long" | "pending_short" | "in_short";

export interface VsaBarStat {
  time: string;
  volRatio: number | null;
  rangeRatio: number | null;
  closePos: number;
  ema200: number | null;
  state: VsaPositionState;
  activeConfirmPrice: number | null;
  activeStopPrice: number | null;
  stopDistPct: number | null;
}

export interface VsaResult {
  signals: VsaSignalEvent[];
  segments: VsaSegment[];
  statsByTime: Map<string, VsaBarStat>;
}

function computeSma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function computeEma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let ema = sum / period;
  out[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = (values[i] - ema) * k + ema;
    out[i] = ema;
  }
  return out;
}

export function computeVsaSignals(
  bars: VsaOhlcvBar[],
  partialConfig?: Partial<VsaConfig>
): VsaResult {
  const cfg: VsaConfig = { ...DEFAULT_VSA_CONFIG, ...partialConfig };
  const n = bars.length;
  const signals: VsaSignalEvent[] = [];
  const segments: VsaSegment[] = [];
  const statsByTime = new Map<string, VsaBarStat>();

  if (n === 0) {
    return { signals, segments, statsByTime };
  }

  const volumes = bars.map((b) => Math.max(0, b.volume || 0));
  const ranges = bars.map((b) => Math.max(0, b.high - b.low));
  const closes = bars.map((b) => b.close);

  const volMa = computeSma(volumes, cfg.volMaPeriod);
  const rangeMa = computeSma(ranges, cfg.rangeMaPeriod);
  const ema200 = computeEma(closes, 200);

  // Long state
  let longState: "idle" | "pending" | "in_pos" = "idle";
  let pendingLong: { idx: number; time: string; high: number; low: number } | null = null;
  let activeLong: { entryTime: string; stopPrice: number } | null = null;

  // Short state (optional)
  let shortState: "idle" | "pending" | "in_pos" = "idle";
  let pendingShort: { idx: number; time: string; high: number; low: number } | null = null;
  let activeShort: { entryTime: string; stopPrice: number } | null = null;

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    const vMa = volMa[i];
    const rMa = rangeMa[i];
    const range = ranges[i];
    const volRatio = vMa && vMa > 0 ? volumes[i] / vMa : null;
    const rangeRatio = rMa && rMa > 0 ? range / rMa : null;
    const closePos = range > 0 ? (b.close - b.low) / range : 0.5;
    const hasEffort = volRatio !== null && volRatio >= cfg.volMult;
    const isWide = rangeRatio !== null && rangeRatio >= cfg.rangeMult;

    // --- LONG STATE MACHINE ---
    if (longState === "in_pos" && activeLong) {
      let exited = false;
      // 1. Stop loss hit
      if (b.low <= activeLong.stopPrice) {
        segments.push({
          kind: "stop_long",
          startTime: activeLong.entryTime,
          endTime: b.time,
          price: activeLong.stopPrice,
          active: false,
        });
        signals.push({ time: b.time, kind: "long_stop", price: activeLong.stopPrice });
        exited = true;
      } else {
        // 2. Buying Climax: new exitLookback-bar high + effort + lower-half close
        const lbStart = Math.max(0, i - cfg.exitLookback + 1);
        let maxHigh = -Infinity;
        for (let j = lbStart; j <= i; j++) {
          if (bars[j].high > maxHigh) maxHigh = bars[j].high;
        }
        const isNewHigh = b.high >= maxHigh;
        if (isNewHigh && hasEffort && closePos <= 0.5) {
          segments.push({
            kind: "stop_long",
            startTime: activeLong.entryTime,
            endTime: b.time,
            price: activeLong.stopPrice,
            active: false,
          });
          signals.push({ time: b.time, kind: "buying_climax", price: b.close });
          exited = true;
        } else if (i >= cfg.exitLookback) {
          // 3. Fallback exit: close below lowest low of prior exitLookback bars
          let minLow = Infinity;
          for (let j = i - cfg.exitLookback; j < i; j++) {
            if (bars[j].low < minLow) minLow = bars[j].low;
          }
          if (b.close < minLow) {
            segments.push({
              kind: "stop_long",
              startTime: activeLong.entryTime,
              endTime: b.time,
              price: activeLong.stopPrice,
              active: false,
            });
            signals.push({ time: b.time, kind: "long_exit", price: b.close });
            exited = true;
          }
        }
      }

      if (exited) {
        longState = "idle";
        activeLong = null;
      }
    } else if (longState === "pending" && pendingLong) {
      if (b.low < pendingLong.low) {
        // Invalidated before confirmation
        segments.push({
          kind: "confirm_long",
          startTime: pendingLong.time,
          endTime: b.time,
          price: pendingLong.high,
          active: false,
        });
        longState = "idle";
        pendingLong = null;
      } else if (b.close > pendingLong.high) {
        // Confirmed BUY (B)
        segments.push({
          kind: "confirm_long",
          startTime: pendingLong.time,
          endTime: b.time,
          price: pendingLong.high,
          active: false,
        });
        const stopDistPct = b.close > 0 ? ((pendingLong.low - b.close) / b.close) * 100 : 0;
        signals.push({
          time: b.time,
          kind: "buy_confirm",
          price: b.close,
          stopPrice: pendingLong.low,
          stopDistPct,
        });
        longState = "in_pos";
        activeLong = { entryTime: b.time, stopPrice: pendingLong.low };
        pendingLong = null;
      } else if (i - pendingLong.idx >= cfg.confirmBars) {
        // Expired without breakout
        segments.push({
          kind: "confirm_long",
          startTime: pendingLong.time,
          endTime: b.time,
          price: pendingLong.high,
          active: false,
        });
        longState = "idle";
        pendingLong = null;
      }
    }

    // Check new strength candidate if idle
    if (longState === "idle" && hasEffort && isWide && closePos >= 2 / 3) {
      signals.push({
        time: b.time,
        kind: "strength_candidate",
        price: b.low,
        stopPrice: b.low,
      });
      longState = "pending";
      pendingLong = { idx: i, time: b.time, high: b.high, low: b.low };
    }

    // --- SHORT / SUPPLY STATE MACHINE (OPTIONAL) ---
    if (cfg.showShort) {
      if (shortState === "in_pos" && activeShort) {
        let exited = false;
        if (b.high >= activeShort.stopPrice) {
          segments.push({
            kind: "stop_short",
            startTime: activeShort.entryTime,
            endTime: b.time,
            price: activeShort.stopPrice,
            active: false,
          });
          signals.push({ time: b.time, kind: "short_stop", price: activeShort.stopPrice });
          exited = true;
        } else {
          const lbStart = Math.max(0, i - cfg.exitLookback + 1);
          let minLow = Infinity;
          for (let j = lbStart; j <= i; j++) {
            if (bars[j].low < minLow) minLow = bars[j].low;
          }
          const isNewLow = b.low <= minLow;
          if (isNewLow && hasEffort && closePos >= 2 / 3) {
            segments.push({
              kind: "stop_short",
              startTime: activeShort.entryTime,
              endTime: b.time,
              price: activeShort.stopPrice,
              active: false,
            });
            signals.push({ time: b.time, kind: "stopping_volume", price: b.close });
            exited = true;
          } else if (i >= cfg.exitLookback) {
            let maxHigh = -Infinity;
            for (let j = i - cfg.exitLookback; j < i; j++) {
              if (bars[j].high > maxHigh) maxHigh = bars[j].high;
            }
            if (b.close > maxHigh) {
              segments.push({
                kind: "stop_short",
                startTime: activeShort.entryTime,
                endTime: b.time,
                price: activeShort.stopPrice,
                active: false,
              });
              signals.push({ time: b.time, kind: "short_exit", price: b.close });
              exited = true;
            }
          }
        }
        if (exited) {
          shortState = "idle";
          activeShort = null;
        }
      } else if (shortState === "pending" && pendingShort) {
        if (b.high > pendingShort.high) {
          segments.push({
            kind: "confirm_short",
            startTime: pendingShort.time,
            endTime: b.time,
            price: pendingShort.low,
            active: false,
          });
          shortState = "idle";
          pendingShort = null;
        } else if (b.close < pendingShort.low) {
          segments.push({
            kind: "confirm_short",
            startTime: pendingShort.time,
            endTime: b.time,
            price: pendingShort.low,
            active: false,
          });
          const stopDistPct = b.close > 0 ? ((pendingShort.high - b.close) / b.close) * 100 : 0;
          signals.push({
            time: b.time,
            kind: "sell_confirm",
            price: b.close,
            stopPrice: pendingShort.high,
            stopDistPct,
          });
          shortState = "in_pos";
          activeShort = { entryTime: b.time, stopPrice: pendingShort.high };
          pendingShort = null;
        } else if (i - pendingShort.idx >= cfg.confirmBars) {
          segments.push({
            kind: "confirm_short",
            startTime: pendingShort.time,
            endTime: b.time,
            price: pendingShort.low,
            active: false,
          });
          shortState = "idle";
          pendingShort = null;
        }
      }

      const belowEma200 = ema200[i] !== null && b.close < (ema200[i] as number);
      if (shortState === "idle" && belowEma200 && hasEffort && isWide && closePos <= 1 / 3) {
        signals.push({
          time: b.time,
          kind: "supply_candidate",
          price: b.high,
          stopPrice: b.high,
        });
        shortState = "pending";
        pendingShort = { idx: i, time: b.time, high: b.high, low: b.low };
      }
    }

    // Record per-bar telemetry for HUD
    let state: VsaPositionState = "idle";
    let activeConfirmPrice: number | null = null;
    let activeStopPrice: number | null = null;

    if (longState === "in_pos" && activeLong) {
      state = "in_long";
      activeStopPrice = activeLong.stopPrice;
    } else if (longState === "pending" && pendingLong) {
      state = "pending_long";
      activeConfirmPrice = pendingLong.high;
      activeStopPrice = pendingLong.low;
    } else if (shortState === "in_pos" && activeShort) {
      state = "in_short";
      activeStopPrice = activeShort.stopPrice;
    } else if (shortState === "pending" && pendingShort) {
      state = "pending_short";
      activeConfirmPrice = pendingShort.low;
      activeStopPrice = pendingShort.high;
    }

    const stopDistPct =
      activeStopPrice !== null && b.close > 0
        ? ((activeStopPrice - b.close) / b.close) * 100
        : null;

    statsByTime.set(b.time, {
      time: b.time,
      volRatio,
      rangeRatio,
      closePos,
      ema200: ema200[i],
      state,
      activeConfirmPrice,
      activeStopPrice,
      stopDistPct,
    });
  }

  // Close still-open active segments at the latest bar
  const lastTime = bars[n - 1].time;
  if (longState === "pending" && pendingLong) {
    segments.push({
      kind: "confirm_long",
      startTime: pendingLong.time,
      endTime: lastTime,
      price: pendingLong.high,
      active: true,
    });
  } else if (longState === "in_pos" && activeLong) {
    segments.push({
      kind: "stop_long",
      startTime: activeLong.entryTime,
      endTime: lastTime,
      price: activeLong.stopPrice,
      active: true,
    });
  }
  if (cfg.showShort) {
    if (shortState === "pending" && pendingShort) {
      segments.push({
        kind: "confirm_short",
        startTime: pendingShort.time,
        endTime: lastTime,
        price: pendingShort.low,
        active: true,
      });
    } else if (shortState === "in_pos" && activeShort) {
      segments.push({
        kind: "stop_short",
        startTime: activeShort.entryTime,
        endTime: lastTime,
        price: activeShort.stopPrice,
        active: true,
      });
    }
  }

  return { signals, segments, statsByTime };
}

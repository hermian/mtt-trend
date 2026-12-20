import { describe, it, expect } from "vitest";
import { computeVsaSignals, type VsaOhlcvBar } from "../vsa";

function makeBaseBars(count: number, startDay = 1): VsaOhlcvBar[] {
  const bars: VsaOhlcvBar[] = [];
  for (let i = 0; i < count; i++) {
    const d = startDay + i;
    const month = 1 + Math.floor((d - 1) / 28);
    const day = 1 + ((d - 1) % 28);
    const time = `2026-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    bars.push({
      time,
      open: 100,
      high: 102,
      low: 98,
      close: 100,
      volume: 1000,
    });
  }
  return bars;
}

describe("Tom Williams VSA (computeVsaSignals)", () => {
  it("invalidates strength candidate if low breaks before confirmation (Dogecoin Mar 2 case)", () => {
    const bars = makeBaseBars(25);
    // Bar 20: Strength candidate (vol 3000 >= 2x, range 10 >= 1.5x, closePos = 0.9 >= 2/3)
    bars[20] = { ...bars[20], open: 100, high: 110, low: 100, close: 109, volume: 3000 };
    // Bar 21: Breaks candidate low (98 < 100) before closing above 110
    bars[21] = { ...bars[21], open: 108, high: 109, low: 98, close: 99, volume: 1200 };

    const res = computeVsaSignals(bars);
    const kinds = res.signals.map((s) => s.kind);
    expect(kinds).toContain("strength_candidate");
    expect(kinds).not.toContain("buy_confirm");
  });

  it("confirms B within 5 bars and exits on Buying Climax (BC)", () => {
    const bars = makeBaseBars(30);
    // Bar 20: Strength candidate (high=110, low=100)
    bars[20] = { ...bars[20], open: 100, high: 110, low: 100, close: 109, volume: 3000 };
    // Bar 21-22: Consolidation inside [100, 110]
    bars[21] = { ...bars[21], open: 108, high: 109, low: 104, close: 107, volume: 1000 };
    bars[22] = { ...bars[22], open: 107, high: 110, low: 105, close: 109.5, volume: 1000 };
    // Bar 23: Close > 110 -> B confirm!
    bars[23] = { ...bars[23], open: 109.5, high: 115, low: 109, close: 114, volume: 1500 };
    // Bar 24: Uptrend
    bars[24] = { ...bars[24], open: 114, high: 122, low: 113, close: 121, volume: 1200 };
    // Bar 25: Buying Climax — new 20-bar high (135), huge volume (4000 >= 2x), lower-half close (124 <= 127.5)
    bars[25] = { ...bars[25], open: 121, high: 135, low: 120, close: 124, volume: 4000 };

    const res = computeVsaSignals(bars);
    const bSignal = res.signals.find((s) => s.kind === "buy_confirm");
    const bcSignal = res.signals.find((s) => s.kind === "buying_climax");

    expect(bSignal).toBeDefined();
    expect(bSignal?.time).toBe(bars[23].time);
    expect(bSignal?.stopPrice).toBe(100);
    expect(bcSignal).toBeDefined();
    expect(bcSignal?.time).toBe(bars[25].time);

    // Confirm and stop segments created
    expect(res.segments.some((s) => s.kind === "confirm_long")).toBe(true);
    expect(res.segments.some((s) => s.kind === "stop_long")).toBe(true);
  });

  it("emits supply/short S signal only when showShort=true and close < EMA200", () => {
    const bars = makeBaseBars(210);
    // Keep price trending down below EMA200 (~100)
    for (let i = 195; i < 210; i++) {
      bars[i] = { ...bars[i], open: 85, high: 87, low: 83, close: 85, volume: 1000 };
    }
    // Bar 205: Supply candidate (close < EMA200, vol 3500 >= 2x, range 12 >= 1.5x, closePos = 0.08 <= 1/3)
    bars[205] = { ...bars[205], open: 86, high: 87, low: 75, close: 76, volume: 3500 };
    // Bar 206: Close < 75 -> S confirm
    bars[206] = { ...bars[206], open: 76, high: 77, low: 70, close: 71, volume: 1500 };

    const resOff = computeVsaSignals(bars, { showShort: false });
    expect(resOff.signals.some((s) => s.kind === "sell_confirm")).toBe(false);

    const resOn = computeVsaSignals(bars, { showShort: true });
    expect(resOn.signals.some((s) => s.kind === "supply_candidate")).toBe(true);
    expect(resOn.signals.some((s) => s.kind === "sell_confirm")).toBe(true);
  });
});

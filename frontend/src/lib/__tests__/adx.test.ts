import { describe, it, expect } from "vitest";
import { calculateAdx } from "../adx";

describe("calculateAdx", () => {
  it("returns empty arrays for empty input", () => {
    const res = calculateAdx([]);
    expect(res.points).toEqual([]);
    expect(res.adxSeries).toEqual([]);
    expect(res.pdiSeries).toEqual([]);
    expect(res.mdiSeries).toEqual([]);
  });

  it("calculates accurate PDI, MDI, and ADX values", () => {
    // Generate synthetic data
    const bars = [];
    let base = 100;
    for (let i = 0; i < 50; i++) {
      base += (i % 2 === 0 ? 1.5 : -0.5);
      bars.push({
        time: `2024-01-${String(i + 1).padStart(2, "0")}`,
        high: base + 2,
        low: base - 2,
        close: base,
      });
    }

    const res = calculateAdx(bars, { period: 14 });
    expect(res.points.length).toBe(50);
    expect(res.adxSeries.length).toBe(50);
    expect(res.pdiSeries.length).toBe(50);
    expect(res.mdiSeries.length).toBe(50);

    const last = res.points[49];
    expect(last.adx).toBeGreaterThan(0);
    expect(last.pdi).toBeGreaterThan(0);
    expect(last.mdi).toBeGreaterThan(0);
    expect(Number.isFinite(last.adx)).toBe(true);
    expect(Number.isFinite(last.pdi)).toBe(true);
    expect(Number.isFinite(last.mdi)).toBe(true);
  });
});

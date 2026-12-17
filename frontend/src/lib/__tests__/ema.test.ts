import { describe, it, expect } from "vitest";
import { calculateEma } from "../ema";

describe("calculateEma", () => {
  it("computes EMA matching standard smoothing factor 2/(N+1)", () => {
    const input = [
      { time: "2026-01-01", close: 100 },
      { time: "2026-01-02", close: 110 },
      { time: "2026-01-03", close: 120 },
    ];
    const res = calculateEma(input, 5);
    const alpha = 2 / 6;
    const e1 = 100;
    const e2 = 110 * alpha + e1 * (1 - alpha);
    const e3 = 120 * alpha + e2 * (1 - alpha);
    expect(res).toHaveLength(3);
    expect(res[0].value).toBeCloseTo(e1, 6);
    expect(res[1].value).toBeCloseTo(e2, 6);
    expect(res[2].value).toBeCloseTo(e3, 6);
  });

  it("returns empty array for empty or invalid input", () => {
    expect(calculateEma([], 20)).toEqual([]);
    expect(calculateEma([{ time: "2026-01-01", close: 100 }], 0)).toEqual([]);
  });
});

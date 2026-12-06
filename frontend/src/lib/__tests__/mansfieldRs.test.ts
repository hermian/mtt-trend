import { describe, it, expect } from "vitest";
import { calculateMansfieldRs, getMansfieldWindow } from "../mansfieldRs";

describe("calculateMansfieldRs", () => {
  it("maps intervals to expected Mansfield windows", () => {
    expect(getMansfieldWindow("1D")).toBe(200);
    expect(getMansfieldWindow("1W")).toBe(52);
    expect(getMansfieldWindow("1M")).toBe(12);
    expect(getMansfieldWindow("1Q")).toBe(4);
    expect(getMansfieldWindow("1Y")).toBe(2);
  });

  it("preserves 1:1 length with stockPoints and computes positive Mansfield RS when outperforming benchmark", () => {
    const stock = Array.from({ length: 30 }, (_, i) => ({
      time: `2026-01-${String(i + 1).padStart(2, "0")}`,
      close: 100 + i * 2,
    }));
    const bench = Array.from({ length: 30 }, (_, i) => ({
      time: `2026-01-${String(i + 1).padStart(2, "0")}`,
      close: 1000,
    }));

    const res = calculateMansfieldRs(stock, bench, "1D");
    expect(res.points.length).toBe(30);
    expect(res.rsSeries.length).toBe(30);
    expect(res.benchmarkSeries.length).toBe(30);

    const last = res.points[res.points.length - 1];
    expect(last.rs).not.toBeNull();
    expect(last.rs!).toBeGreaterThan(0);
    expect(last.benchmarkClose).toBe(1000);
  });
});

import { describe, it, expect } from "vitest";
import { calculateRsi } from "../rsi";

describe("calculateRsi", () => {
  it("returns empty results for empty data", () => {
    expect(calculateRsi([])).toEqual({ points: [], series: [] });
  });

  it("preserves exact 1:1 length for timeline alignment", () => {
    const raw = [
      { time: "2024-01-01", close: 100 },
      { time: "2024-01-02", close: 105 },
    ];
    const res = calculateRsi(raw, { period: 4 });
    expect(res.points.length).toBe(2);
    expect(res.series.length).toBe(2);
    expect(res.points[0].time).toBe("2024-01-01");
    expect(res.points[1].time).toBe("2024-01-02");
  });

  it("calculates 100 RSI for consecutive gain days", () => {
    const raw = [
      { time: "2024-01-01", close: 100 },
      { time: "2024-01-02", close: 102 },
      { time: "2024-01-03", close: 104 },
      { time: "2024-01-04", close: 106 },
      { time: "2024-01-05", close: 108 },
      { time: "2024-01-06", close: 110 },
    ];
    const res = calculateRsi(raw, { period: 4 });
    expect(res.points.length).toBe(6);
    expect(res.points[4].rsi).toBe(100);
    expect(res.points[5].rsi).toBe(100);
  });

  it("calculates 0 RSI for consecutive loss days", () => {
    const raw = [
      { time: "2024-01-01", close: 100 },
      { time: "2024-01-02", close: 98 },
      { time: "2024-01-03", close: 96 },
      { time: "2024-01-04", close: 94 },
      { time: "2024-01-05", close: 92 },
    ];
    const res = calculateRsi(raw, { period: 4 });
    expect(res.points.length).toBe(5);
    expect(res.points[4].rsi).toBe(0);
  });

  it("calculates 50 RSI when no price changes occur", () => {
    const raw = [
      { time: "2024-01-01", close: 100 },
      { time: "2024-01-02", close: 100 },
      { time: "2024-01-03", close: 100 },
      { time: "2024-01-04", close: 100 },
      { time: "2024-01-05", close: 100 },
    ];
    const res = calculateRsi(raw, { period: 4 });
    expect(res.points.length).toBe(5);
    expect(res.points[4].rsi).toBe(50);
  });

  it("calculates correct Wilder smoothing with default period 4", () => {
    const raw = [
      { time: "2024-01-01", close: 100 },
      { time: "2024-01-02", close: 105 },
      { time: "2024-01-03", close: 100 },
      { time: "2024-01-04", close: 105 },
      { time: "2024-01-05", close: 100 },
      { time: "2024-01-06", close: 110 },
    ];
    const res = calculateRsi(raw, { period: 4 });
    expect(res.points.length).toBe(6);
    expect(res.points[4].rsi).toBe(50);
    expect(res.points[5].rsi).toBe(70);
  });

  it("supports custom period parameter and maintains full array length", () => {
    const raw = Array.from({ length: 20 }, (_, i) => ({
      time: `2024-01-${String(i + 1).padStart(2, "0")}`,
      close: 100 + (i % 2 === 0 ? 2 : -1),
    }));
    const res = calculateRsi(raw, { period: 14 });
    expect(res.points.length).toBe(20);
    expect(res.series.length).toBe(20);
    expect(res.points[0].time).toBe("2024-01-01");
    expect(res.points[19].time).toBe("2024-01-20");
  });
});

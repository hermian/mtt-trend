import { describe, it, expect } from "vitest";
import { alignMacroSeries } from "../macroOverlay";
import type { MacroDataPoint } from "@/lib/api";

describe("alignMacroSeries", () => {
  it("returns empty array when inputs are empty", () => {
    expect(alignMacroSeries([], [], "high_yield")).toEqual([]);
    expect(alignMacroSeries(["2026-12-18"], [], "high_yield")).toEqual([]);
  });

  it("aligns daily bars and skips leading gaps before first observation", () => {
    const dates = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"];
    const macro: MacroDataPoint[] = [
      { date: "2026-12-15", high_yield: 3.91 },
      // 2026-12-16 missing -> carries 3.91
      { date: "2026-12-17", high_yield: 3.71 },
    ];
    expect(alignMacroSeries(dates, macro, "high_yield")).toEqual([
      { time: "2026-12-15", value: 3.91 },
      { time: "2026-12-16", value: 3.91 },
      { time: "2026-12-17", value: 3.71 },
    ]);
  });

  it("uses last non-null observation within each weekly bar", () => {
    const weeklyDates = ["2026-12-07", "2026-12-14", "2026-12-21"];
    const macro: MacroDataPoint[] = [
      { date: "2026-12-07", high_yield: 3.63 },
      { date: "2026-12-11", high_yield: 3.80 },
      { date: "2026-12-14", high_yield: 3.85 },
      { date: "2026-12-18", high_yield: 3.65 },
      { date: "2026-12-20", high_yield: undefined },
      { date: "2026-12-21", high_yield: 3.57 },
      { date: "2026-12-22", high_yield: 3.58 },
    ];
    expect(alignMacroSeries(weeklyDates, macro, "high_yield")).toEqual([
      { time: "2026-12-07", value: 3.80 },
      { time: "2026-12-14", value: 3.65 },
      { time: "2026-12-21", value: 3.58 },
    ]);
  });
});

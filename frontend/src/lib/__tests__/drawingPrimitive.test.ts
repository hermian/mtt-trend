import { describe, expect, it } from "vitest";
import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import type { ChartDrawingResponse } from "@/lib/api";
import {
  computeDraggedPoints,
  computeMeasureMetrics,
  hitTestDrawingDetail,
  logicalIndexToDate,
  resolveDateIndex,
  resolveLogicalIndex,
  type DragPointSnapshot,
} from "../drawingPrimitive";

const DATES = [
  "2026-01-01",
  "2026-01-02",
  "2026-01-03",
  "2026-01-04",
  "2026-01-05",
  "2026-01-06",
  "2026-01-07",
  "2026-01-08",
  "2026-01-09",
  "2026-01-10",
];

// Simple linear coordinate space: x = idx * 100, y = 1000 - price
function makeMockChartAndSeries(paneWidth = 1000) {
  const chart = {
    timeScale: () => ({
      width: () => paneWidth,
      timeToCoordinate: (t: unknown) => {
        const idx = DATES.indexOf(String(t));
        return idx >= 0 ? idx * 100 : null;
      },
      logicalToCoordinate: (l: number) => l * 100,
    }),
  } as unknown as IChartApi;

  const series = {
    priceToCoordinate: (price: number) => 1000 - price,
  } as unknown as ISeriesApi<SeriesType>;

  return { chart, series };
}

function makeDrawing(
  overrides: Partial<ChartDrawingResponse> & Pick<ChartDrawingResponse, "id" | "drawing_type" | "points">
): ChartDrawingResponse {
  return {
    market_or_symbol: "005930",
    collapsed: false,
    color: "#38bdf8",
    line_width: 2,
    extend_right: false,
    interval_mask: "ALL",
    ...overrides,
  };
}

describe("drawingPrimitive hit-testing & drag math", () => {
  it("resolves exact, missing, and out-of-range dates to indices", () => {
    expect(resolveDateIndex("2026-01-05", DATES)).toBe(4);
    expect(resolveDateIndex("2025-12-01", DATES)).toBe(0);
    expect(resolveDateIndex("2026-02-01", DATES)).toBe(9);
    expect(resolveDateIndex("2026-01-05", [])).toBe(-1);
  });

  it("prioritizes handles over body and supports extend_right on trendline and channel", () => {
    const { chart, series } = makeMockChartAndSeries(1000);
    const trend = makeDrawing({
      id: "t1",
      drawing_type: "trendline",
      extend_right: true,
      points: [
        { time: "2026-01-02", price: 200 }, // x=100, y=800
        { time: "2026-01-04", price: 400 }, // x=300, y=600
      ],
    });
    const channel = makeDrawing({
      id: "c1",
      drawing_type: "channel",
      extend_right: true,
      points: [
        { time: "2026-01-02", price: 500 }, // x=100, y=500
        { time: "2026-01-04", price: 500 }, // x=300, y=500
        { time: "2026-01-03", price: 600 }, // x=200, y=400 (dy = -100)
      ],
    });

    // Endpoint handle hit on trendline
    expect(hitTestDrawingDetail(302, 598, [trend], chart, series, DATES)).toEqual({
      drawingId: "t1",
      handleIndex: 1,
    });

    // Extended ray body hit on trendline (x=500 -> y=400)
    expect(hitTestDrawingDetail(500, 400, [trend], chart, series, DATES)).toEqual({
      drawingId: "t1",
      handleIndex: null,
    });

    // Channel handle 2 (width control)
    expect(hitTestDrawingDetail(200, 400, [channel], chart, series, DATES)).toEqual({
      drawingId: "c1",
      handleIndex: 2,
    });

    // Channel extended parallel line hit (x=700, y=400) and midline (x=700, y=450)
    expect(hitTestDrawingDetail(700, 400, [channel], chart, series, DATES)).toEqual({
      drawingId: "c1",
      handleIndex: null,
    });
    expect(hitTestDrawingDetail(700, 450, [channel], chart, series, DATES)).toEqual({
      drawingId: "c1",
      handleIndex: null,
    });

    // Fib upside extension hit (low=200, high=400, range=200 => 1.618x = 200 + 323.6 = 523.6 => y=476.4)
    const fib = makeDrawing({
      id: "f1",
      drawing_type: "fib",
      points: [
        { time: "2026-01-02", price: 400 },
        { time: "2026-01-04", price: 200 },
      ],
    });
    expect(hitTestDrawingDetail(200, 1000 - 523.6, [fib], chart, series, DATES)).toEqual({
      drawingId: "f1",
      handleIndex: null,
    });
  });

  it("computes hline vertical drag, single-handle resize, and clamped whole-body move", () => {
    const coordToPrice = (y: number) => 1000 - y;

    // 1. hline vertical drag (rounded to integer — no decimals)
    const hlineOrig: DragPointSnapshot[] = [{ time: "2026-01-03", price: 500, logicalIndex: 2, y: 500 }];
    const hlineNext = computeDraggedPoints("hline", hlineOrig, null, 2, 502.4, 5, 452.1, DATES, coordToPrice);
    expect(hlineNext).toEqual([{ time: "2026-01-03", price: 550 }]);

    // 2. channel handle 1 drag (lengthening channel)
    const chOrig: DragPointSnapshot[] = [
      { time: "2026-01-02", price: 500, logicalIndex: 1, y: 500 },
      { time: "2026-01-04", price: 500, logicalIndex: 3, y: 500 },
      { time: "2026-01-03", price: 600, logicalIndex: 2, y: 400 },
    ];
    const chExtended = computeDraggedPoints("channel", chOrig, 1, 3, 500, 7, 460, DATES, coordToPrice);
    expect(chExtended).toEqual([
      { time: "2026-01-02", price: 500 },
      { time: "2026-01-08", price: 540 },
      { time: "2026-01-03", price: 600 },
    ]);

    // 3. whole-body move clamped to right edge without collapsing bar span
    const chMoved = computeDraggedPoints("channel", chOrig, null, 2, 500, 20, 450, DATES, coordToPrice);
    // maxOrig=3, maxIdx=9 => clampedDelta=6 => indices [7, 9, 8]
    expect(chMoved).toEqual([
      { time: "2026-01-08", price: 550 },
      { time: "2026-01-10", price: 550 },
      { time: "2026-01-09", price: 650 },
    ]);

    // 4. long_pos: dragging stop handle (1) auto-recalculates 3R target; target handle (2) is manual
    const lpOrig: DragPointSnapshot[] = [
      { time: "2026-01-02", price: 500, logicalIndex: 1, y: 500 }, // entry
      { time: "2026-01-05", price: 450, logicalIndex: 4, y: 550 }, // stop (-50)
      { time: "2026-01-05", price: 650, logicalIndex: 4, y: 350 }, // target (+150, 3R)
    ];
    // Move stop down to price=420 (y=580) -> risk=80 -> 3R target = 500 + 240 = 740
    const lpStopMoved = computeDraggedPoints("long_pos", lpOrig, 1, 2, 550, 2, 580, DATES, coordToPrice);
    expect(lpStopMoved).toEqual([
      { time: "2026-01-02", price: 500 },
      { time: "2026-01-05", price: 420 },
      { time: "2026-01-05", price: 740 },
    ]);
    // Move target manually to price=700 (y=300) -> stop stays 450
    const lpTargetMoved = computeDraggedPoints("long_pos", lpOrig, 2, 2, 350, 2, 300, DATES, coordToPrice);
    expect(lpTargetMoved).toEqual([
      { time: "2026-01-02", price: 500 },
      { time: "2026-01-05", price: 450 },
      { time: "2026-01-05", price: 700 },
    ]);
  });

  it("computes rise/fall percentage metrics, hit-tests, and drags for measure tool", () => {
    const up = computeMeasureMetrics(
      { time: "2026-01-02", price: 1000 },
      { time: "2026-01-06", price: 1250 },
      DATES
    );
    expect(up).toEqual({ priceDiff: 250, pctChange: 25, isUp: true, bars: 4, calendarDays: 4 });

    const down = computeMeasureMetrics(
      { time: "2026-01-06", price: 1000 },
      { time: "2026-01-08", price: 800 },
      DATES
    );
    expect(down).toEqual({ priceDiff: -200, pctChange: -20, isUp: false, bars: 2, calendarDays: 2 });

    const zeroBase = computeMeasureMetrics(
      { time: "2026-01-02", price: 0 },
      { time: "2026-01-03", price: 100 },
      DATES
    );
    expect(zeroBase.pctChange).toBe(0);

    const { chart, series } = makeMockChartAndSeries(1000);
    const measure = makeDrawing({
      id: "m1",
      drawing_type: "measure",
      points: [
        { time: "2026-01-02", price: 200 }, // x=100, y=800
        { time: "2026-01-05", price: 500 }, // x=400, y=500
      ],
    });
    // Corner handle hit
    expect(hitTestDrawingDetail(401, 499, [measure], chart, series, DATES)).toEqual({
      drawingId: "m1",
      handleIndex: 1,
    });
    // Interior box hit
    expect(hitTestDrawingDetail(250, 650, [measure], chart, series, DATES)).toEqual({
      drawingId: "m1",
      handleIndex: null,
    });
    // Outside miss
    expect(hitTestDrawingDetail(600, 650, [measure], chart, series, DATES)).toBeNull();

    // Endpoint drag updates end point without touching start point
    const coordToPrice = (y: number) => 1000 - y;
    const orig: DragPointSnapshot[] = [
      { time: "2026-01-02", price: 200, logicalIndex: 1, y: 800 },
      { time: "2026-01-05", price: 500, logicalIndex: 4, y: 500 },
    ];
    expect(computeDraggedPoints("measure", orig, 1, 4, 500, 7, 400, DATES, coordToPrice)).toEqual([
      { time: "2026-01-02", price: 200 },
      { time: "2026-01-08", price: 600 },
    ]);
  });

  it("allows long_pos whole-box drag, width stretch, and hit-testing past the last bar", () => {
    const coordToPrice = (y: number) => 1000 - y;
    // Last bar is index 9 ("2026-01-10"). Box starts at idx 7, ends at idx 9.
    const lpOrig: DragPointSnapshot[] = [
      { time: "2026-01-08", price: 500, logicalIndex: 7, y: 500 },
      { time: "2026-01-10", price: 450, logicalIndex: 9, y: 550 },
      { time: "2026-01-10", price: 650, logicalIndex: 9, y: 350 },
    ];

    // Drag whole box +5 bars to the right -> indices 12 and 14 (both past last bar idx 9)
    const movedFuture = computeDraggedPoints("long_pos", lpOrig, null, 8, 500, 13, 500, DATES, coordToPrice);
    expect(movedFuture).not.toBeNull();
    expect(resolveLogicalIndex(movedFuture![0].time, DATES)).toBe(12);
    expect(resolveLogicalIndex(movedFuture![1].time, DATES)).toBe(14);
    expect(resolveLogicalIndex(movedFuture![2].time, DATES)).toBe(14);

    // Stretch width handle (0) past the last bar to logical index 15
    const stretched = computeDraggedPoints("long_pos", lpOrig, 0, 9, 500, 15, 500, DATES, coordToPrice);
    expect(stretched).not.toBeNull();
    expect(stretched![0].time).toBe("2026-01-08");
    expect(resolveLogicalIndex(stretched![1].time, DATES)).toBe(15);
    expect(logicalIndexToDate(15, DATES)).toBe(stretched![1].time);

    // Hit-test the future-positioned long_pos via logicalToCoordinate (x=1200..1400)
    const { chart, series } = makeMockChartAndSeries(2000);
    const futureBox = makeDrawing({
      id: "lp-future",
      drawing_type: "long_pos",
      points: movedFuture!,
    });
    expect(hitTestDrawingDetail(1300, 480, [futureBox], chart, series, DATES)).toEqual({
      drawingId: "lp-future",
      handleIndex: null,
    });
    // Width handle on right edge (x=1400, y=500)
    expect(hitTestDrawingDetail(1400, 500, [futureBox], chart, series, DATES)).toEqual({
      drawingId: "lp-future",
      handleIndex: 0,
    });
  });
});

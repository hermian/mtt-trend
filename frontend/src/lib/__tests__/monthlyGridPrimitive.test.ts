import { describe, it, expect, vi } from "vitest";
import { MonthlyGridPrimitive, type MonthlyGridItem } from "../monthlyGridPrimitive";

describe("MonthlyGridPrimitive", () => {
  it("initializes with default state", () => {
    const primitive = new MonthlyGridPrimitive();
    expect(primitive.visible).toBe(false);
    expect(primitive.data).toEqual([]);
    expect(primitive.chart).toBeNull();
    expect(primitive.paneViews().length).toBe(1);
    expect(primitive.paneViews()[0].zOrder?.()).toBe("bottom");
  });

  it("draws vertical lines at month starts and solid lines at year starts", () => {
    const primitive = new MonthlyGridPrimitive();
    const mockTimeScale = {
      timeToCoordinate: vi.fn((time: string) =>
        time === "2026-01-02" ? 50 : time === "2026-02-02" ? 120 : null
      ),
    };
    const mockChart = { timeScale: () => mockTimeScale } as any;

    primitive.attached({
      chart: mockChart,
      series: {} as any,
      requestUpdate: vi.fn(),
    } as any);

    const items: MonthlyGridItem[] = [
      { time: "2026-01-02", isYearStart: true },
      { time: "2026-02-02", isYearStart: false },
    ];
    primitive.setData(items);
    primitive.setVisible(true);
    primitive.setLightTheme(false);

    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      setLineDash: vi.fn(),
      strokeStyle: "",
      lineWidth: 0,
    };

    const mockTarget = {
      useMediaCoordinateSpace: vi.fn((cb: any) => {
        cb({ context: mockCtx, mediaSize: { width: 500, height: 300 } });
      }),
    };

    primitive.paneViews()[0].renderer()!.draw(mockTarget as any);

    expect(mockCtx.moveTo).toHaveBeenCalledWith(120.5, 0);
    expect(mockCtx.lineTo).toHaveBeenCalledWith(120.5, 300);
    expect(mockCtx.moveTo).toHaveBeenCalledWith(50.5, 0);
    expect(mockCtx.lineTo).toHaveBeenCalledWith(50.5, 300);
    expect(mockCtx.stroke).toHaveBeenCalledTimes(2);
  });
});

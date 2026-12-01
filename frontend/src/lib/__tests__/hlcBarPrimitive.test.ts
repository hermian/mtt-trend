import { describe, it, expect, vi } from "vitest";
import { HlcBarPrimitive, type HlcBarItem } from "../hlcBarPrimitive";

describe("HlcBarPrimitive", () => {
  it("initializes with default state", () => {
    const primitive = new HlcBarPrimitive();
    expect(primitive.visible).toBe(false);
    expect(primitive.data).toEqual([]);
    expect(primitive.chart).toBeNull();
    expect(primitive.series).toBeNull();
    expect(primitive.paneViews().length).toBe(1);
    expect(primitive.paneViews()[0].zOrder?.()).toBe("normal");
  });

  it("handles lifecycle attach and detach", () => {
    const primitive = new HlcBarPrimitive();
    const mockRequestUpdate = vi.fn();
    const mockChart = { timeScale: vi.fn() } as any;
    const mockSeries = { priceToCoordinate: vi.fn() } as any;

    primitive.attached({
      chart: mockChart,
      series: mockSeries,
      requestUpdate: mockRequestUpdate,
    } as any);

    expect(primitive.chart).toBe(mockChart);
    expect(primitive.series).toBe(mockSeries);

    primitive.setData([
      { time: "2024-01-02", high: 105, low: 95, close: 100, color: "#000000" },
    ]);
    expect(mockRequestUpdate).toHaveBeenCalled();

    primitive.setVisible(true);
    expect(primitive.visible).toBe(true);

    primitive.detached();
    expect(primitive.chart).toBeNull();
    expect(primitive.series).toBeNull();
  });

  it("draws thicker vertical bars and extended left/right ticks on canvas", () => {
    const primitive = new HlcBarPrimitive();
    const mockTimeScale = {
      timeToCoordinate: vi.fn((time: string) => (time === "2024-01-02" ? 50 : 65)),
    };
    const mockChart = { timeScale: () => mockTimeScale } as any;
    const mockSeries = {
      priceToCoordinate: vi.fn((val: number) => val),
    } as any;

    primitive.attached({
      chart: mockChart,
      series: mockSeries,
      requestUpdate: vi.fn(),
    } as any);

    const data: HlcBarItem[] = [
      { time: "2024-01-02", high: 110, low: 90, close: 100, open: 100, color: "#000000" },
      { time: "2024-01-03", high: 108, low: 88, close: 92, open: 92, color: "#ef4444" },
    ];
    primitive.setData(data);
    primitive.setVisible(true);

    const paneView = primitive.paneViews()[0];
    const renderer = paneView.renderer();
    expect(renderer).not.toBeNull();

    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      strokeStyle: "",
      lineWidth: 0,
      lineCap: "",
    };

    const mockTarget = {
      useMediaCoordinateSpace: vi.fn((cb: any) => {
        cb({ context: mockCtx, mediaSize: { width: 500, height: 300 } });
      }),
    };

    renderer!.draw(mockTarget as any);

    expect(mockTarget.useMediaCoordinateSpace).toHaveBeenCalled();
    expect(mockCtx.beginPath).toHaveBeenCalled();
    expect(mockCtx.stroke).toHaveBeenCalled();
    // Verify line width >= 2 (thickened bar at wide spacing)
    expect(mockCtx.lineWidth).toBeGreaterThanOrEqual(2);
    // Verify vertical bar, left tick, right tick calls
    expect(mockCtx.moveTo).toHaveBeenCalled();
    expect(mockCtx.lineTo).toHaveBeenCalled();
  });

  it("scales ticks proportionally on narrow barSpacing so adjacent bars never overlap", () => {
    const primitive = new HlcBarPrimitive();
    const barSpacing = 4;
    const mockTimeScale = {
      timeToCoordinate: vi.fn((time: string) => (time === "2024-01-02" ? 40 : 40 + barSpacing)),
    };
    const mockChart = { timeScale: () => mockTimeScale } as any;
    const mockSeries = {
      priceToCoordinate: vi.fn((val: number) => val),
    } as any;

    primitive.attached({
      chart: mockChart,
      series: mockSeries,
      requestUpdate: vi.fn(),
    } as any);

    primitive.setData([
      { time: "2024-01-02", high: 110, low: 90, close: 100, open: 100, color: "#000000" },
      { time: "2024-01-03", high: 108, low: 88, close: 92, open: 92, color: "#000000" },
    ]);
    primitive.setVisible(true);

    const xCoords: number[] = [];
    const mockCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn((x: number) => xCoords.push(x)),
      lineTo: vi.fn((x: number) => xCoords.push(x)),
      stroke: vi.fn(),
      strokeStyle: "",
      lineWidth: 0,
      lineCap: "",
    };

    const mockTarget = {
      useMediaCoordinateSpace: vi.fn((cb: any) => {
        cb({ context: mockCtx, mediaSize: { width: 500, height: 300 } });
      }),
    };

    primitive.paneViews()[0].renderer()!.draw(mockTarget as any);

    // First bar is at x=40, second bar is at x=44.
    // Right tick of first bar must stay strictly left of second bar's left tick (< 42).
    const firstBarRightTickX = Math.max(...xCoords.slice(0, 6));
    const secondBarLeftTickX = Math.min(...xCoords.slice(6, 12));
    expect(firstBarRightTickX).toBeLessThan(secondBarLeftTickX);
  });
});

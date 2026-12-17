import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { WicsIndexExplorer } from "../WicsIndexExplorer";
import * as useWicsDataModule from "@/hooks/useWicsData";

vi.mock("lightweight-charts", () => {
  const makeSeries = () => ({
    setData: vi.fn(),
    applyOptions: vi.fn(),
    priceToCoordinate: vi.fn(() => 50),
  });
  return {
    createChart: vi.fn(() => ({
      addSeries: vi.fn(makeSeries),
      applyOptions: vi.fn(),
      remove: vi.fn(),
      timeScale: vi.fn(() => ({
        fitContent: vi.fn(),
        getVisibleLogicalRange: vi.fn(() => ({ from: 0, to: 2 })),
        setVisibleLogicalRange: vi.fn(),
        subscribeVisibleLogicalRangeChange: vi.fn(),
        coordinateToTime: vi.fn(() => "2026-06-01"),
      })),
      priceScale: vi.fn(() => ({
        applyOptions: vi.fn(),
        getVisibleRange: vi.fn(() => ({ from: 90, to: 110 })),
        setVisibleRange: vi.fn(),
      })),
      subscribeClick: vi.fn(),
      subscribeCrosshairMove: vi.fn(),
    })),
    ColorType: { Solid: "solid" },
    CrosshairMode: { Magnet: 1 },
    LineSeries: "LineSeries",
    LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
    PriceScaleMode: { Normal: 0, Logarithmic: 1 },
  };
});

describe("WicsIndexExplorer start date controls", () => {
  let useWicsAllSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.spyOn(useWicsDataModule, "useWicsIndexMeta").mockReturnValue({
      data: { min_date: "2024-01-02", max_date: "2026-12-17", sector_count: 1 },
    } as any);
    useWicsAllSpy = vi.spyOn(useWicsDataModule, "useWicsIndexAll").mockReturnValue({
      data: {
        tf: "D",
        weight: "MC",
        sectors: [
          {
            WICS: "반도체",
            points: [
              { time: "2026-01-02", close: 100 },
              { time: "2026-06-01", close: 110 },
              { time: "2026-12-17", close: 120 },
            ],
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      error: null,
    } as any);
  });

  it("sets startDate via calendar popover and via chart double-click", () => {
    const { container } = render(<WicsIndexExplorer />);

    // 1. Open start date popover & change date
    fireEvent.click(screen.getByRole("button", { name: /시작일/ }));
    const dateInput = screen.getByLabelText("시작일") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2026-03-01" } });

    expect(useWicsAllSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ startDate: "2026-03-01" })
    );
    expect(screen.getByRole("button", { name: "📅 2026-03-01" })).toBeInTheDocument();

    // 2. Double-click on chart host sets startDate to coordinateToTime result
    const chartHost = screen.getByTestId("wics-overlay-chart-host");
    expect(chartHost).toBeTruthy();
    vi.spyOn(chartHost, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 800,
      bottom: 520,
      width: 800,
      height: 520,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    fireEvent.dblClick(chartHost, { clientX: 200, clientY: 200 });

    expect(useWicsAllSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ startDate: "2026-06-01" })
    );
    expect(screen.getByRole("button", { name: "📅 2026-06-01" })).toBeInTheDocument();
  });
});

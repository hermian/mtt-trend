import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AvwapChart from "../AvwapChart";
import * as useAvwapChartModule from "@/hooks/useAvwapChart";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("lightweight-charts", () => {
  const makeSeries = () => ({
    setData: vi.fn(),
    applyOptions: vi.fn(),
    createPriceLine: vi.fn(() => ({ applyOptions: vi.fn() })),
    attachPrimitive: vi.fn(),
    priceToCoordinate: vi.fn(() => 10),
  });
  return {
    createChart: vi.fn(() => ({
      addSeries: vi.fn(makeSeries),
      applyOptions: vi.fn(),
      remove: vi.fn(),
      timeScale: vi.fn(() => ({
        setVisibleLogicalRange: vi.fn(),
        subscribeVisibleLogicalRangeChange: vi.fn(),
        timeToCoordinate: vi.fn(() => 10),
        coordinateToTime: vi.fn(() => "2026-01-05"),
      })),
      priceScale: vi.fn(() => ({
        width: vi.fn(() => 72),
        applyOptions: vi.fn(),
      })),
      subscribeCrosshairMove: vi.fn(),
      clearCrosshairPosition: vi.fn(),
      setCrosshairPosition: vi.fn(),
    })),
    ColorType: { Solid: "solid" },
    CandlestickSeries: "CandlestickSeries",
    BarSeries: "BarSeries",
    LineSeries: "LineSeries",
    AreaSeries: "AreaSeries",
    BaselineSeries: "BaselineSeries",
    HistogramSeries: "HistogramSeries",
    LineStyle: { Solid: 0, Dotted: 1, Dashed: 2 },
    PriceScaleMode: { Normal: 0, Logarithmic: 1 },
    createSeriesMarkers: vi.fn(() => ({ setMarkers: vi.fn() })),
  };
});

function makePoints(count: number) {
  return Array.from({ length: count }, (_, i) => {
    const day = String(i + 1).padStart(2, "0");
    return {
      date: `2026-01-${day}`,
      open: 100 + i,
      high: 105 + i,
      low: 95 + i,
      close: 102 + i,
      volume: 100000 + i * 1000,
      change_pct: 1.0,
      ma: { EMA_5: 100 + i },
      vol_ma: 100000,
      amount: 1000,
      amount_sma50: 900,
      bb_upper: 110 + i,
      vix_fix: 10,
      rsi: 55,
      mdd: -2.5,
      h52_chg: -2.5,
      vwap: 101 + i,
      hvwap: 103 + i,
      lvwap: 99 + i,
    };
  });
}

describe("Kojiro mode toggle in AvwapChart", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: {
        market: "KOSPI",
        interval: "1D",
        points: makePoints(10),
        anchors: [],
        preset_dates: [],
      },
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);
    vi.spyOn(useAvwapChartModule, "useAvwapDrawings").mockReturnValue({
      data: [],
    } as any);
  });

  it("renders Kojiro chart with 6 panels (MDD, OHLC, V, MACD0, MACD1, MACD2) in both candle and HLC modes", () => {
    const qc = new QueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <AvwapChart />
      </QueryClientProvider>
    );

    const kojiroBtn = screen.getByRole("button", { name: "고지로" });
    fireEvent.click(kojiroBtn);

    expect(screen.getByTestId("kojiro-chart")).toBeInTheDocument();
    expect(container.querySelector('[data-chart-id="kojiro-mdd"]')).toBeInTheDocument();
    expect(container.querySelector('[data-chart-id="kojiro-main"]')).toBeInTheDocument();
    expect(container.querySelector('[data-chart-id="kojiro-volume"]')).toBeInTheDocument();
    expect(container.querySelector('[data-chart-id="kojiro-macd0"]')).toBeInTheDocument();
    expect(container.querySelector('[data-chart-id="kojiro-macd1"]')).toBeInTheDocument();
    expect(container.querySelector('[data-chart-id="kojiro-macd2"]')).toBeInTheDocument();

    // Switch to HLC (오닐) and verify Kojiro chart stays active in light theme
    const hlcBtn = screen.getByRole("button", { name: "HLC (오닐)" });
    fireEvent.click(hlcBtn);
    expect(screen.getByTestId("kojiro-chart")).toHaveClass("bg-white");

    // Toggle 거래대금 and verify amount panel appears below volume
    expect(container.querySelector('[data-chart-id="kojiro-amount"]')).not.toBeInTheDocument();
    const amountBtn = screen.getByRole("button", { name: "거래대금" });
    fireEvent.click(amountBtn);
    expect(container.querySelector('[data-chart-id="kojiro-amount"]')).toBeInTheDocument();
  });
});

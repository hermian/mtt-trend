import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AvwapChart, { getAvwapSplitLayout } from "../AvwapChart";
import * as useAvwapChartModule from "@/hooks/useAvwapChart";

const renderWithClient = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
  );
};

vi.mock("@/hooks/useDebounce", () => ({
  useDebounce: vi.fn((val) => val),
  useDebouncedCallback: (cb: (...args: any[]) => void) => ({
    run: cb,
    cancel: vi.fn(),
  }),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/trend",
}));

vi.mock("lightweight-charts", () => ({
  createChart: vi.fn(() => ({
    addSeries: vi.fn(() => ({
      setData: vi.fn(),
      attachPrimitive: vi.fn(),
      detachPrimitive: vi.fn(),
      createPriceLine: vi.fn((opts) => ({
        applyOptions: vi.fn(),
        options: vi.fn(() => opts),
      })),
      priceToCoordinate: vi.fn(() => 100),
      applyOptions: vi.fn(),
    })),
    remove: vi.fn(),
    timeScale: vi.fn(() => ({
      subscribeVisibleLogicalRangeChange: vi.fn(),
      getVisibleLogicalRange: vi.fn(() => ({ from: 0, to: 100 })),
      setVisibleLogicalRange: vi.fn(),
    })),
    priceScale: vi.fn(() => ({
      applyOptions: vi.fn(),
      width: vi.fn(() => 95),
    })),
    subscribeCrosshairMove: vi.fn(),
    subscribeClick: vi.fn(),
    unsubscribeClick: vi.fn(),
  })),
  createSeriesMarkers: vi.fn(() => ({
    setMarkers: vi.fn(),
  })),
  ColorType: { Solid: "solid" },
  CandlestickSeries: "CandlestickSeries",
  BarSeries: "BarSeries",
  LineSeries: "LineSeries",
  AreaSeries: "AreaSeries",
  BaselineSeries: "BaselineSeries",
  HistogramSeries: "HistogramSeries",
  LineStyle: { Solid: 0, Dotted: 1, Dashed: 2, LargeDashed: 3, SparseDotted: 4 },
  PriceScaleMode: { Normal: 0, Logarithmic: 1, Percentage: 2, IndexedTo100: 3 },
}));

const makeChartData = (market: string, interval: string) => ({
  market,
  name: market.toUpperCase(),
  interval,
  amount_unit: "조원",
  points: [
    {
      date: "2024-01-02",
      open: 2600,
      high: 2620,
      low: 2590,
      close: 2610,
      volume: 50000000,
      change_pct: 0.5,
      ma: { EMA_10: 2590, EMA_21: 2580, SMA_10: 2570, SMA_50: 2550 },
      vol_ma: 48000000,
      amount: 15.4,
      amount_sma50: 12.1,
      bb_upper: 2650,
      vix_fix: 5.2,
      rsi: 58.4,
      mdd: -3.5,
      h52_chg: -4.2,
      vwap: 2605,
      hvwap: 2615,
      lvwap: 2595,
    },
  ],
  anchors: [],
});

const setWindowWidth = (width: number) => {
  Object.defineProperty(window, "innerWidth", {
    writable: true,
    configurable: true,
    value: width,
  });
};

describe("AvwapChart W|D Split View", () => {
  beforeEach(() => {
    localStorage.clear();
    setWindowWidth(1280);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);
    vi.spyOn(useAvwapChartModule, "useAvwapDrawings").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves responsive split layout breakpoints for PC, Z Fold unfolded, and folded", () => {
    expect(getAvwapSplitLayout(1440)).toBe("horizontal");
    expect(getAvwapSplitLayout(800)).toBe("horizontal");
    expect(getAvwapSplitLayout(799)).toBe("vertical");
    expect(getAvwapSplitLayout(700)).toBe("vertical");
    expect(getAvwapSplitLayout(500)).toBe("vertical");
    expect(getAvwapSplitLayout(499)).toBe("none");
    expect(getAvwapSplitLayout(360)).toBe("none");
  });

  it("toggles 50:50 horizontal W|D split on PC, shares toolbar, syncs market, and persists", () => {
    const useAvwapSpy = vi
      .spyOn(useAvwapChartModule, "useAvwapChart")
      .mockImplementation((mkt = "kospi", intv = "1D") => ({
        data: makeChartData(mkt, intv),
        isLoading: false,
        error: null,
      }) as any);

    renderWithClient(<AvwapChart />);

    // Default OFF
    expect(screen.queryByTestId("avwap-split-container")).not.toBeInTheDocument();

    // Turn ON W|D split
    fireEvent.click(screen.getByTestId("avwap-split-toggle"));

    const splitContainer = screen.getByTestId("avwap-split-container");
    expect(splitContainer).toHaveAttribute("data-split-layout", "horizontal");
    expect(splitContainer.className).toContain("grid-cols-2");
    expect(screen.getByTestId("avwap-split-pane-weekly")).toBeInTheDocument();
    expect(screen.getByTestId("avwap-split-pane-daily")).toBeInTheDocument();
    expect(screen.getByText("주봉 (1W)")).toBeInTheDocument();
    expect(screen.getByText("일봉 (1D)")).toBeInTheDocument();
    expect(localStorage.getItem("mtt_avwap_split_wd")).toBe("true");

    // Top toolbar is shared (only one KOSDAQ market button, one W|D toggle)
    expect(screen.getAllByTestId("avwap-split-toggle")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "KOSDAQ" })).toHaveLength(1);

    // Both 1W and 1D queries are called for kospi
    expect(useAvwapSpy).toHaveBeenCalledWith("kospi", "1W", null);
    expect(useAvwapSpy).toHaveBeenCalledWith("kospi", "1D", null);

    // Switching market in shared toolbar updates both panes
    fireEvent.click(screen.getByRole("button", { name: "KOSDAQ" }));
    expect(useAvwapSpy).toHaveBeenCalledWith("kosdaq", "1W", null);
    expect(useAvwapSpy).toHaveBeenCalledWith("kosdaq", "1D", null);

    // Clicking a single interval exits split mode
    fireEvent.click(screen.getByRole("button", { name: "W" }));
    expect(screen.queryByTestId("avwap-split-container")).not.toBeInTheDocument();
    expect(localStorage.getItem("mtt_avwap_split_wd")).toBe("false");
  });

  it("adapts across Z Fold 6 folded (<500px), unfolded portrait (700px), and landscape (850px)", () => {
    localStorage.setItem("mtt_avwap_split_wd", "true");
    setWindowWidth(360);

    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockImplementation(
      (mkt = "kospi", intv = "1D") => ({
        data: makeChartData(mkt, intv),
        isLoading: false,
        error: null,
      }) as any
    );

    renderWithClient(<AvwapChart />);

    // Folded (360px): toolbar group starts collapsed; expand to inspect W|D toggle
    expect(screen.queryByTestId("avwap-toolbar-collapsible")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("avwap-toolbar-toggle"));
    expect(screen.getByTestId("avwap-toolbar-collapsible")).toBeInTheDocument();
    expect(localStorage.getItem("mtt_avwap_toolbar_expanded")).toBe("true");

    // Folded (360px): falls back to single view and disables W|D toggle
    expect(screen.getByTestId("avwap-split-toggle")).toBeDisabled();
    expect(screen.queryByTestId("avwap-split-container")).not.toBeInTheDocument();

    // Unfolded portrait (700px): vertical split (weekly top, daily bottom)
    act(() => {
      setWindowWidth(700);
      window.dispatchEvent(new Event("resize"));
    });
    expect(screen.getByTestId("avwap-split-toggle")).not.toBeDisabled();
    const verticalContainer = screen.getByTestId("avwap-split-container");
    expect(verticalContainer).toHaveAttribute("data-split-layout", "vertical");
    expect(verticalContainer.className).toContain("flex-col");

    // Unfolded landscape (850px): horizontal 50:50 split
    act(() => {
      setWindowWidth(850);
      window.dispatchEvent(new Event("resize"));
    });
    const horizontalContainer = screen.getByTestId("avwap-split-container");
    expect(horizontalContainer).toHaveAttribute("data-split-layout", "horizontal");
    expect(horizontalContainer.className).toContain("grid-cols-2");
  });
});

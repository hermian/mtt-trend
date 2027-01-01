import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AvwapChart from "../AvwapChart";
import * as useAvwapChartModule from "@/hooks/useAvwapChart";
import { api } from "@/lib/api";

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

describe("AvwapChart Watchlist Right Drawer", () => {
  const mockGroups = [
    {
      id: 1,
      name: "1호선 반도체",
      items: [
        { code: "005930", name: "삼성전자", country: "kr", asset_type: "stock", supported: true },
        { code: "ASML", name: "ASML 홀딩", country: "us", asset_type: "stock", supported: false },
        { code: "NVDA", name: "엔비디아", country: "us", asset_type: "stock", supported: true },
      ],
    },
    {
      id: 2,
      name: "5호선 로봇",
      items: [
        { code: "TSLA", name: "테슬라", country: "us", asset_type: "stock", supported: true },
        { code: "6954", name: "화낙", country: "jp", asset_type: "stock", supported: false },
      ],
    },
  ];

  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1280,
    });
    vi.spyOn(api, "getAvwapWatchlist").mockResolvedValue(mockGroups);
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

  it("toggles right watchlist panel via hamburger button on PC, selects items, skips unsupported, and switches groups", async () => {
    const useAvwapSpy = vi
      .spyOn(useAvwapChartModule, "useAvwapChart")
      .mockImplementation((mkt = "kospi", intv = "1D") => ({
        data: { market: mkt, name: mkt.toUpperCase(), interval: intv, amount_unit: "조원", points: [], anchors: [] },
        isLoading: false,
        error: null,
      }) as any);

    renderWithClient(<AvwapChart />);

    // Open by default on PC (>=1024px)
    await waitFor(() => {
      expect(screen.getByTestId("avwap-watchlist-panel")).toBeInTheDocument();
    });

    // Unsupported ticker button is disabled
    expect(screen.getByRole("button", { name: /ASML 홀딩/ })).toBeDisabled();

    // Click KR stock item
    fireEvent.click(screen.getByRole("button", { name: /삼성전자/ }));
    expect(useAvwapSpy).toHaveBeenCalledWith("kospi", "1D", "005930");

    // Next skips unsupported ASML and lands on NVDA
    fireEvent.click(screen.getByTestId("avwap-watchlist-next"));
    expect(useAvwapSpy).toHaveBeenCalledWith("kospi", "1D", "NVDA");

    // Switch group to 5호선 로봇
    fireEvent.change(screen.getByTestId("avwap-watchlist-group-select"), {
      target: { value: "2" },
    });
    expect(localStorage.getItem("mtt_avwap_watch_group")).toBe("2");
    expect(screen.getByRole("button", { name: /테슬라/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /화낙/ })).toBeDisabled();

    // Toggle collapse via hamburger button (persisted)
    fireEvent.click(screen.getByTestId("avwap-watchlist-toggle"));
    expect(screen.queryByTestId("avwap-watchlist-panel")).not.toBeInTheDocument();
    expect(localStorage.getItem("mtt_avwap_watchlist_open")).toBe("false");

    // Toggle expand again
    fireEvent.click(screen.getByTestId("avwap-watchlist-toggle"));
    expect(screen.getByTestId("avwap-watchlist-panel")).toBeInTheDocument();
    expect(localStorage.getItem("mtt_avwap_watchlist_open")).toBe("true");
  });
});

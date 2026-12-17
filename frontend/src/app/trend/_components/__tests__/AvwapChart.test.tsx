import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import AvwapChart from "../AvwapChart";
import * as useAvwapChartModule from "@/hooks/useAvwapChart";
import { createChart } from "lightweight-charts";

const renderWithClient = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      {ui}
    </QueryClientProvider>
  );
};

let lastSubscribeClickCallback: ((param: any) => void) | null = null;
let lastSubscribeCrosshairMoveCallback: ((param: any) => void) | null = null;

vi.mock("@/hooks/useDebounce", () => ({
  useDebounce: vi.fn((val) => val),
  // 컴포넌트는 hover 프리페치를 useDebouncedCallback 으로 감싼다. 테스트에서는
  // 타이머에 의존하지 않도록 지연 없이 즉시 실행한다(debounce 동작 자체는
  // hooks/__tests__/useDebounce.test.ts 에서 검증한다).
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

// Mock lightweight-charts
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
    subscribeCrosshairMove: vi.fn((cb) => {
      lastSubscribeCrosshairMoveCallback = cb;
    }),
    subscribeClick: vi.fn((cb) => {
      lastSubscribeClickCallback = cb;
    }),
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

describe("AvwapChart Component", () => {
  const mockChartData = {
    market: "kospi",
    name: "KOSPI",
    interval: "1D",
    amount_unit: "조원",
    points: [
      {
        date: "2024-01-02",
        open: 2600.0,
        high: 2620.0,
        low: 2590.0,
        close: 2610.0,
        volume: 50000000,
        change_pct: 0.5,
        ma: { EMA_5: 2600.0, EMA_10: 2590.0, SMA_50: 2550.0 },
        vol_ma: 48000000,
        amount: 15.4,
        amount_sma50: 12.1,
        bb_upper: 2650.0,
        vix_fix: 5.2,
        rsi: 58.4,
        mdd: -3.5,
        h52_chg: -4.2,
        vwap: 2605.0,
        hvwap: 2615.0,
        lvwap: 2595.0,
      },
    ],
    anchors: [
      {
        id: "anchor_20210628",
        name: "AVWAP (2021-06-28)",
        anchor_date: "2021-06-28",
        color: "#ec4899",
        values: [{ date: "2024-01-02", value: 2700.0 }],
      },
      {
        id: "anchor_atl_20000104",
        name: "역대 최저(ATL) (2000-01-04)",
        anchor_date: "2000-01-04",
        color: "#6b7280",
        values: [{ date: "2024-01-02", value: 500.0 }],
      },
    ],
    preset_dates: ["2021-06-28", "2000-01-04"],
  };

  it("renders market and interval controls and amount panel", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    expect(screen.getAllByText("KOSPI")[0]).toBeInTheDocument();
    expect(screen.getByText("KOSDAQ")).toBeInTheDocument();
    expect(screen.getByText("D")).toBeInTheDocument();
    expect(screen.getByText("W")).toBeInTheDocument();
    expect(screen.getByText("M")).toBeInTheDocument();
    expect(screen.getByText("Q")).toBeInTheDocument();
    expect(screen.getByText("Y")).toBeInTheDocument();
    expect(screen.getByText("VWAP")).toBeInTheDocument();
    expect(screen.getByText("HVWAP(최고)")).toBeInTheDocument();
    expect(screen.getByText("LVWAP(최저)")).toBeInTheDocument();
    expect(screen.getByText("BB상단")).toBeInTheDocument();
    expect(screen.getByText("HP필터")).toBeInTheDocument();
    expect(screen.getByText("HP 이탈도")).toBeInTheDocument();
    expect(screen.getByText(/낙폭\(52주\):/)).toBeInTheDocument();
    expect(screen.getByText("-4.2%")).toBeInTheDocument();
    // Expand MDD badge to access period buttons
    fireEvent.click(screen.getByText("낙폭 (52주)"));
    expect(screen.getByText("52주 (기본)")).toBeInTheDocument();
    expect(screen.getByText("3년")).toBeInTheDocument();
    expect(screen.getByText("전기간")).toBeInTheDocument();
    expect(screen.getByText(/전체: -3.5%/)).toBeInTheDocument();
    // Enable amount panel
    fireEvent.click(screen.getByText("거래대금"));
    expect(screen.getByText("15.4조")).toBeInTheDocument();
    expect(screen.getByText(/거래대금 \(조원\)/)).toBeInTheDocument();
    expect(screen.getByText("KR")).toBeInTheDocument();
    expect(screen.getByText("US")).toBeInTheDocument();
    expect(screen.getByText("종목")).toBeInTheDocument();
    expect(screen.getByText("ETF")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/종목명 또는 코드/)).toBeInTheDocument();
    expect(screen.getByText("+ 앵커 추가")).toBeInTheDocument();
    expect(screen.getByText("⚙ 관리")).toBeInTheDocument();
  });


  it("allows switching market and interval", () => {
    const useAvwapSpy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const kosdaqBtn = screen.getByText("KOSDAQ");
    fireEvent.click(kosdaqBtn);

    expect(useAvwapSpy).toHaveBeenCalledWith("kosdaq", "1D", null);

    const weekBtn = screen.getByText("W");
    fireEvent.click(weekBtn);

    expect(useAvwapSpy).toHaveBeenCalledWith("kosdaq", "1W", null);

    const quarterBtn = screen.getByText("Q");
    fireEvent.click(quarterBtn);

    expect(useAvwapSpy).toHaveBeenCalledWith("kosdaq", "1Q", null);
  });

  it("allows searching and selecting a stock", () => {
    const useAvwapSpy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [
        { code: "005930", name: "삼성전자", market: "KOSPI" },
        { code: "000660", name: "SK하이닉스", market: "KOSPI" },
      ],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const input = screen.getByPlaceholderText(/종목명 또는 코드/);
    fireEvent.change(input, { target: { value: "삼성" } });

    const option = screen.getByText("005930");
    expect(option).toBeInTheDocument();

    fireEvent.click(option);

    expect(useAvwapSpy).toHaveBeenCalledWith("kospi", "1D", "005930");
  });

  it("toggles anchor buttons", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const anchorBtn = screen.getByText(/2021-06-28/);
    expect(anchorBtn).toBeInTheDocument();

    // Toggle off
    fireEvent.click(anchorBtn);
    // Toggle on
    fireEvent.click(anchorBtn);

    // Toggle All On / Off using single toggle button (default is OFF)
    const toggleAnchorBtn = screen.getByText("앵커 전체 OFF");
    fireEvent.click(toggleAnchorBtn);
    expect(screen.getByText("앵커 전체 ON")).toBeInTheDocument();

    fireEvent.click(screen.getByText("앵커 전체 ON"));
    expect(screen.getByText("앵커 전체 OFF")).toBeInTheDocument();
  });

  it("renders log scale by default and allows toggling to linear scale", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const logBtn = screen.getByText("로그(Log)");
    const linearBtn = screen.getByText("선형(Linear)");

    expect(logBtn).toBeInTheDocument();
    expect(linearBtn).toBeInTheDocument();

    fireEvent.click(linearBtn);
    fireEvent.click(logBtn);
  });

  it("allows toggling between Stock and ETF search mode and selecting an ETF", () => {
    const useAvwapSpy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [
        { code: "069500", name: "KODEX 200", market: "ETF" },
      ],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const etfToggleBtn = screen.getByRole("button", { name: "ETF" });
    const stockToggleBtn = screen.getByRole("button", { name: "종목" });
    expect(etfToggleBtn).toBeInTheDocument();
    expect(stockToggleBtn).toBeInTheDocument();

    // Click ETF toggle
    fireEvent.click(etfToggleBtn);
    expect(screen.getByPlaceholderText(/ETF명 또는 코드/)).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/ETF명 또는 코드/);
    fireEvent.change(input, { target: { value: "KODEX" } });

    const etfOption = screen.getByText("069500");
    expect(etfOption).toBeInTheDocument();
    fireEvent.click(etfOption);

    expect(useAvwapSpy).toHaveBeenCalledWith("etf", "1D", "069500");
    expect(screen.getAllByText("ETF").length).toBeGreaterThan(0);
  });

  it("allows switching to S&P500, NDX, DOW, and SOX markets", () => {
    const useAvwapSpy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    expect(screen.getByText("S&P500")).toBeInTheDocument();
    expect(screen.getByText("NDX")).toBeInTheDocument();
    expect(screen.getByText("DOW")).toBeInTheDocument();
    expect(screen.getByText("SOX")).toBeInTheDocument();

    // Click S&P500
    fireEvent.click(screen.getByText("S&P500"));
    expect(useAvwapSpy).toHaveBeenCalledWith("sp500", "1D", null);

    // Click NDX
    fireEvent.click(screen.getByText("NDX"));
    expect(useAvwapSpy).toHaveBeenCalledWith("nasdaq100", "1D", null);

    // Click DOW
    fireEvent.click(screen.getByText("DOW"));
    expect(useAvwapSpy).toHaveBeenCalledWith("dow", "1D", null);

    // Click SOX
    fireEvent.click(screen.getByText("SOX"));
    expect(useAvwapSpy).toHaveBeenCalledWith("sox", "1D", null);
  });

  it("renders SOXX proxy badges for SOX market in volume and amount panels", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: {
        ...mockChartData,
        market: "sox",
        name: "SOX 지수",
        amount_unit: "억$",
      },
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // Click SOX tab
    fireEvent.click(screen.getByText("SOX"));

    // Volume panel badge (expand to see proxy detail)
    fireEvent.click(screen.getByText("거래량·VIX"));
    expect(screen.getByText("[프록시: SOXX ETF 거래량]")).toBeInTheDocument();

    // Toggle on Amount panel (expand to see proxy detail)
    fireEvent.click(screen.getByText("거래대금"));
    fireEvent.click(screen.getByText(/거래대금 \(/));
    expect(screen.getByText("[프록시: SOXX ETF 거래대금]")).toBeInTheDocument();
  });

  it("opens quick anchor popover and anchor manager modal", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // 1. Open Quick Add Popover
    const addBtn = screen.getByText("+ 앵커 추가");
    fireEvent.click(addBtn);
    expect(screen.getByText("변곡점 앵커 추가")).toBeInTheDocument();
    expect(screen.getByText("+ 앵커 생성")).toBeInTheDocument();

    // 2. Open Anchor Manager Modal
    const manageBtn = screen.getByText("⚙ 관리");
    fireEvent.click(manageBtn);
    expect(screen.getByText("변곡점 앵커 관리")).toBeInTheDocument();
    expect(screen.getByText("+ 등록")).toBeInTheDocument();
    expect(screen.getByText("📥 JSON 내보내기")).toBeInTheDocument();
  });

  it("toggles click-to-anchor picker mode and shows helper banner", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const pickerBtn = screen.getByText("🎯 캔들 클릭");
    expect(pickerBtn).toBeInTheDocument();

    // Toggle on
    fireEvent.click(pickerBtn);
    expect(screen.getByText(/앵커로 설정할 캔들을 클릭하세요/)).toBeInTheDocument();

    // Toggle off via cancel button
    const cancelBtn = screen.getByText("ESC 취소");
    fireEvent.click(cancelBtn);
    expect(screen.queryByText(/앵커로 설정할 캔들을 클릭하세요/)).not.toBeInTheDocument();
  });

  it("toggles anchor badges on/off when clicked", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const anchorBtn = screen.getByText("AVWAP (2021-06-28)").closest("button")!;
    expect(anchorBtn).toHaveAttribute("title", "클릭하여 차트 표시 켜기 (ON)");

    // Click anchor badge -> turn ON
    fireEvent.click(anchorBtn);
    expect(anchorBtn).toHaveAttribute("title", "클릭하여 차트 표시 끄기 (OFF)");

    // Click anchor badge again -> turn OFF
    fireEvent.click(anchorBtn);
    expect(anchorBtn).toHaveAttribute("title", "클릭하여 차트 표시 켜기 (ON)");
  });

  it("toggles base indicator lines on/off and highlights line on chart click", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // Click VWAP button to toggle VWAP line (OFF -> ON)
    const vwapBtn = screen.getByText("VWAP");
    expect(vwapBtn).toHaveAttribute("title", "클릭하여 VWAP 표시 ON/OFF");
    fireEvent.click(vwapBtn);
    fireEvent.click(vwapBtn);

    // Simulate clicking line inside chart canvas
    expect(lastSubscribeClickCallback).toBeDefined();
    if (lastSubscribeClickCallback) {
      act(() => {
        lastSubscribeClickCallback!({
          time: "2024-01-02",
          point: { x: 50, y: 100 },
        });
      });
    }

    // Floating highlight popup is disabled (OFF)
    expect(screen.queryByText(/선 강조 중/)).not.toBeInTheDocument();
  });
  it("allows toggling between KR and US search mode and updates search", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    const useSearchSpy = vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [
        { code: "AAPL", name: "애플 (Apple Inc)", market: "NASDAQ" },
      ],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const usBtn = screen.getByRole("button", { name: "US" });
    const krBtn = screen.getByRole("button", { name: "KR" });
    expect(usBtn).toBeInTheDocument();
    expect(krBtn).toBeInTheDocument();

    // Click US button
    fireEvent.click(usBtn);
    expect(screen.getByPlaceholderText(/미국 종목명 또는 티커/)).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/미국 종목명 또는 티커/);
    fireEvent.change(input, { target: { value: "AAPL" } });

    expect(useSearchSpy).toHaveBeenCalledWith("AAPL", "stock", "us");
  });

  it("allows searching and selecting US stocks and displays market badges (NASDAQ, NYSE, AMEX)", () => {
    const useAvwapSpy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [
        { code: "AAPL", name: "애플 (Apple Inc)", market: "NASDAQ" },
        { code: "BRK-B", name: "버크셔 해서웨이", market: "NYSE" },
        { code: "SPY", name: "SPDR S&P 500", market: "AMEX" },
      ],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const usBtn = screen.getByRole("button", { name: "US" });
    fireEvent.click(usBtn);

    const input = screen.getByPlaceholderText(/미국 종목명 또는 티커/);
    fireEvent.change(input, { target: { value: "Apple" } });

    expect(screen.getByText("AAPL")).toBeInTheDocument();
    expect(screen.getByText("NASDAQ")).toBeInTheDocument();
    expect(screen.getByText("NYSE")).toBeInTheDocument();
    expect(screen.getByText("AMEX")).toBeInTheDocument();

    fireEvent.click(screen.getByText("AAPL"));
    expect(useAvwapSpy).toHaveBeenCalledWith("kospi", "1D", "AAPL");
  });

  it("allows searching and selecting US ETFs with US_ETF market badge", () => {
    const useAvwapSpy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [
        { code: "QQQ", name: "Invesco QQQ Trust", market: "US_ETF" },
        { code: "TQQQ", name: "ProShares UltraPro QQQ", market: "US_ETF" },
      ],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const usBtn = screen.getByRole("button", { name: "US" });
    fireEvent.click(usBtn);

    const etfToggleBtn = screen.getByRole("button", { name: "ETF" });
    fireEvent.click(etfToggleBtn);

    const input = screen.getByPlaceholderText(/미국 ETF명 또는 티커/);
    fireEvent.change(input, { target: { value: "QQQ" } });

    expect(screen.getByText("QQQ")).toBeInTheDocument();
    expect(screen.getAllByText("US_ETF").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByText("QQQ"));
    expect(useAvwapSpy).toHaveBeenCalledWith("us_etf", "1D", "QQQ");
  });

  it("formats USD trading amount correctly with amount_unit 백만$", () => {
    const usStockChartData = {
      ...mockChartData,
      symbol: "AAPL",
      name: "애플 (AAPL)",
      market: "NASDAQ",
      amount_unit: "백만$",
      points: [
        {
          ...mockChartData.points[0],
          amount: 2500.5,
          amount_sma50: 1800.0,
        },
      ],
    };

    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: usStockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // Enable amount panel
    fireEvent.click(screen.getByText("거래대금"));
    expect(screen.getByText(/거래대금 \(백만\$\)/)).toBeInTheDocument();
    expect(screen.getByText("2.5B$")).toBeInTheDocument();
  });

  it("applies mobile responsive classes to HUD header", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    const { container } = renderWithClient(<AvwapChart />);

    const hudEl = container.querySelector("[data-testid='avwap-hud-content']");
    expect(hudEl).toHaveClass("gap-y-0.5");
    expect(hudEl).toHaveClass("sm:gap-y-1");
  });

  it("toggles legend HUD between single-line folded and expanded", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    const { getByTitle, getByTestId } = renderWithClient(<AvwapChart />);

    const hudContainer = getByTestId("avwap-hud-container");
    const hudContent = getByTestId("avwap-hud-content");
    const toggleBtn = getByTitle("범례 전체 펼치기 (늘임)");

    // Initial state: folded (overflow-hidden, flex-nowrap, 종가 prioritized)
    expect(hudContainer).toHaveClass("overflow-hidden");
    expect(hudContent).toHaveClass("flex-nowrap");
    expect(toggleBtn).toHaveTextContent("더보기 ▼");
    expect(hudContent).toHaveTextContent("종가:");
    expect(hudContent).not.toHaveTextContent("O:");

    // Click toggle button -> expanded (O: H: L: C: all shown)
    fireEvent.click(toggleBtn);
    expect(hudContainer).toHaveClass("min-h-[28px]");
    expect(hudContent).toHaveClass("flex-wrap");
    expect(toggleBtn).toHaveTextContent("접기 ▲");
    expect(hudContent).toHaveTextContent("O:");
    expect(hudContent).toHaveTextContent("C:");

    // Click again -> folded (back to 종가 prioritized)
    fireEvent.click(toggleBtn);
    expect(hudContainer).toHaveClass("overflow-hidden");
    expect(hudContent).toHaveClass("flex-nowrap");
    expect(toggleBtn).toHaveTextContent("더보기 ▼");
    expect(hudContent).toHaveTextContent("종가:");
    expect(hudContent).not.toHaveTextContent("O:");
  });

  it("toggles HP filter on and off and updates HUD and deviation panel", () => {
    const multiPointData = {
      ...mockChartData,
      points: [
        { ...mockChartData.points[0], date: "2024-01-02", close: 2500.0 },
        { ...mockChartData.points[0], date: "2024-01-03", close: 2520.0 },
        { ...mockChartData.points[0], date: "2024-01-04", close: 2550.0 },
        { ...mockChartData.points[0], date: "2024-01-05", close: 2600.0 },
      ],
    };

    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: multiPointData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // HP is enabled by default
    const hpBtn = screen.getByText("HP필터");
    expect(hpBtn).toBeInTheDocument();
    expect(screen.getByText("HP 이탈도")).toBeInTheDocument();
    expect(screen.getByText(/HP추세:/)).toBeInTheDocument();
    expect(screen.getByText(/HP이탈:/)).toBeInTheDocument();

    // Toggle HP off
    expect(screen.getByRole("button", { name: /HP추세:/ })).not.toHaveClass("line-through");
    fireEvent.click(hpBtn);
    expect(screen.queryByText("HP 이탈도")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /HP추세:/ })).toHaveClass("line-through");

    // Toggle HP back on
    fireEvent.click(hpBtn);
    expect(screen.getByText("HP 이탈도")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /HP추세:/ })).not.toHaveClass("line-through");
  });

  it("toggles 거래대금 (amount) panel on and off", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // Amount panel is disabled by default
    const amtBtn = screen.getByText("거래대금");
    expect(amtBtn).toBeInTheDocument();
    expect(screen.queryByText(/거래대금 \(조원\)/)).not.toBeInTheDocument();
    const amtLegendBtn = screen.getByRole("button", { name: /거래대금:/ });
    expect(amtLegendBtn).toHaveClass("line-through");

    // Toggle on
    fireEvent.click(amtBtn);
    expect(screen.getByText(/거래대금 \(조원\)/)).toBeInTheDocument();
    expect(amtLegendBtn).not.toHaveClass("line-through");
    expect(screen.getByText("15.4조")).toBeInTheDocument();

    // Toggle back off
    fireEvent.click(amtBtn);
    expect(screen.queryByText(/거래대금 \(조원\)/)).not.toBeInTheDocument();
    expect(amtLegendBtn).toHaveClass("line-through");
  });

  it("toggles MACD panel on and off", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // MACD panel is enabled by default
    const macdBtn = screen.getByText("MACD");
    expect(macdBtn).toBeInTheDocument();
    expect(screen.getByText("MACD (12, 26, 9)")).toBeInTheDocument();
    const macdLegendBtn = screen.getByRole("button", { name: /MACD:/ });
    expect(macdLegendBtn).not.toHaveClass("line-through");

    // Toggle off
    fireEvent.click(macdBtn);
    expect(screen.queryByText("MACD (12, 26, 9)")).not.toBeInTheDocument();
    expect(macdLegendBtn).toHaveClass("line-through");

    // Toggle back on
    fireEvent.click(macdBtn);
    expect(screen.getByText("MACD (12, 26, 9)")).toBeInTheDocument();
    expect(macdLegendBtn).not.toHaveClass("line-through");
  });

  it("toggles Stoc panel on and off", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // Stoc panel is enabled by default
    const stocBtn = screen.getByText("Stoc");
    expect(stocBtn).toBeInTheDocument();
    expect(screen.getByText("Stochastic Slow")).toBeInTheDocument();
    const stocLegendBtn = screen.getByRole("button", { name: /Stoc:/ });
    expect(stocLegendBtn).not.toHaveClass("line-through");

    // Toggle off
    fireEvent.click(stocBtn);
    expect(screen.queryByText("Stochastic Slow")).not.toBeInTheDocument();
    expect(stocLegendBtn).toHaveClass("line-through");

    // Toggle back on
    fireEvent.click(stocBtn);
    expect(screen.getByText("Stochastic Slow")).toBeInTheDocument();
    expect(stocLegendBtn).not.toHaveClass("line-through");
  });

  it("toggles ATR_M panel on and off and defaults to ON", () => {
    // Generate 60 points so ATR_M has enough data for SMA50 and ATR14
    const points60 = Array.from({ length: 60 }, (_, i) => ({
      ...mockChartData.points[0],
      date: `2024-01-${String((i % 28) + 1).padStart(2, "0")}`,
      close: 2600 + i,
      high: 2620 + i,
      low: 2590 + i,
    }));

    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: { ...mockChartData, points: points60 },
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // ATR_M panel and toggle button are enabled by default
    const atrMBtn = screen.getByText("ATR_M");
    expect(atrMBtn).toBeInTheDocument();
    expect(screen.getByText("ATR_M (from 50MA)")).toBeInTheDocument();
    const atrMLegendBtn = screen.getByRole("button", { name: /ATR_M:/ });
    expect(atrMLegendBtn).not.toHaveClass("line-through");

    // Toggle off
    fireEvent.click(atrMBtn);
    expect(screen.queryByText("ATR_M (from 50MA)")).not.toBeInTheDocument();
    expect(atrMLegendBtn).toHaveClass("line-through");

    // Toggle back on
    fireEvent.click(atrMBtn);
    expect(screen.getByText("ATR_M (from 50MA)")).toBeInTheDocument();
    expect(atrMLegendBtn).not.toHaveClass("line-through");
  });

  it("updates crosshair price lines and HUD across all panels when moving crosshair (+ cursor)", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    // Enable amount panel
    fireEvent.click(screen.getByText("거래대금"));

    expect(lastSubscribeCrosshairMoveCallback).toBeDefined();

    if (lastSubscribeCrosshairMoveCallback) {
      act(() => {
        lastSubscribeCrosshairMoveCallback!({
          time: "2024-01-02",
          point: { x: 100, y: 100 },
        });
      });
    }

    // HUD values are displayed
    expect(screen.getByText("2024-01-02")).toBeInTheDocument();
    expect(screen.getByText("2,610")).toBeInTheDocument();
    expect(screen.getByText("15.4조")).toBeInTheDocument();

    // Mouse leave / crosshair reset
    if (lastSubscribeCrosshairMoveCallback) {
      act(() => {
        lastSubscribeCrosshairMoveCallback!({
          time: null,
          point: null,
        });
      });
    }
  });

  it("toggles Supertrend on/off and opens settings popover to change parameters", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const stBtn = screen.getByText(/⚡ Supertrend/);
    expect(stBtn).toBeInTheDocument();

    // Toggle Supertrend On
    fireEvent.click(stBtn);
    expect(screen.getByText(/Supertrend\(10, 3\):/)).toBeInTheDocument();

    // Open Supertrend Settings Popover
    const gearBtn = screen.getByTitle(/Supertrend 파라미터 설정/);
    fireEvent.click(gearBtn);
    expect(screen.getByText("⚡ Supertrend 설정")).toBeInTheDocument();
    expect(screen.getByText("ATR 기간 (Period)")).toBeInTheDocument();

    // Change ATR period input
    const periodInput = screen.getByDisplayValue("10");
    fireEvent.change(periodInput, { target: { value: "14" } });
    expect(screen.getByText(/Supertrend\(14, 3\):/)).toBeInTheDocument();

    // Toggle Supertrend Off
    fireEvent.click(stBtn);
    expect(screen.getByRole("button", { name: /Supertrend\(14, 3\):/ })).toHaveClass("line-through");
  });

  it("renders stock name with screener link when stock mode is active", () => {
    const mockStockData = {
      ...mockChartData,
      market: "KOSPI",
      symbol: "018880",
      name: "한온시스템",
    };

    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockStockData,
      isLoading: false,
      error: null,
    } as any);
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [],
      isLoading: false,
    } as any);

    renderWithClient(<AvwapChart />);

    const screenerLinks = screen.getAllByRole("link", { name: /한온시스템/ });
    expect(screenerLinks.length).toBeGreaterThanOrEqual(1);

    screenerLinks.forEach((link) => {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.getAttribute("href")).toContain("search=%ED%95%9C%EC%98%A8%EC%8B%9C%EC%8A%A4%ED%85%9C");
    });
  });

  it("renders DD/FTD toggle button and displays HUD badge for distribution days and follow-through days", () => {
    const mockDdFtdData = {
      ...mockChartData,
      points: [
        {
          ...mockChartData.points[0],
          is_dd: true,
          dd_count: 4,
          dd_level: "caution" as const,
          is_ftd: true,
          ftd_status: "confirmed" as const,
        },
      ],
    };

    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockDdFtdData,
      isLoading: false,
      error: null,
    } as any);

    renderWithClient(<AvwapChart />);

    // DD/FTD toggle button exists
    const ddFtdBtn = screen.getByRole("button", { name: /DD\/FTD/ });
    expect(ddFtdBtn).toBeInTheDocument();

    // HUD badges exist
    expect(screen.getByText(/DD 4일/)).toBeInTheDocument();
    expect(screen.getByText(/\[경계\]/)).toBeInTheDocument();
    expect(screen.getByText(/⚡ FTD \(확인\)/)).toBeInTheDocument();
    const ddFtdLegendBtn = screen.getByTitle(/클릭하여 DD\/FTD 신호 마커 숨김/);
    expect(ddFtdLegendBtn).not.toHaveClass("line-through");

    // Toggle button off
    fireEvent.click(ddFtdBtn);
    expect(ddFtdLegendBtn).toHaveClass("line-through");
    expect(screen.getByTitle(/클릭하여 DD\/FTD 신호 마커 표시/)).toBeInTheDocument();
  });

  it("toggles moving average on and off when clicked in the HUD legend", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);

    renderWithClient(<AvwapChart />);

    const ema5Btn = screen.getByRole("button", { name: /EMA5:/ });
    expect(ema5Btn).toBeInTheDocument();
    expect(ema5Btn).not.toHaveClass("line-through");

    const ema10Btn = screen.getByRole("button", { name: /EMA10:/ });
    expect(ema10Btn).toBeInTheDocument();
    expect(ema10Btn).not.toHaveClass("line-through");
    expect(ema10Btn.getAttribute("title")).toContain("강조");

    // 1st click: Normal -> Highlight (강조)
    fireEvent.click(ema10Btn);
    expect(ema10Btn).not.toHaveClass("line-through");
    expect(ema10Btn).toHaveClass("ring-1");
    expect(ema10Btn.getAttribute("title")).toContain("숨김");

    // 2nd click: Highlight -> Hidden (숨김)
    fireEvent.click(ema10Btn);
    expect(ema10Btn).toHaveClass("line-through");
    expect(ema10Btn.getAttribute("title")).toContain("표시");

    // 3rd click: Hidden -> Normal (표시)
    fireEvent.click(ema10Btn);
    expect(ema10Btn).not.toHaveClass("line-through");
    expect(ema10Btn).not.toHaveClass("ring-1");
    expect(ema10Btn.getAttribute("title")).toContain("강조");
  });

  it("toggles indicators, volume, vix fix, and drawdown when clicked in HUD legend", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData,
      isLoading: false,
      error: null,
    } as any);

    renderWithClient(<AvwapChart />);

    // 1. VWAP toggle from HUD
    const vwapBtn = screen.getByRole("button", { name: /VWAP:/ });
    expect(vwapBtn).toBeInTheDocument();
    expect(vwapBtn).not.toHaveClass("line-through");
    fireEvent.click(vwapBtn);
    expect(vwapBtn).toHaveClass("line-through");
    fireEvent.click(vwapBtn);
    expect(vwapBtn).not.toHaveClass("line-through");

    // 2. Vol toggle from HUD (expand volume badge once to check detailed titles)
    fireEvent.click(screen.getByText("거래량·VIX"));
    expect(screen.getByText("거래량 (막대) & VIX Fix (초록 점선)")).toBeInTheDocument();
    const volBtn = screen.getAllByRole("button", { name: /Vol:/ })[0];
    expect(volBtn).not.toHaveClass("line-through");
    fireEvent.click(volBtn);
    expect(volBtn).toHaveClass("line-through");
    // Vol is off but Vix Fix is on -> panel stays with "VIX Fix (초록 점선)"
    expect(screen.getByText("VIX Fix (초록 점선)")).toBeInTheDocument();

    // 3. VIX Fix toggle from HUD (now both Vol and Vix Fix are off -> panel removed)
    const vixBtn = screen.getByRole("button", { name: /VIX Fix:/ });
    expect(vixBtn).toBeInTheDocument();
    expect(vixBtn).not.toHaveClass("line-through");
    fireEvent.click(vixBtn);
    expect(vixBtn).toHaveClass("line-through");
    // Both off -> panel is removed completely
    expect(screen.queryByText("거래량 (막대) & VIX Fix (초록 점선)")).not.toBeInTheDocument();
    expect(screen.queryByText("VIX Fix (초록 점선)")).not.toBeInTheDocument();

    // Turn Vol back on -> panel re-appears with "거래량 (막대)"
    fireEvent.click(volBtn);
    expect(volBtn).not.toHaveClass("line-through");
    expect(screen.getByText("거래량 (막대)")).toBeInTheDocument();

    // Turn VIX Fix back on -> panel title returns to "거래량 (막대) & VIX Fix (초록 점선)"
    fireEvent.click(vixBtn);
    expect(vixBtn).not.toHaveClass("line-through");
    expect(screen.getByText("거래량 (막대) & VIX Fix (초록 점선)")).toBeInTheDocument();

    // 4. MDD / 낙폭 toggle from HUD
    fireEvent.click(screen.getByText("낙폭 (52주)"));
    expect(screen.getByText("52주 (기본)")).toBeInTheDocument();
    const mddBtn = screen.getByRole("button", { name: /낙폭\(52주\):/ });
    expect(mddBtn).toBeInTheDocument();
    expect(mddBtn).not.toHaveClass("line-through");
    fireEvent.click(mddBtn);
    expect(mddBtn).toHaveClass("line-through");
    expect(screen.queryByText("52주 (기본)")).not.toBeInTheDocument();
    fireEvent.click(mddBtn);
    expect(mddBtn).not.toHaveClass("line-through");

    // 5. ADX / PDI / MDI toggle from HUD (toggles all 3 simultaneously and panel)
    expect(screen.getByText("ADX & DMI (14)")).toBeInTheDocument();
    const adxBtn = screen.getByRole("button", { name: /ADX:/ });
    expect(adxBtn).toBeInTheDocument();
    expect(adxBtn).not.toHaveClass("line-through");
    fireEvent.click(adxBtn);
    expect(adxBtn).toHaveClass("line-through");
    expect(screen.queryByText("ADX & DMI (14)")).not.toBeInTheDocument();
    fireEvent.click(adxBtn);
    expect(adxBtn).not.toHaveClass("line-through");
    expect(screen.getByText("ADX & DMI (14)")).toBeInTheDocument();
  });

  it("toggles between Candle and HLC Bar chart option and applies light theme", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    renderWithClient(<AvwapChart />);

    const candleBtn = screen.getByRole("button", { name: "캔들" });
    const hlcBtn = screen.getByRole("button", { name: "HLC (오닐)" });

    expect(candleBtn).toBeInTheDocument();
    expect(hlcBtn).toBeInTheDocument();
    expect(candleBtn).toHaveClass("bg-blue-600");

    // Click HLC Bar option
    fireEvent.click(hlcBtn);

    expect(hlcBtn).toHaveClass("bg-blue-600");
    expect(localStorage.getItem("mtt_chart_type")).toBe("hlc");

    // Switching back to candle
    fireEvent.click(candleBtn);
    expect(candleBtn).toHaveClass("bg-blue-600");
    expect(localStorage.getItem("mtt_chart_type")).toBe("candle");
  });

  it("renders RSI panel by default (ON, default period 4) and allows toggling and changing period", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    renderWithClient(<AvwapChart />);

    // Default ON: button exists and has active style
    const rsiToggleBtn = screen.getByRole("button", { name: "RSI(4)" });
    expect(rsiToggleBtn).toBeInTheDocument();
    expect(rsiToggleBtn).toHaveClass("text-amber-400");

    // HUD displays RSI(4)
    expect(screen.getByText("RSI(4):")).toBeInTheDocument();

    // Toggle off
    fireEvent.click(rsiToggleBtn);
    expect(rsiToggleBtn).not.toHaveClass("text-amber-400");
    expect(localStorage.getItem("mtt_rsi_enabled")).toBe("false");

    // Toggle on again
    fireEvent.click(rsiToggleBtn);
    expect(rsiToggleBtn).toHaveClass("text-amber-400");

    // Open Settings Popover
    const rsiSettingsBtn = screen.getByTitle("RSI 기간 변경");
    fireEvent.click(rsiSettingsBtn);

    expect(screen.getByText("📊 RSI 설정")).toBeInTheDocument();

    // Click preset 14
    const preset14Btn = screen.getByRole("button", { name: "14" });
    fireEvent.click(preset14Btn);

    // Verify period updated to 14
    expect(localStorage.getItem("mtt_rsi_period")).toBe("14");
    expect(screen.getByRole("button", { name: "RSI(14)" })).toBeInTheDocument();
  });

  it("opens start date calendar popover when clicking date next to target name and sets visible start date", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as any);

    renderWithClient(<AvwapChart />);

    const dateBtn = screen.getByTitle("클릭하여 차트 시작일(캘린더) 지정");
    expect(dateBtn).toBeInTheDocument();

    fireEvent.click(dateBtn);
    expect(screen.getByTestId("avwap-start-date-popover")).toBeInTheDocument();

    const dateInput = screen.getByLabelText("시작일") as HTMLInputElement;
    fireEvent.change(dateInput, { target: { value: "2024-01-02" } });

    expect(screen.getByText("(2024-01-02~)")).toBeInTheDocument();

    // Reset start date
    const resetBtn = screen.getByRole("button", { name: "기본 보기 초기화" });
    fireEvent.click(resetBtn);
    expect(screen.queryByText("(2024-01-02~)")).not.toBeInTheDocument();
  });

  it("renders Mansfield RS panel with KOSPI/KOSDAQ/S&P500/NDX/SOX options for KR stocks & ETFs, and fixes S&P500 for US", () => {
    const spy = vi.spyOn(useAvwapChartModule, "useAvwapChart");

    // 1. KR stock (KOSDAQ) -> KOSPI, KOSDAQ, S&P500, NDX, SOX all selectable
    spy.mockImplementation((mkt, _intv, _sym, enabled) => ({
      data: {
        ...mockChartData,
        market: enabled === undefined ? "KOSDAQ" : mkt.toUpperCase(),
        symbol: enabled === undefined ? "086520" : null,
        name: enabled === undefined ? "에코프로" : mkt.toUpperCase(),
      } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    }));

    const { unmount } = renderWithClient(<AvwapChart />);
    const mansfieldBtns = screen.getAllByRole("button", { name: /Mansfield RS/ });
    expect(mansfieldBtns.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(mansfieldBtns[mansfieldBtns.length - 1]);
    expect(screen.getAllByRole("button", { name: "KOSDAQ" }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("button", { name: "NDX" }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("button", { name: "SOX" }).length).toBeGreaterThanOrEqual(2);

    const ndxBtns = screen.getAllByRole("button", { name: "NDX" });
    fireEvent.click(ndxBtns[ndxBtns.length - 1]);
    expect(ndxBtns[ndxBtns.length - 1]).toHaveClass("bg-blue-600");
    unmount();

    // 2. KR ETF -> KOSPI, KOSDAQ, S&P500, NDX, SOX all selectable
    spy.mockImplementation((_mkt, _intv, _sym, enabled) => ({
      data: {
        ...mockChartData,
        market: enabled === undefined ? "ETF" : "KOSPI",
        symbol: enabled === undefined ? "122630" : null,
        name: enabled === undefined ? "KODEX 레버리지" : "KOSPI",
      } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    }));

    const res2 = renderWithClient(<AvwapChart />);
    const mansfieldBtns2 = screen.getAllByRole("button", { name: /Mansfield RS/ });
    fireEvent.click(mansfieldBtns2[mansfieldBtns2.length - 1]);
    const soxBtns = screen.getAllByRole("button", { name: "SOX" });
    expect(soxBtns.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(soxBtns[soxBtns.length - 1]);
    expect(soxBtns[soxBtns.length - 1]).toHaveClass("bg-blue-600");
    res2.unmount();

    // 3. US stock -> S&P500 fixed (no NDX/SOX benchmark selector inside Mansfield panel)
    spy.mockImplementation((_mkt, _intv, _sym, enabled) => ({
      data: {
        ...mockChartData,
        market: enabled === undefined ? "NASDAQ" : "SP500",
        symbol: enabled === undefined ? "AAPL" : null,
        name: enabled === undefined ? "Apple" : "S&P 500",
      } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    }));

    renderWithClient(<AvwapChart />);
    const mansfieldBtns3 = screen.getAllByRole("button", { name: /Mansfield RS/ });
    fireEvent.click(mansfieldBtns3[mansfieldBtns3.length - 1]);
    expect(screen.getAllByText("S&P500").length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole("button", { name: "NDX" }).length).toBe(1);
  });

  it("highlights EMA_21 on 1D and SMA_10 on 1W by default", async () => {
    const { createChart } = await import("lightweight-charts");
    const dailyMockData = {
      ...mockChartData,
      interval: "1D",
      points: mockChartData.points.map((p) => ({
        ...p,
        ma: { EMA_10: 2520, EMA_21: 2500, SMA_50: 2450 },
      })),
    };
    const weeklyMockData = {
      ...mockChartData,
      interval: "1W",
      points: mockChartData.points.map((p) => ({
        ...p,
        ma: { SMA_10: 2500, SMA_20: 2450, SMA_30: 2400 },
      })),
    };
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockImplementation((_mkt, intv) => ({
      data: (intv === "1W" ? weeklyMockData : dailyMockData) as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    }));

    renderWithClient(<AvwapChart />);

    const hasWidth4 = () => {
      const chartResults = (createChart as any).mock.results;
      const allSeries = chartResults.flatMap((r: any) =>
        r.value?.addSeries?.mock?.results?.map((s: any) => s.value) || []
      );
      return allSeries.some((s: any) =>
        s?.applyOptions?.mock?.calls?.some((args: any[]) => args[0]?.lineWidth === 4)
      );
    };

    // 1D default highlights EMA_21
    expect(hasWidth4()).toBe(true);

    const wBtn = screen.getByRole("button", { name: "W" });
    fireEvent.click(wBtn);

    // 1W default highlights SMA_10
    expect(hasWidth4()).toBe(true);
  });

  it("가격차트(main) 아래 가로바(timeScale)와 crosshair 날짜 라벨이 항상 표시된다", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    renderWithClient(<AvwapChart />);

    const mainCall = (createChart as any).mock.calls.find(
      (call: any[]) => call[0]?.getAttribute?.("data-chart-id") === "main"
    );
    expect(mainCall).toBeDefined();
    const mainOptions = mainCall[1];
    expect(mainOptions.timeScale.visible).toBe(true);
    expect(mainOptions.crosshair.vertLine.visible).toBe(true);
    expect(mainOptions.crosshair.vertLine.labelVisible).toBe(true);
    expect(mainOptions.localization?.dateFormat).toBe("yyyy-MM-dd");
  });

  it("국내 개별주 선택 시 SP/MC DB 토글이 표시되고 MC 선택 시 marcap 소스로 조회한다", () => {
    localStorage.removeItem("mtt_avwap_kr_source");
    const useAvwapSpy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: { ...mockChartData, symbol: "005930", name: "삼성전자", source: "stock_price" } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    vi.spyOn(useAvwapChartModule, "useStockSearch").mockReturnValue({
      data: [{ code: "005930", name: "삼성전자", market: "KOSPI" }],
      isLoading: false,
      error: null,
    } as any);

    renderWithClient(<AvwapChart />);

    // Initially index mode -> SP/MC toggle hidden
    expect(screen.queryByRole("button", { name: "SP" })).not.toBeInTheDocument();

    // Select KR stock
    const input = screen.getByPlaceholderText(/종목명 또는 코드/);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "삼성" } });
    fireEvent.click(screen.getAllByText("삼성전자")[0]);

    const spBtn = screen.getByRole("button", { name: "SP" });
    const mcBtn = screen.getByRole("button", { name: "MC" });
    expect(spBtn).toBeInTheDocument();
    expect(mcBtn).toBeInTheDocument();

    fireEvent.click(mcBtn);
    expect(useAvwapSpy).toHaveBeenCalledWith("kospi", "1D", "005930", true, "marcap");
    expect(localStorage.getItem("mtt_avwap_kr_source")).toBe("marcap");
    localStorage.removeItem("mtt_avwap_kr_source");
  });

  it("1D에서 21EMA 상승, 종가>21EMA, 10SMA>21EMA 조건 충족 시 붉은색 강세 깜빡임 박스를 표시한다", () => {
    const basePt = mockChartData.points[0];
    // 실제 1D 응답처럼 ma에 SMA_10이 없는 상태로 10봉 이상 구성
    const mkPt = (date: string, close: number, ema21: number) => ({
      ...basePt,
      date,
      close,
      ma: { ...basePt.ma, EMA_21: ema21, SMA_10: undefined },
    });
    const warmup = Array.from({ length: 8 }, (_, k) =>
      mkPt(`2024-01-${String(k + 1).padStart(2, "0")}`, 100, 95)
    );

    const spy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: {
        ...mockChartData,
        points: [
          ...warmup,
          mkPt("2024-01-10", 102, 96),   // Δema = +1
          mkPt("2024-01-11", 105, 98),   // Δema = +2 (> +1 > 0), close 105 > 98, sma10 100.7 > 98
        ],
      } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const { unmount } = renderWithClient(<AvwapChart />);
    const badge = screen.getByText(/강세/);
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain("animate-pulse");
    expect(badge.className).toContain("border-red-500");
    unmount();

    // 21EMA 하락 (ema21[-1] <= ema21[-2]) -> 미표시
    spy.mockReturnValue({
      data: {
        ...mockChartData,
        points: [
          ...warmup,
          mkPt("2024-01-10", 102, 99),
          mkPt("2024-01-11", 105, 98),   // Δema = -1 (<= 0)
        ],
      } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    renderWithClient(<AvwapChart />);
    expect(screen.queryByText(/강세/)).not.toBeInTheDocument();
  });

  it("작도 툴바(수평·추세·피보·채널·메모) 토글 및 접이식 메모 오버레이가 동작한다", async () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    vi.spyOn(useAvwapChartModule, "useAvwapDrawings").mockReturnValue({
      data: [
        {
          id: "drw_note1",
          market_or_symbol: "kospi",
          drawing_type: "note",
          points: [{ time: "2024-01-02", price: 2610 }],
          text: "돌파 메모",
          collapsed: false,
          color: "#38bdf8",
          line_width: 2,
          extend_right: false,
          interval_mask: "ALL",
        },
        {
          id: "drw_note2",
          market_or_symbol: "kospi",
          drawing_type: "note",
          points: [{ time: "2024-01-02", price: 2600 }],
          text: "숨겨진 메모",
          collapsed: true,
          color: "#f59e0b",
          line_width: 2,
          extend_right: false,
          interval_mask: "ALL",
        },
      ],
      isLoading: false,
      error: null,
    } as any);

    renderWithClient(<AvwapChart />);

    expect(screen.getByRole("button", { name: "수평" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "추세" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "피보" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "채널" })).toBeInTheDocument();
    const noteToolBtn = screen.getByRole("button", { name: "📝메모" });
    expect(noteToolBtn).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "추세" }));
    expect(screen.getByText(/추세선: 시작점을 클릭하세요/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "ESC 취소" }));
    expect(screen.queryByText(/추세선: 시작점을 클릭하세요/)).not.toBeInTheDocument();
  });

  it("국내 종목 배지에 KOSPI는 종목(KS), KOSDAQ은 종목(KQ)을 표시한다", () => {
    const spy = vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: { ...mockChartData, market: "KOSPI", symbol: "005930", name: "삼성전자" } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const { unmount } = renderWithClient(<AvwapChart />);
    expect(screen.getByText("종목(KS)")).toBeInTheDocument();
    unmount();

    spy.mockReturnValue({
      data: { ...mockChartData, market: "KOSDAQ", symbol: "263860", name: "지니언스" } as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    renderWithClient(<AvwapChart />);
    expect(screen.getByText("종목(KQ)")).toBeInTheDocument();
  });

  it("일목균형표 버튼은 기본 OFF이며 클릭 시 ON/OFF 토글 및 구름대 계산이 동작한다", async () => {
    localStorage.removeItem("mtt_ichimoku_enabled");
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    renderWithClient(<AvwapChart />);
    const ichiBtn = screen.getByRole("button", { name: /일목균형표/ });
    expect(ichiBtn).toBeInTheDocument();
    expect(ichiBtn).toHaveClass("bg-gray-800");

    fireEvent.click(ichiBtn);
    expect(ichiBtn).toHaveClass("bg-red-500/20");
    expect(localStorage.getItem("mtt_ichimoku_enabled")).toBe("true");

    fireEvent.click(ichiBtn);
    expect(ichiBtn).toHaveClass("bg-gray-800");
    expect(localStorage.getItem("mtt_ichimoku_enabled")).toBe("false");
    localStorage.removeItem("mtt_ichimoku_enabled");

    // Individual line toggles popover (전환/기준/후행/선행1/선행2)
    localStorage.removeItem("mtt_ichimoku_lines");
    const ichiSettingsBtn = screen.getByTitle(/일목균형표 구성선/);
    fireEvent.click(ichiSettingsBtn);
    const tenkanCb = screen.getByLabelText(/전환선/);
    const kijunCb = screen.getByLabelText(/기준선/);
    const chikouCb = screen.getByLabelText(/후행스팬/);
    const spanACb = screen.getByLabelText(/선행스팬1/);
    const spanBCb = screen.getByLabelText(/선행스팬2/);
    expect(tenkanCb).toBeChecked();
    expect(kijunCb).toBeChecked();
    expect(chikouCb).toBeChecked();
    expect(spanACb).toBeChecked();
    expect(spanBCb).toBeChecked();

    fireEvent.click(tenkanCb);
    fireEvent.click(spanBCb);
    expect(tenkanCb).not.toBeChecked();
    expect(spanBCb).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem("mtt_ichimoku_lines") || "{}")).toMatchObject({
      tenkan: false,
      kijun: true,
      chikou: true,
      spanA: true,
      spanB: false,
    });
    localStorage.removeItem("mtt_ichimoku_lines");

    const { calculateIchimoku } = await import("@/lib/ichimoku");
    const bars = Array.from({ length: 60 }, (_, i) => ({
      date: `2024-01-${String(i + 1).padStart(2, "0")}`,
      high: 100 + i + 2,
      low: 100 + i - 2,
      close: 100 + i,
    }));
    const res = calculateIchimoku(bars);
    expect(res.points.length).toBe(60 + 26);
    expect(res.points[51 + 26].spanA).not.toBeNull();
    expect(res.points[51 + 26].spanB).not.toBeNull();
    expect(res.points[0].chikou).toBe(bars[26].close);
  });

  it("메인 차트 및 지표 좌상단 배지는 기본 접힘 상태이며 클릭 시 펼쳐진다", () => {
    vi.spyOn(useAvwapChartModule, "useAvwapChart").mockReturnValue({
      data: mockChartData as any,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    renderWithClient(<AvwapChart />);
    expect(screen.queryByText("AVWAP & MAs")).not.toBeInTheDocument();

    const expandBtns = screen.getAllByTitle("클릭하여 상세 펼치기");
    fireEvent.click(expandBtns[1]); // main panel badge
    expect(screen.getByText("AVWAP & MAs")).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("클릭하여 접기"));
    expect(screen.queryByText("AVWAP & MAs")).not.toBeInTheDocument();
  });
});
import { apiClient, API_CONFIG } from "./apiClient";
import type { SyncResponse, SyncStatusResponse } from "@/types/sync";

// @MX:NOTE: API 기본 URL은 환경 변수 NEXT_PUBLIC_API_URL에서 로드되며, 기본값은 로컬호스트입니다.
// @MX:ANCHOR: API 객체 내보내기 (fan_in: useThemes, useStocks hooks + page.tsx)
// @MX:REASON: 이 api 객체는 애플리케이션의 모든 API 호출 진입점입니다.

// TypeScript interfaces matching backend Pydantic schemas
export interface ThemeDaily {
  date: string;
  theme_name: string;
  stock_count: number | null;
  avg_rs: number | null;
  change_sum: number | null;
  volume_sum: number | null;
}

export interface ThemeHistory {
  date: string;
  theme_name: string;
  avg_rs: number | null;
  stock_count: number | null;
  change_sum: number | null;
}

export interface PersistentStock {
  stock_name: string;
  appearance_count: number;
  avg_rs: number | null;
  themes: string[];
  // SPEC-MTT-017: 조회 윈도우 내 가장 최신 날짜 기준 등락률
  change_pct?: number | null;
  // SPEC-MTT-017: 소속 테마들의 RS변화량 평균
  theme_rs_change?: number | null;
}

export interface GroupActionStock {
  stock_name: string;
  rs_score: number | null;
  change_pct: number | null;
  theme_name: string;
  theme_rs_change: number | null;
  first_seen_date: string | null;
  status_threshold: number; // @MX:NOTE: 상태 분류 임계값 (SPEC-MTT-006)
}

export interface SurgingTheme {
  date: string;
  theme_name: string;
  avg_rs: number | null;
  avg_rs_5d: number | null;
  rs_change: number | null;
  stock_count: number | null;
}

export interface IntersectionStock {
  stock_name: string;
  rs_score_52w: number | null;
  rs_score_mtt: number | null;
  change_pct_52w: number | null;
  change_pct_mtt: number | null;
}

export interface IntersectionTheme {
  theme_name: string;
  intersection_stock_count: number;
  avg_rs_52w: number | null;
  avg_rs_mtt: number | null;
  stock_count_52w: number | null;
  stock_count_mtt: number | null;
  intersection_stocks: IntersectionStock[];
}

// @MX:NOTE: SPEC-MTT-013 테마 종목 데이터 인터페이스
export interface ThemeStock {
  stock_name: string;
  rs_score: number | null;
  change_pct: number | null;
}

// @MX:NOTE: SPEC-MTT-013 테마 종목 응답 인터페이스
export interface ThemeStocksResponse {
  theme_name: string;
  date: string;
  stocks: ThemeStock[];
}

export interface IntersectionResponse {
  date: string;
  themes: IntersectionTheme[];
}

export interface ChartDataPoint {
  time: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
  indicators?: Record<string, number>;
}

export interface ChartDataResponse {
  symbol: string;
  data: ChartDataPoint[];
}
export interface MacroDataPoint {
  date: string;
  sp500?: number;
  nasdaq100?: number;
  dow30?: number;
  kospi?: number;
  sox?: number;
  high_yield?: number;
  cnn_fgi?: number;
  kr_fgi?: number;
  vix?: number;
  vkospi?: number;
  pcr?: number;
  move?: number;
  vxsmh?: number;
  vxn?: number;
  us_2y?: number;
  us_10y?: number;
  /** US 10년물 기대 인플레이션율 (%) — FRED T10YIE */
  us_10y_breakeven?: number;
  us_30y?: number;
  us_spread?: number;
  kr_10y?: number;
  usdkrw?: number;
  usdjpy?: number;
  usdcny?: number;
  eurusd?: number;
  dxy?: number;
  fed_funds?: number;
  bok_base?: number;
  wti?: number;
  brent?: number;
  wti_fred?: number;
  brent_fred?: number;
  copper?: number;
  gold?: number;
  silver?: number;
  /** US M2 통화량 (십억 USD) — FRED M2SL */
  m2?: number;
  /** US 명목 GDP (십억 USD) — FRED GDP */
  gdp?: number;
  /** US 실질 GDP (십억 USD) — FRED GDPC1 */
  gdp_real?: number;
  /** 미국 GDP 대비 민간투자 비율 (%) — FRED A006RE1Q156NBEA */
  inv_gdp?: number;
  /** 미국 실업률 (%) — FRED UNRATE */
  unrate?: number;
  /** 미국 CPI YoY (%) — FRED CPIAUCSL */
  cpi?: number;
  /** 미국 Core CPI YoY (%) — FRED CPILFESL */
  core_cpi?: number;
  /** 미국 Core Sticky CPI less Shelter YoY (%) — FRED CRESTKCPIXSLTRM159SFRBATL */
  sticky_cpi?: number;
  /** 미국 PPI Final Demand YoY (%) — FRED PPIFIS */
  ppi?: number;
  /** 미국 Core PPI Final Demand Less Foods and Energy YoY (%) — FRED PPIFES */
  core_ppi?: number;
  /** 미국 PPI All Commodities YoY (장기 시계열, %) — FRED PPIACO */
  ppi_all?: number;
  /** 미국 PCE 물가지수 YoY (%) — FRED PCEPI */
  pce?: number;
  /** 미국 Core PCE 물가지수 YoY (Fed 선호 지표, %) — FRED PCEPILFE */
  core_pce?: number;
  /** 미국 민간 전업종 시간당 평균임금 YoY (%) — FRED CES0500000003 */
  wage_growth?: number;
  /** 미국 고용비용지수 ECI YoY (%) — FRED ECIALLCIV */
  eci?: number;
  /** 일평균 수출 (억 USD) — FinJump 주간, API ffill */
  export_avg?: number;
  /** ISM 제조업 PMI — Investing(월간), API ffill */
  ism_pmi?: number;
  /** 전체(코스피+코스닥) 신용잔고 (조원) — KOFIA */
  credit_total?: number;
  /** KOSPI 신용잔고 (조원) — KOFIA */
  credit_kospi?: number;
  /** KOSDAQ 신용잔고 (조원) — KOFIA */
  credit_kosdaq?: number;
  /** 전체(코스피+코스닥) 신용잔고/시가총액 (%) */
  credit_total_pct?: number;
  /** KOSPI 신용잔고/시가총액 (%) */
  credit_kospi_pct?: number;
  /** KOSDAQ 신용잔고/시가총액 (%) */
  credit_kosdaq_pct?: number;
  /** 미수금 반대매매 금액 (억원) — 신용융자 담보부족분 미포함 */
  forced_sell?: number;
  /** 미수금 대비 반대매매 비중 (%) */
  forced_sell_ratio?: number;
  /** S&P 500 선행 이익수익률 (1/PER, %) — FactSet 주간 */
  sp500_ey?: number;
  /** S&P 500 선행 PER (배) — FactSet 주간 */
  sp500_forward_pe?: number;
  /** S&P 500 선행 EPS ($) — FactSet 주간 */
  sp500_forward_eps?: number;
  /** 나스닥 100 선행 이익수익률 (%) — dollarliquidity 주간 */
  ndx_ey?: number;
  /** 나스닥 100 선행 PER (배) — dollarliquidity 주간 */
  ndx_forward_pe?: number;
  /** 미 국채 10년물 금리 (주간 밸류에이션 매칭, %) — 미 재무부 */
  fwd_dgs10?: number;
  /** 주식 위험프리미엄 (S&P 선행 EY - 국채 10년, %p) */
  risk_premium_pp?: number;
}

export interface MacroDataResponse {
  data: MacroDataPoint[];
}

export interface ValuationBandPoint {
  date: string;
  close?: number;
  per?: number;
  pbr?: number;
  div_yd?: number;
  bands: Record<string, number | null>;
}

export interface ValuationBandsResponse {
  index_name: string;
  mode: "pbr" | "per" | string;
  multiples: number[];
  data: ValuationBandPoint[];
}

export type ValuationIndex = "kospi" | "kospi200" | "kosdaq" | "kosdaq150";
export type ValuationMode = "pbr" | "per";

export interface MarketFlowPoint {
  date: string;
  time: string;
  kospi_price?: number;
  kospi200_price?: number;
  kosdaq_price?: number;
  kq150_price?: number;
  kospi_foreigner?: number;
  kospi_institution?: number;
  kospi_individual?: number;
  kospi_program?: number;
  kosdaq_foreigner?: number;
  kosdaq_institution?: number;
  kosdaq_individual?: number;
  future_foreigner?: number;
  future_institution?: number;
  future_individual?: number;
  emini_nasdaq_price?: number;
}

export interface MarketFlowResponse {
  data: MarketFlowPoint[];
}

export interface MarketBreadthResponse {
  market: "KOSPI" | "KOSDAQ";
  rise?: number | null;
  steady?: number | null;
  fall?: number | null;
}

export interface ForeignFlowPoint {
  date: string;
  net?: number;
  ma20?: number;
  ma60?: number;
  ma120?: number;
  kospi?: number;
}

export interface ForeignFlowResponse {
  etf: boolean;
  data: ForeignFlowPoint[];
}

export interface WicsTopStockItem {
  stock_name: string;
  stock_code: string;
  stock_12m_return?: number;
  sector_weight?: number;
  marcap?: number;
  rank_in_sector: number;
}

export interface WicsRankingItem {
  WICS: string;
  Rank_EW: number;
  Rank_MC: number;
  EW_12m_Return?: number;
  MC_12m_Return?: number;
  Top2_Share?: number;
  Display_EW?: string;
  Display_MC?: string;
  top_stocks?: WicsTopStockItem[];
}

export interface WicsMonthRankings {
  YearMonth: string;
  rankings: WicsRankingItem[];
}

export interface WicsRankingsResponse {
  months: WicsMonthRankings[];
}

export type WeeklyTop20Market = "ALL" | "KOSPI" | "KOSDAQ";

export interface WeeklyTop20Item {
  rank: number;
  code: string;
  name: string;
  market: string;
  weekly_return: number;
  close: number;
  prev_close: number;
  trading_value: number;
  top20_count: number;
}

export interface WeeklyTop20WeekRankings {
  year_week: string;
  week_start_date: string;
  week_end_date: string;
  rankings: WeeklyTop20Item[];
}

export interface WeeklyTop20Response {
  market: WeeklyTop20Market;
  start_week: string;
  end_week: string;
  limit: number;
  index_only: boolean;
  weeks: WeeklyTop20WeekRankings[];
}

export interface WicsIndexPoint {
  date: string;
  EW_Index?: number;
  MC_Index?: number;
}

export interface WicsIndexResponse {
  WICS: string;
  data: WicsIndexPoint[];
}

export interface WicsIndexOhlcPoint {
  time: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
}

export interface WicsIndexSectorSeries {
  WICS: string;
  points: WicsIndexOhlcPoint[];
}

export interface WicsIndexAllResponse {
  tf: string;
  weight: string;
  sectors: WicsIndexSectorSeries[];
}

export interface WicsIndexMetaResponse {
  sectors: string[];
  min_date?: string;
  max_date?: string;
}

export interface StockReturnsMetaResponse {
  sectors: string[];
  industries: string[];
  themes: string[];
  themes2: string[];
  min_date?: string | null;
  max_date?: string | null;
}

export interface StockReturnMetaItem {
  code: string;
  name: string;
  market: string;
  marcap: number;
  sector: string;
  industry: string;
  period_return?: number | null;
  rs?: number | null;
}

export interface StockReturnsTopResponse {
  tf: string;
  period: string;
  effective_start_date?: string | null;
  effective_end_date?: string | null;
  total_filtered: number;
  sectors: WicsIndexSectorSeries[];
  stock_meta: Record<string, StockReturnMetaItem>;
}

export interface StockReturnsTopParams {
  period?: HeatmapPeriod;
  tf?: "D" | "W" | "M";
  limit?: number;
  market?: "ALL" | "KOSPI" | "KOSDAQ";
  sector?: string;
  industry?: string;
  theme?: string;
  theme2?: string;
  marcapMin?: number | null;
  marcapMax?: number | null;
  startDate?: string | null;
  endDate?: string | null;
}

export type HeatmapGrouping =
  | "sector"
  | "industry"
  | "theme"
  | "theme2"
  | "kospi"
  | "kosdaq";

export type HeatmapPeriod =
  | "1D"
  | "5D"
  | "1M"
  | "3M"
  | "6M"
  | "12M"
  | "CUSTOM";

export type HeatmapSizeBy = "marcap" | "trade_value";
export type HeatmapColorBy = "return" | "trade_value_growth" | "split";

export interface StockHeatmapItem {
  code: string;
  name: string;
  market: string | null;
  marcap: number; // 억원
  ret: number | null; // 선택 기간 수익률 (%)
  rs: number | null;
  mmt?: number | null;
  weight: number; // ∛(시가총액 또는 거래대금)
  trade_value?: number | null; // 선택 기간 일평균 거래대금 (억원)
  trade_value_1d?: number | null; // 당일 거래대금 (억원)
  trade_value_5d?: number | null; // 5일 평균 거래대금 (억원)
  trade_value_20d?: number | null; // 20일 평균 거래대금 (억원)
  trade_value_growth?: number | null; // 직전 동기간 대비 거래대금 증가율 (%)
}

export interface StockHeatmapGroup {
  name: string;
  stock_count: number;
  avg_return: number | null;
  rs: number | null;
  weight: number;
  total_trade_value?: number | null;
  avg_trade_value_growth?: number | null;
  stocks: StockHeatmapItem[];
}

export interface StockHeatmapResponse {
  as_of_date: string | null;
  as_of_time?: string | null;
  grouping: HeatmapGrouping;
  period: HeatmapPeriod;
  size_by: HeatmapSizeBy;
  color_by: HeatmapColorBy;
  start_date?: string | null;
  end_date?: string | null;
  effective_start_date?: string | null;
  effective_end_date?: string | null;
  marcap_min: number | null;
  marcap_max: number | null;
  trade_value_min?: number | null;
  min_trade_value_growth?: number | null;
  min_ret?: number | null;
  min_rs?: number | null;
  mmt?: string | number[] | number | null;
  limit: number;
  stock_count: number;
  groups: StockHeatmapGroup[];
}

export interface StockHeatmapParams {
  grouping: HeatmapGrouping;
  period: HeatmapPeriod;
  sizeBy?: HeatmapSizeBy;
  colorBy?: HeatmapColorBy;
  startDate?: string | null;
  endDate?: string | null;
  marcapMin?: number | null;
  marcapMax?: number | null;
  tradeValueMin?: number | null;
  minTradeValueGrowth?: number | null;
  minRet?: number | null;
  minRs?: number | null;
  mmt?: number[] | number | string | null;
  limit: number;
}

export interface StockbeeMmRow {
  date: string;
  bo_up?: number | null;
  bo_dn?: number | null;
  five_d_r?: number | null;
  ten_d_r?: number | null;
  q_up_25p?: number | null;
  q_dn_25p?: number | null;
  m_up_25p?: number | null;
  m_dn_25p?: number | null;
  m_up_50p?: number | null;
  m_dn_50p?: number | null;
  d34_up_13p?: number | null;
  d34_dn_13p?: number | null;
  stock_count?: number | null;
  t2108?: number | null;
  kospi?: number | null;
}

export interface StockbeeMmResponse {
  data: StockbeeMmRow[];
  years: number[];
}

export type DataSource = "52w_high" | "mtt";

// @MX:NOTE: 시총 TOP 30 (backend app/routers/top30.py) 응답 인터페이스

export interface Top30Stock {
  code: string;
  name: string;
  market: string;
  marcap: number | null; // 천억원
  rank: number;
  previous_rank: number | null;
  rank_delta: number | null; // 이전순위 - 현재순위 (양수 = 상승)
  new_entrant: boolean;
  series: (number | null)[];
}

export interface Top30Response {
  date: string;
  market: string;
  compare_days: number;
  compare_date: string | null;
  compare_available: boolean;
  window_dates: string[];
  stocks: Top30Stock[];
}

export interface Top30DatesResponse {
  dates: string[];
}

export interface Top30MatrixItem {
  code: string;
  name: string;
  market: string;
  marcap: number | null; // 천억원
  rank: number;
  previous_rank: number | null;
  rank_delta: number | null;
  new_entrant: boolean;
  sector: string | null;
}

export interface Top30DateRankings {
  date: string;
  rankings: Top30MatrixItem[];
}

export interface Top30MatrixResponse {
  market: string;
  timeframe: string;
  dates: Top30DateRankings[];
}

// API functions for each endpoint
export const api = {
  // GET /api/charts/data?symbol=&indicators= → ChartDataResponse
  getChartData: async (
    symbol: string,
    indicators?: string,
    startDate?: string,
    endDate?: string
  ): Promise<ChartDataResponse> => {
    const { data } = await apiClient.get<ChartDataResponse>("/api/charts/data", {
      params: { symbol, indicators, start_date: startDate, end_date: endDate },
    });
    return data;
  },
  // GET /api/charts/above-ma?market= → ChartDataResponse
  getAboveMaData: async (
    market: string,
    startDate?: string,
    endDate?: string
  ): Promise<ChartDataResponse> => {
    const { data } = await apiClient.get<ChartDataResponse>("/api/charts/above-ma", {
      params: { market, start_date: startDate, end_date: endDate },
    });
    return data;
  },
  // GET /api/trend/top30 → Top30Response
  getTop30: async (
    date?: string | null,
    market: string = "all",
    compareDays: number = 5
  ): Promise<Top30Response> => {
    const { data } = await apiClient.get<Top30Response>("/api/trend/top30", {
      params: { date: date || undefined, market, compare_days: compareDays },
    });
    return data;
  },
  // GET /api/trend/top30/matrix → Top30MatrixResponse
  getTop30Matrix: async (
    startDate?: string | null,
    endDate?: string | null,
    market: string = "all",
    timeframe: string = "daily",
    limit: number = 30
  ): Promise<Top30MatrixResponse> => {
    const { data } = await apiClient.get<Top30MatrixResponse>("/api/trend/top30/matrix", {
      params: {
        start_date: startDate || undefined,
        end_date: endDate || undefined,
        market,
        timeframe,
        limit,
      },
    });
    return data;
  },
  // GET /api/trend/top30/dates → Top30DatesResponse
  getTop30Dates: async (timeframe: string = "daily"): Promise<Top30DatesResponse> => {
    const { data } = await apiClient.get<Top30DatesResponse>("/api/trend/top30/dates", {
      params: { timeframe },
    });
    return data;
  },

  // GET /api/charts/stockbee-mm → StockbeeMmResponse
  getStockbeeMm: async (params?: {
    market?: "all" | "kospi" | "kosdaq" | "us";
    year?: number;
    limit?: number;
    all?: boolean;
  }): Promise<StockbeeMmResponse> => {
    const { data } = await apiClient.get<StockbeeMmResponse>("/api/charts/stockbee-mm", {
      params: {
        market: params?.market,
        year: params?.year,
        limit: params?.limit,
        all: params?.all || undefined,
      },
    });
    return data;
  },
  // GET /api/charts/macro → MacroDataResponse
  getMacroData: async (
    startDate?: string,
    endDate?: string
  ): Promise<MacroDataResponse> => {
    const { data } = await apiClient.get<MacroDataResponse>("/api/charts/macro", {
      params: { start_date: startDate, end_date: endDate },
    });
    return data;
  },
  // GET /api/charts/valuation-bands → ValuationBandsResponse
  getValuationBands: async (params: {
    index?: ValuationIndex | string;
    mode?: ValuationMode | string;
    multiples?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<ValuationBandsResponse> => {
    const { data } = await apiClient.get<ValuationBandsResponse>(
      "/api/charts/valuation-bands",
      {
        params: {
          index: params.index,
          mode: params.mode,
          multiples: params.multiples,
          start_date: params.startDate,
          end_date: params.endDate,
        },
      }
    );
    return data;
  },
  // GET /api/charts/foreign-flow → ForeignFlowResponse
  getForeignFlowData: async (
    startDate?: string,
    endDate?: string,
    etf: boolean = false
  ): Promise<ForeignFlowResponse> => {
    const { data } = await apiClient.get<ForeignFlowResponse>("/api/charts/foreign-flow", {
      params: { start_date: startDate, end_date: endDate, etf },
    });
    return data;
  },
  // GET /api/charts/market-flow → MarketFlowResponse
  getMarketFlowData: async (
    startDate?: string,
    endDate?: string
  ): Promise<MarketFlowResponse> => {
    const { data } = await apiClient.get<MarketFlowResponse>("/api/charts/market-flow", {
      params: { start_date: startDate, end_date: endDate },
    });
    return data;
  },
  // GET /api/charts/market-flow/dates → string[]
  getMarketFlowDates: async (): Promise<string[]> => {
    const { data } = await apiClient.get<string[]>("/api/charts/market-flow/dates");
    return data;
  },
  // GET /api/charts/market-breadth?market=KOSPI|KOSDAQ → MarketBreadthResponse
  getMarketBreadth: async (market: "KOSPI" | "KOSDAQ"): Promise<MarketBreadthResponse> => {
    const { data } = await apiClient.get<MarketBreadthResponse>("/api/charts/market-breadth", {
      params: { market },
    });
    return data;
  },
  // GET /api/charts/wics-months → { months: string[] }
  getWicsMonths: async (): Promise<string[]> => {
    const { data } = await apiClient.get<{ months: string[] }>("/api/charts/wics-months");
    return data.months;
  },

  // GET /api/charts/wics-rankings?start_month=&end_month= → WicsRankingsResponse
  getWicsRankings: async (
    startMonth?: string,
    endMonth?: string
  ): Promise<WicsRankingsResponse> => {
    const { data } = await apiClient.get<WicsRankingsResponse>("/api/charts/wics-rankings", {
      params: { start_month: startMonth, end_month: endMonth },
    });
    return data;
  },
  // GET /api/charts/wics-weeks → { weeks: string[] }
  getWicsWeeks: async (): Promise<string[]> => {
    const { data } = await apiClient.get<{ weeks: string[] }>("/api/charts/wics-weeks");
    return data.weeks;
  },

  // GET /api/charts/wics-rankings/weekly?start_week=&end_week= → WicsRankingsResponse
  getWicsWeeklyRankings: async (
    startWeek?: string,
    endWeek?: string
  ): Promise<WicsRankingsResponse> => {
    const { data } = await apiClient.get<WicsRankingsResponse>("/api/charts/wics-rankings/weekly", {
      params: { start_week: startWeek, end_week: endWeek },
    });
    return data;
  },

  // GET /api/charts/weekly-top20/weeks → { weeks: string[] }
  getWeeklyTop20Weeks: async (): Promise<string[]> => {
    const { data } = await apiClient.get<{ weeks: string[] }>("/api/charts/weekly-top20/weeks");
    return data.weeks;
  },

  // GET /api/charts/weekly-top20?start_week=&end_week=&market=&limit=&index_only= → WeeklyTop20Response
  getWeeklyTop20: async (
    startWeek?: string,
    endWeek?: string,
    market: WeeklyTop20Market = "ALL",
    limit: number = 20,
    indexOnly: boolean = true
  ): Promise<WeeklyTop20Response> => {
    const { data } = await apiClient.get<WeeklyTop20Response>("/api/charts/weekly-top20", {
      params: { start_week: startWeek, end_week: endWeek, market, limit, index_only: indexOnly },
    });
    return data;
  },

  // GET /api/charts/wics-index?wics=&start_date=&end_date= → WicsIndexResponse
  getWicsIndex: async (
    wics: string,
    startDate?: string,
    endDate?: string
  ): Promise<WicsIndexResponse> => {
    const { data } = await apiClient.get<WicsIndexResponse>("/api/charts/wics-index", {
      params: { wics, start_date: startDate, end_date: endDate },
    });
    return data;
  },

  // GET /api/charts/wics-index/all?tf=&weight=&start_date=&end_date=&grouping=
  getWicsIndexAll: async (params?: {
    tf?: string;
    weight?: string;
    startDate?: string;
    endDate?: string;
    grouping?: "wics" | "theme" | "theme2";
  }): Promise<WicsIndexAllResponse> => {
    const { data } = await apiClient.get<WicsIndexAllResponse>("/api/charts/wics-index/all", {
      params: {
        tf: params?.tf,
        weight: params?.weight,
        start_date: params?.startDate,
        end_date: params?.endDate,
        grouping: params?.grouping,
      },
    });
    return data;
  },

  getWicsIndexMeta: async (
    grouping?: "wics" | "theme" | "theme2"
  ): Promise<WicsIndexMetaResponse> => {
    const { data } = await apiClient.get<WicsIndexMetaResponse>("/api/charts/wics-index/meta", {
      params: grouping ? { grouping } : undefined,
    });
    return data;
  },

  getStockReturnsMeta: async (): Promise<StockReturnsMetaResponse> => {
    const { data } = await apiClient.get<StockReturnsMetaResponse>("/api/charts/stock-returns/meta");
    return data;
  },

  getStockReturnsTop: async (
    params?: StockReturnsTopParams
  ): Promise<StockReturnsTopResponse> => {
    const { data } = await apiClient.get<StockReturnsTopResponse>("/api/charts/stock-returns/top", {
      params: {
        period: params?.period,
        tf: params?.tf,
        limit: params?.limit,
        market: params?.market,
        sector: params?.sector || undefined,
        industry: params?.industry || undefined,
        theme: params?.theme || undefined,
        theme2: params?.theme2 || undefined,
        marcap_min: params?.marcapMin ?? undefined,
        marcap_max: params?.marcapMax ?? undefined,
        start_date: params?.startDate || undefined,
        end_date: params?.endDate || undefined,
      },
    });
    return data;
  },
  // GET /api/dates → { dates: string[] }
  getDates: async (source: DataSource = "52w_high"): Promise<string[]> => {
    const { data } = await apiClient.get<{ dates: string[] }>("/api/dates", { params: { source } });
    return data.dates;
  },

  // GET /api/themes/daily?date= → { date, themes: ThemeDaily[] }
  getThemesDaily: async (date: string, source: DataSource = "52w_high"): Promise<ThemeDaily[]> => {
    const { data } = await apiClient.get<{ date: string; themes: ThemeDaily[] }>(
      "/api/themes/daily",
      { params: { date, source } }
    );
    return data.themes;
  },

  // GET /api/themes/surging?date=&threshold=10 → { date, threshold, themes: SurgingTheme[] }
  getThemesSurging: async (
    date: string,
    threshold = 10,
    source: DataSource = "52w_high"
  ): Promise<SurgingTheme[]> => {
    const { data } = await apiClient.get<{ date: string; threshold: number; themes: SurgingTheme[] }>(
      "/api/themes/surging",
      { params: { date, threshold, source } }
    );
    return data.themes;
  },

  // GET /api/themes/{name}/history?days=30 → { theme_name, days, history: ThemeHistory[] }
  getThemeHistory: async (
    name: string,
    days = 30,
    source: DataSource = "52w_high"
  ): Promise<ThemeHistory[]> => {
    const { data } = await apiClient.get<{ theme_name: string; days: number; history: ThemeHistory[] }>(
      `/api/themes/${encodeURIComponent(name)}/history`,
      { params: { days, source } }
    );
    return data.history;
  },

  // GET /api/stocks/persistent?days=5&min=3&date=YYYY-MM-DD → { days, min_appearances, stocks: PersistentStock[] }
  getStocksPersistent: async (
    days = 5,
    min = 3,
    source: DataSource = "52w_high",
    date?: string
  ): Promise<PersistentStock[]> => {
    const { data } = await apiClient.get<{ days: number; min_appearances: number; stocks: PersistentStock[] }>(
      "/api/stocks/persistent",
      { params: { days, min, source, ...(date ? { date } : {}) } }
    );
    return data.stocks;
  },

  // @MX:NOTE: SPEC-MTT-006 파라미터화: timeWindow, rsThreshold 지원
  // GET /api/stocks/group-action?date=&timeWindow=&rsThreshold= → { date, stocks: GroupActionStock[] }
  getStocksGroupAction: async (
    date: string,
    source: DataSource = "52w_high",
    timeWindow: number = 3,
    rsThreshold: number = 0
  ): Promise<GroupActionStock[]> => {
    const { data } = await apiClient.get<{ date: string; stocks: GroupActionStock[] }>(
      "/api/stocks/group-action",
      {
        params: {
          date,
          source,
          timeWindow, // @MX:NOTE: 시간 윈도우 (1-7일, 기본값 3)
          rsThreshold // @MX:NOTE: RS 임계값 (-10~20, 기본값 0)
        }
      }
    );
    return data.stocks;
  },

  // @MX:NOTE: SPEC-MTT-012 교집합 추천 API
  // GET /api/stocks/intersection?date= → { date, themes: IntersectionTheme[] }
  getIntersection: async (
    date: string | undefined = undefined,
    source: DataSource = "52w_high"
  ): Promise<IntersectionTheme[]> => {
    const { data } = await apiClient.get<IntersectionResponse>(
      "/api/stocks/intersection",
      {
        params: date ? { date, source } : { source }
      }
    );
    return data.themes;
  },

  // @MX:NOTE: SPEC-MTT-009 동기화 API
  // POST /api/sync → SyncResponse
  // 대량 HTML 적재는 수분 걸릴 수 있어 전역 10s 타임아웃을 덮어쓴다.
  syncData: async (): Promise<SyncResponse> => {
    const { data } = await apiClient.post<SyncResponse>("/api/sync", null, {
      timeout: 10 * 60 * 1000,
    });
    return data;
  },

  // GET /api/sync/status → SyncStatusResponse
  getSyncStatus: async (): Promise<SyncStatusResponse> => {
    const { data } = await apiClient.get<SyncStatusResponse>("/api/sync/status");
    return data;
  },

  // @MX:NOTE: SPEC-MTT-013 테마 종목 조회 API
  // GET /api/themes/{name}/stocks?date=&source= → ThemeStocksResponse
  getThemeStocks: async (
    name: string,
    date: string,
    source: DataSource = "52w_high"
  ): Promise<ThemeStock[]> => {
    const { data } = await apiClient.get<ThemeStocksResponse>(
      `/api/themes/${encodeURIComponent(name)}/stocks`,
      {
        params: { date, source }
      }
    );
    return data.stocks;
  },

  // GET /api/heatmap/stocks → StockHeatmapResponse
  getStockHeatmap: async (
    params: StockHeatmapParams
  ): Promise<StockHeatmapResponse> => {
    const mmtParam = Array.isArray(params.mmt)
      ? params.mmt.length > 0
        ? params.mmt.join(",")
        : undefined
      : params.mmt ?? undefined;

    const { data } = await apiClient.get<StockHeatmapResponse>(
      "/api/heatmap/stocks",
      {
        params: {
          grouping: params.grouping,
          period: params.period,
          size_by: params.sizeBy ?? undefined,
          color_by: params.colorBy ?? undefined,
          start_date: params.startDate ?? undefined,
          end_date: params.endDate ?? undefined,
          marcap_min: params.marcapMin ?? undefined,
          marcap_max: params.marcapMax ?? undefined,
          trade_value_min: params.tradeValueMin ?? undefined,
          min_trade_value_growth: params.minTradeValueGrowth ?? undefined,
          min_ret: params.minRet ?? undefined,
          min_rs: params.minRs ?? undefined,
          mmt: mmtParam,
          limit: params.limit,
        },
      }
    );
    return data;
  },

  // GET /api/charts/avwap → AvwapChartResponse
  getAvwapChartData: async (
    market: string = "kospi",
    interval: string = "1D",
    symbol?: string | null,
    source: KrPriceSource = "stock_price"
  ): Promise<AvwapChartResponse> => {
    const { data } = await apiClient.get<AvwapChartResponse>("/api/charts/avwap", {
      params: { market, interval, symbol: symbol || undefined, source },
    });
    return data;
  },

  // GET /api/charts/supply-demand → SupplyDemandResponse (프리셋 합계 포함, 1회 로드)
  getSupplyDemand: async (code: string): Promise<SupplyDemandResponse> => {
    const { data } = await apiClient.get<SupplyDemandResponse>("/api/charts/supply-demand", {
      params: { code },
    });
    return data;
  },

  // GET /api/charts/supply-demand/period-sums → 커스텀 기간 합계만
  getSupplyDemandPeriodSums: async (
    code: string,
    sumStart: string,
    sumEnd: string
  ): Promise<SupplyDemandPeriodSumsResponse> => {
    const { data } = await apiClient.get<SupplyDemandPeriodSumsResponse>(
      "/api/charts/supply-demand/period-sums",
      {
        params: { code, sum_start: sumStart, sum_end: sumEnd },
      }
    );
    return data;
  },

  // GET /api/charts/supply-demand/price-profile → 수급별 매물대 데이터
  getSupplyDemandPriceProfile: async (
    code: string,
    params?: {
      preset?: string;
      start?: string;
      end?: string;
      bins?: number;
    }
  ): Promise<SupplyDemandPriceProfileResponse> => {
    const { data } = await apiClient.get<SupplyDemandPriceProfileResponse>(
      "/api/charts/supply-demand/price-profile",
      {
        params: {
          code,
          preset: params?.preset,
          start: params?.start,
          end: params?.end,
          bins: params?.bins,
        },
      }
    );
    return data;
  },

  // GET /api/charts/stocks/search → StockSearchResult[]
  searchStocks: async (
    query: string,
    type: "stock" | "etf" | "all" = "stock",
    limit: number = 10,
    market?: "kr" | "us" | "all" | string
  ): Promise<StockSearchResult[]> => {
    if (!query || !query.trim()) return [];
    const { data } = await apiClient.get<StockSearchResult[]>("/api/charts/stocks/search", {
      params: { q: query.trim(), type, limit, market: market || undefined },
    });
    return data;
  },

  // Custom AVWAP Anchors API
  getCustomAnchors: async (
    target?: string,
    includeInactive: boolean = false
  ): Promise<CustomAnchorResponse[]> => {
    const { data } = await apiClient.get<CustomAnchorResponse[]>("/api/charts/avwap/anchors", {
      params: { target, include_inactive: includeInactive },
    });
    return data;
  },

  addCustomAnchor: async (
    payload: CustomAnchorCreate
  ): Promise<CustomAnchorResponse> => {
    const { data } = await apiClient.post<CustomAnchorResponse>("/api/charts/avwap/anchors", payload);
    return data;
  },
  getTrendUpBreadthData: async (
    universe: string = "krx300",
    startDate?: string,
    endDate?: string
  ): Promise<TrendUpBreadthResponse> => {
    const { data } = await apiClient.get<TrendUpBreadthResponse>(
      "/api/charts/trend-up-breadth",
      {
        params: {
          universe,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        },
      }
    );
    return data;
  },
  updateCustomAnchor: async (
    id: string,
    payload: CustomAnchorUpdate
  ): Promise<CustomAnchorResponse> => {
    const { data } = await apiClient.put<CustomAnchorResponse>(`/api/charts/avwap/anchors/${id}`, payload);
    return data;
  },

  deleteCustomAnchor: async (
    id: string,
    target?: string,
    anchorDate?: string
  ): Promise<{ status: string; deleted_id?: string; suppressed_id?: string }> => {
    const { data } = await apiClient.delete<{ status: string; deleted_id?: string; suppressed_id?: string }>(
      `/api/charts/avwap/anchors/${id}`,
      { params: { target, anchor_date: anchorDate } }
    );
    return data;
  },

  resetAnchors: async (
    target: string
  ): Promise<{ status: string; target: string }> => {
    const { data } = await apiClient.post<{ status: string; target: string }>(
      "/api/charts/avwap/anchors/reset",
      null,
      { params: { target } }
    );
    return data;
  },

  // AVWAP Chart Drawings & Collapsible Notes API
  getAvwapDrawings: async (target: string): Promise<ChartDrawingResponse[]> => {
    const { data } = await apiClient.get<ChartDrawingResponse[]>("/api/charts/avwap/drawings", {
      params: { target },
    });
    return data;
  },

  addAvwapDrawing: async (payload: ChartDrawingCreate): Promise<ChartDrawingResponse> => {
    const { data } = await apiClient.post<ChartDrawingResponse>("/api/charts/avwap/drawings", payload);
    return data;
  },

  updateAvwapDrawing: async (
    id: string,
    payload: ChartDrawingUpdate
  ): Promise<ChartDrawingResponse> => {
    const { data } = await apiClient.put<ChartDrawingResponse>(`/api/charts/avwap/drawings/${id}`, payload);
    return data;
  },

  deleteAvwapDrawing: async (id: string): Promise<{ status: string; deleted_id: string }> => {
    const { data } = await apiClient.delete<{ status: string; deleted_id: string }>(
      `/api/charts/avwap/drawings/${id}`
    );
    return data;
  },

  resetAvwapDrawings: async (target: string): Promise<{ status: string; target: string; deleted_count: number }> => {
    const { data } = await apiClient.post<{ status: string; target: string; deleted_count: number }>(
      "/api/charts/avwap/drawings/reset",
      null,
      { params: { target } }
    );
    return data;
  },

  // POST /api/charts/returns/compare
  compareReturns: async (
    req: ReturnComparisonRequest
  ): Promise<ReturnComparisonResponse> => {
    const { data } = await apiClient.post<ReturnComparisonResponse>(
      "/api/charts/returns/compare",
      req
    );
    return data;
  },

  // Streamlit Watchlist ("Daily Focus") API
  checkDailyFocus: async (code: string): Promise<DailyFocusStatusResponse> => {
    const { data } = await apiClient.get<DailyFocusStatusResponse>("/api/stocks/watchlist/daily-focus", {
      params: { code },
    });
    return data;
  },

  addToDailyFocus: async (payload: DailyFocusAddRequest): Promise<DailyFocusAddResponse> => {
    const { data } = await apiClient.post<DailyFocusAddResponse>(
      "/api/stocks/watchlist/daily-focus",
      payload
    );
    return data;
  },

  getAvwapWatchlist: async (): Promise<AvwapWatchGroup[]> => {
    const { data } = await apiClient.get<AvwapWatchGroup[]>("/api/stocks/avwap-watchlist");
    return data;
  },
};

export interface AvwapWatchItem {
  code: string;
  name: string;
  country: string;
  asset_type: string;
  supported: boolean;
}

export interface AvwapWatchGroup {
  id: number;
  name: string;
  items: AvwapWatchItem[];
}


export interface CustomAnchorCreate {
  market_or_symbol: string;
  anchor_date: string;
  label?: string | null;
  color?: string;
  interval_mask?: string;
}

export interface CustomAnchorUpdate {
  label?: string | null;
  color?: string | null;
  anchor_date?: string | null;
  interval_mask?: string | null;
  is_active?: boolean | null;
}

export interface CustomAnchorResponse {
  id: string;
  market_or_symbol: string;
  anchor_date: string;
  label?: string | null;
  color: string;
  interval_mask: string;
  is_active: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}


export interface StockSearchResult {
  code: string;
  name: string;
  market: string;
}

export interface AvwapPoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  change_pct: number | null;
  ma: Record<string, number | null>;
  vol_ma: number | null;
  amount: number | null;
  amount_sma50: number | null;
  bb_upper: number | null;
  vix_fix: number | null;
  rsi: number | null;
  mdd: number | null;
  h52_chg: number | null;
  dd_52w?: number | null;
  dd_3y?: number | null;
  vwap: number | null;
  hvwap: number | null;
  lvwap: number | null;
  // DD & FTD
  is_dd?: boolean | null;
  dd_count?: number | null;
  dd_level?: "normal" | "caution" | "danger" | null;
  is_ftd?: boolean | null;
  ftd_status?: "confirmed" | "failed" | null;
}

export interface AvwapAnchorValue {
  date: string;
  value: number;
}

export interface AvwapAnchorSeries {
  id: string;
  name: string;
  anchor_date: string;
  color: string;
  values: AvwapAnchorValue[];
}

export interface AvwapChartResponse {
  market: string;
  symbol?: string | null;
  name?: string | null;
  interval: string;
  amount_unit?: string;
  points: AvwapPoint[];
  anchors: AvwapAnchorSeries[];
  preset_dates: string[];
  source?: KrPriceSource | null;
}

// 국내 개별주 AVWAP 가격 DB (선택 소스 우선, 없으면 백엔드가 나머지로 fallback)
export type KrPriceSource = "stock_price" | "marcap";

export type ChartDrawingType = "hline" | "trendline" | "fib" | "channel" | "note" | "long_pos" | "measure";

export interface ChartDrawingPoint {
  time: string;
  price: number;
}

export interface ChartDrawingCreate {
  market_or_symbol: string;
  drawing_type: ChartDrawingType;
  points: ChartDrawingPoint[];
  text?: string | null;
  collapsed?: boolean;
  color?: string;
  line_width?: number;
  extend_right?: boolean;
  interval_mask?: string;
}

export interface ChartDrawingUpdate {
  points?: ChartDrawingPoint[];
  text?: string | null;
  collapsed?: boolean;
  color?: string;
  line_width?: number;
  extend_right?: boolean;
  interval_mask?: string;
}

export interface ChartDrawingResponse {
  id: string;
  market_or_symbol: string;
  drawing_type: ChartDrawingType;
  points: ChartDrawingPoint[];
  text?: string | null;
  collapsed: boolean;
  color: string;
  line_width: number;
  extend_right: boolean;
  interval_mask: string;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface DailyFocusAddRequest {
  code: string;
  name: string;
  entry_price?: number | null;
  atr14?: number | null;
}

export interface DailyFocusAddResponse {
  added: boolean;
  already_exists: boolean;
  group_name: string;
  code: string;
  name: string;
}

export interface DailyFocusStatusResponse {
  code: string;
  in_daily_focus: boolean;
  entry_price?: number | null;
  stop_price?: number | null;
  sell_price?: number | null;
  atr14?: number | null;
}

// Supply Demand (AVWAP 수급) Types
export interface SupplyDemandSumPeriod {
  preset: string;
  start: string;
  end: string;
  label: string;
}

export interface SupplyDemandPoint {
  date: string;
  close: number;
  force_oscillator: number | null;
  accumulation_3ma: Record<string, number | null>;
  dispersion_pct: Record<string, number | null>;
}

export interface SupplyDemandTableRow {
  label: string;
  [key: string]: string | number | null | undefined;
}

export interface DispersionTableRow {
  stat?: string;
  date?: string;
  [key: string]: string | number | null | undefined;
}

export interface PeriodSumItem {
  investor: string;
  value: number;
}

export interface PeriodSumsPresetBundle {
  sum_period: SupplyDemandSumPeriod;
  period_sums: PeriodSumItem[];
}

export interface SupplyDemandPeriodSumsResponse {
  code: string;
  name: string;
  unit?: string;
  sum_period: SupplyDemandSumPeriod;
  period_sums: PeriodSumItem[];
}

export interface SupplyDemandResponse {
  code: string;
  name: string;
  unit?: string;
  data_first: string;
  data_last: string;
  sum_period: SupplyDemandSumPeriod;
  series: SupplyDemandPoint[];
  table_supply: SupplyDemandTableRow[];
  table_lds: SupplyDemandTableRow[];
  table_dispersion_stats: DispersionTableRow[];
  table_dispersion_recent: DispersionTableRow[];
  table_dispersion_peak: DispersionTableRow[];
  period_sums: PeriodSumItem[];
  period_sums_by_preset: Record<string, PeriodSumsPresetBundle>;
  columns: string[];
}

export interface SupplyDemandPriceProfileBin {
  bin_index: number;
  price_low: number;
  price_high: number;
  price_label: string;
  days: number;
  개인: number;
  외국인: number;
  금융투자: number;
  연기금: number;
  기관계?: number;
  보험?: number;
  투신?: number;
  기타금융?: number;
  은행?: number;
  사모?: number;
  기타법인?: number;
  기타외국인?: number;
  세력?: number;
  거래량?: number;
  [key: string]: string | number | undefined;
}

export interface PriceProfilePoint {
  date: string;
  close: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  change_pct?: number;
}

export interface SupplyDemandPriceProfileResponse {
  code: string;
  name: string;
  market: string;
  unit?: string;
  data_first: string;
  data_last: string;
  start: string;
  end: string;
  label: string;
  preset: string;
  min_price: number;
  max_price: number;
  step_size: number;
  bins: SupplyDemandPriceProfileBin[];
  price_series: PriceProfilePoint[];
  investors: string[];
  total_period_sums: Record<string, number>;
}



// Return Comparison (수익률 비교) Types
export interface ReturnComparisonItem {
  code: string;
  name?: string | null;
  market?: string | null;
  type?: string | null;
}

export interface ReturnComparisonRequest {
  items: ReturnComparisonItem[];
  start_date?: string | null;
  end_date?: string | null;
}

export interface ReturnDataPoint {
  date: string;
  close: number;
  return_pct: number;
}

export interface ReturnSeries {
  code: string;
  name: string;
  market: string;
  type: string;
  currency: string;
  color?: string | null;
  data: ReturnDataPoint[];
}

export interface ReturnStatistics {
  code: string;
  name: string;
  start_price?: number | null;
  end_price?: number | null;
  currency: string;
  return_1w?: number | null;
  return_1m?: number | null;
  return_3m?: number | null;
  return_6m?: number | null;
  return_1y?: number | null;
  return_ytd?: number | null;
  period_return?: number | null;
  max_return?: number | null;
  min_return?: number | null;
  mean_return?: number | null;
  volatility?: number | null;
}

export interface CorrelationMatrix {
  labels: string[];
  matrix: (number | null)[][];
}

export interface RollingCorrelationPoint {
  date: string;
  corr: number;
}

export interface RollingCorrelationPair {
  pair: string;
  data: RollingCorrelationPoint[];
}

export interface ReturnComparisonResponse {
  start_date: string;
  end_date: string;
  series: ReturnSeries[];
  statistics: ReturnStatistics[];
  correlations: Record<string, CorrelationMatrix | null>;
  rolling_correlations: Record<string, RollingCorrelationPair[]>;
}

// Trend-up Breadth Types
export interface HistogramBin {
  x_start: number;
  x_end: number;
  x_label: string;
  count: number;
  is_latest_bin: boolean;
}

export interface DistributionStats {
  latest?: number | null;
  percentile?: number | null;
  median?: number | null;
  mean?: number | null;
  min?: number | null;
  max?: number | null;
  total_days: number;
  start_date?: string | null;
  end_date?: string | null;
  bins: HistogramBin[];
}

export interface TrendUpBreadthPoint {
  time: string;
  trend_up_ratio?: number | null;
  trend_up_ratio_5ma?: number | null;
  trend_up_stocks?: number | null;
  total_stocks?: number | null;
}

export interface TrendUpBreadthResponse {
  universe: string;
  universe_name: string;
  index_data: ChartDataPoint[];
  breadth_data: TrendUpBreadthPoint[];
  distribution_daily: DistributionStats;
  distribution_5ma: DistributionStats;
}

export async function getTrendUpBreadthData(
  universe: string = "krx300",
  startDate?: string,
  endDate?: string
): Promise<TrendUpBreadthResponse> {
  const { data } = await apiClient.get<TrendUpBreadthResponse>(
    "/api/charts/trend-up-breadth",
    {
      params: {
        universe,
        start_date: startDate || undefined,
        end_date: endDate || undefined,
      },
    }
  );
  return data;
}

export { API_CONFIG };
export default apiClient;

from pydantic import BaseModel, ConfigDict
from typing import List, Dict, Optional, Any, Union

# --- Common/General Schemas ---
class DatesResponse(BaseModel):
    dates: List[str]

# --- Chart Schemas ---
class ChartDataPoint(BaseModel):
    time: str
    open: Optional[float] = None
    high: Optional[float] = None
    low: Optional[float] = None
    close: Optional[float] = None
    volume: Optional[float] = 0
    indicators: Optional[Dict[str, Any]] = None

class ChartDataResponse(BaseModel):
    symbol: str
    data: List[ChartDataPoint]

# --- Macro Schemas ---
class MacroDataPoint(BaseModel):
    date: str
    sp500: Optional[float] = None
    nasdaq100: Optional[float] = None
    dow30: Optional[float] = None
    kospi: Optional[float] = None
    sox: Optional[float] = None
    high_yield: Optional[float] = None
    cnn_fgi: Optional[float] = None
    kr_fgi: Optional[float] = None
    vix: Optional[float] = None
    vkospi: Optional[float] = None
    pcr: Optional[float] = None
    move: Optional[float] = None
    vxsmh: Optional[float] = None        # Cboe SMH Volatility Index → index_ohlcv(index_name='vxsmh')
    vxn: Optional[float] = None          # Cboe Nasdaq 100 Volatility Index → index_ohlcv(index_name='vxn')
    us_2y: Optional[float] = None
    us_10y: Optional[float] = None
    us_10y_breakeven: Optional[float] = None  # FRED T10YIE (10-Year Breakeven Inflation Rate, %) → fred_macro
    us_30y: Optional[float] = None
    us_spread: Optional[float] = None
    kr_10y: Optional[float] = None
    usdkrw: Optional[float] = None
    usdjpy: Optional[float] = None
    usdcny: Optional[float] = None
    eurusd: Optional[float] = None
    dxy: Optional[float] = None
    fed_funds: Optional[float] = None
    bok_base: Optional[float] = None
    wti: Optional[float] = None          # Investing CL → index_ohlcv
    brent: Optional[float] = None        # Investing LCO → index_ohlcv
    wti_fred: Optional[float] = None     # FRED DCOILWTICO → fred_macro
    brent_fred: Optional[float] = None   # FRED DCOILBRENTEU → fred_macro
    copper: Optional[float] = None       # Yahoo HG=F → index_ohlcv
    gold: Optional[float] = None         # Yahoo GC=F → index_ohlcv
    silver: Optional[float] = None       # Yahoo SI=F → index_ohlcv
    m2: Optional[float] = None           # FRED M2SL (월간 M2 통화량, 십억 달러) → fred_macro
    gdp: Optional[float] = None          # FRED GDP (명목 GDP, 십억 달러) → fred_macro
    gdp_real: Optional[float] = None     # FRED GDPC1 (실질 GDP, 십억 달러) → fred_macro
    inv_gdp: Optional[float] = None      # FRED A006RE1Q156NBEA (미국 GDP 대비 민간투자 비율, %) → fred_macro
    unrate: Optional[float] = None       # FRED UNRATE (미국 실업률, %) → fred_macro
    cpi: Optional[float] = None          # FRED CPIAUCSL pc1 (미국 CPI YoY, %) → fred_macro
    core_cpi: Optional[float] = None     # FRED CPILFESL pc1 (미국 Core CPI YoY, %) → fred_macro
    sticky_cpi: Optional[float] = None   # FRED CRESTKCPIXSLTRM159SFRBATL (미국 Core Sticky CPI less Shelter YoY, %) → fred_macro
    ppi: Optional[float] = None          # FRED PPIFIS pc1 (미국 PPI Final Demand YoY, %) → fred_macro
    core_ppi: Optional[float] = None     # FRED PPIFES pc1 (미국 Core PPI Final Demand Less Foods and Energy YoY, %) → fred_macro
    ppi_all: Optional[float] = None      # FRED PPIACO pc1 (미국 PPI All Commodities YoY, 장기 시계열, %) → fred_macro
    pce: Optional[float] = None          # FRED PCEPI pc1 (미국 PCE 물가지수 YoY, %) → fred_macro
    core_pce: Optional[float] = None     # FRED PCEPILFE pc1 (미국 Core PCE 물가지수 YoY, Fed 선호 지표, %) → fred_macro
    wage_growth: Optional[float] = None  # FRED CES0500000003 pc1 (미국 민간 전업종 시간당 평균임금 YoY, %) → fred_macro
    eci: Optional[float] = None          # FRED ECIALLCIV pc1 (미국 고용비용지수 ECI YoY, %) → fred_macro
    export_avg: Optional[float] = None   # kr_export_avg (FinJump 주간, 조회 시 ffill)
    ism_pmi: Optional[float] = None      # Investing ISM_PMI(발표일 원본) → 조회 시 참조월 정규화+ffill
    credit_total: Optional[float] = None       # 전체(KP+KQ) 신용잔고 (조원) — kofia_credit_loan
    credit_kospi: Optional[float] = None       # KOSPI 신용잔고 (조원) — kofia_credit_loan
    credit_kosdaq: Optional[float] = None      # KOSDAQ 신용잔고 (조원) — kofia_credit_loan
    credit_total_pct: Optional[float] = None   # 전체(KP+KQ) 신용잔고/시가총액 (%)
    credit_kospi_pct: Optional[float] = None   # KOSPI 신용잔고/시가총액 (%)
    credit_kosdaq_pct: Optional[float] = None  # KOSDAQ 신용잔고/시가총액 (%)
    forced_sell: Optional[float] = None        # 미수금 반대매매 금액 (억원) — kofia_stock_money
    forced_sell_ratio: Optional[float] = None  # 미수금 대비 반대매매 비중 (%)
    sp500_ey: Optional[float] = None           # S&P 500 선행 이익수익률 (1/PER, %) — us_forward_ep
    sp500_forward_pe: Optional[float] = None   # S&P 500 선행 PER (배) — us_forward_ep
    sp500_forward_eps: Optional[float] = None  # S&P 500 선행 EPS ($) — us_forward_ep
    ndx_ey: Optional[float] = None             # 나스닥 100 선행 이익수익률 (%) — us_forward_ep
    ndx_forward_pe: Optional[float] = None     # 나스닥 100 선행 PER (배) — us_forward_ep
    fwd_dgs10: Optional[float] = None          # 미 국채 10년물 금리 (주간 밸류에이션 매칭, %) — us_forward_ep
    risk_premium_pp: Optional[float] = None    # 주식 위험프리미엄 (S&P 선행 EY - 국채 10년, %p) — us_forward_ep

class MacroDataResponse(BaseModel):
    data: List[MacroDataPoint]


# --- Valuation Bands (PER/PBR) ---
class ValuationBandPoint(BaseModel):
    date: str
    close: Optional[float] = None
    per: Optional[float] = None
    pbr: Optional[float] = None
    div_yd: Optional[float] = None
    bands: Dict[str, Optional[float]]


class ValuationBandsResponse(BaseModel):
    index_name: str
    mode: str  # 'pbr' | 'per'
    multiples: List[float]
    data: List[ValuationBandPoint]


# --- Stockbee Market Monitor ---
class StockbeeMmRow(BaseModel):
    date: str
    bo_up: Optional[float] = None
    bo_dn: Optional[float] = None
    five_d_r: Optional[float] = None
    ten_d_r: Optional[float] = None
    q_up_25p: Optional[float] = None
    q_dn_25p: Optional[float] = None
    m_up_25p: Optional[float] = None
    m_dn_25p: Optional[float] = None
    m_up_50p: Optional[float] = None
    m_dn_50p: Optional[float] = None
    d34_up_13p: Optional[float] = None
    d34_dn_13p: Optional[float] = None
    stock_count: Optional[float] = None
    t2108: Optional[float] = None
    kospi: Optional[float] = None


class StockbeeMmResponse(BaseModel):
    data: List[StockbeeMmRow]
    years: List[int] = []


# --- Market Flow Schemas ---
class MarketFlowPoint(BaseModel):
    date: str
    time: str
    kospi_price: Optional[float] = None
    kospi200_price: Optional[float] = None
    kosdaq_price: Optional[float] = None
    kq150_price: Optional[float] = None
    kospi_foreigner: Optional[float] = None
    kospi_institution: Optional[float] = None
    kospi_individual: Optional[float] = None
    kospi_program: Optional[float] = None
    kosdaq_foreigner: Optional[float] = None
    kosdaq_institution: Optional[float] = None
    kosdaq_individual: Optional[float] = None
    future_foreigner: Optional[float] = None
    future_institution: Optional[float] = None
    future_individual: Optional[float] = None
    emini_nasdaq_price: Optional[float] = None

class MarketFlowResponse(BaseModel):
    data: List[MarketFlowPoint]


class MarketBreadthResponse(BaseModel):
    market: str
    rise: Optional[int] = None
    steady: Optional[int] = None
    fall: Optional[int] = None


# --- Foreign Spot/Futures Flow Schemas (#12) ---
class ForeignFlowPoint(BaseModel):
    date: str
    net: Optional[float] = None
    ma20: Optional[float] = None
    ma60: Optional[float] = None
    ma120: Optional[float] = None
    kospi: Optional[float] = None


class ForeignFlowResponse(BaseModel):
    etf: bool
    data: List[ForeignFlowPoint]


# --- WICS Ranking Schemas ---
class WicsMonthResponse(BaseModel):
    months: List[str]
class WicsWeekResponse(BaseModel):
    weeks: List[str]

class WicsTopStockItem(BaseModel):
    stock_name: str
    stock_code: str
    stock_12m_return: Optional[float] = None
    sector_weight: Optional[float] = None
    marcap: Optional[float] = None
    rank_in_sector: int

class WicsRankingItem(BaseModel):
    WICS: str
    Rank_EW: int
    Rank_MC: int
    EW_12m_Return: Optional[float] = None
    MC_12m_Return: Optional[float] = None
    Top2_Share: Optional[float] = None
    Display_EW: Optional[str] = None
    Display_MC: Optional[str] = None
    top_stocks: Optional[List[WicsTopStockItem]] = None

class WicsMonthRankings(BaseModel):
    YearMonth: str
    rankings: List[WicsRankingItem]

class WicsRankingsResponse(BaseModel):
    months: List[WicsMonthRankings]

class WicsIndexPoint(BaseModel):
    date: str
    EW_Index: Optional[float] = None
    MC_Index: Optional[float] = None

class WicsIndexResponse(BaseModel):
    WICS: str
    data: List[WicsIndexPoint]


class WicsIndexOhlcPoint(BaseModel):
    time: str
    open: Optional[float] = None
    high: Optional[float] = None
    low: Optional[float] = None
    close: Optional[float] = None


class WicsIndexSectorSeries(BaseModel):
    WICS: str
    points: List[WicsIndexOhlcPoint]


class WicsIndexAllResponse(BaseModel):
    tf: str
    weight: str
    sectors: List[WicsIndexSectorSeries]


class WicsIndexMetaResponse(BaseModel):
    sectors: List[str]
    min_date: Optional[str] = None
    max_date: Optional[str] = None


class StockReturnsMetaResponse(BaseModel):
    sectors: List[str]
    industries: List[str]
    themes: List[str]
    themes2: List[str]
    min_date: Optional[str] = None
    max_date: Optional[str] = None


class StockReturnMetaItem(BaseModel):
    code: str
    name: str
    market: str
    marcap: float
    sector: str
    industry: str
    period_return: Optional[float] = None
    rs: Optional[int] = None


class StockReturnsTopResponse(BaseModel):
    tf: str
    period: str
    effective_start_date: Optional[str] = None
    effective_end_date: Optional[str] = None
    total_filtered: int = 0
    sectors: List[WicsIndexSectorSeries]
    stock_meta: Dict[str, StockReturnMetaItem] = {}


# --- Theme Schemas ---
class ThemeDailyItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    
    date: str
    theme_name: str
    data_source: str
    stock_count: Optional[int] = None
    avg_rs: Optional[float] = None
    change_sum: Optional[float] = None
    volume_sum: Optional[float] = None

class ThemeDailyResponse(BaseModel):
    date: str
    themes: List[ThemeDailyItem]

class ThemeSurgingItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    
    date: str
    theme_name: str
    stock_count: Optional[int] = None
    avg_rs: Optional[float] = None
    avg_rs_5d: Optional[float] = None
    rs_change: Optional[float] = None
    change_sum: Optional[float] = None
    volume_sum: Optional[float] = None

class ThemeSurgingResponse(BaseModel):
    date: str
    threshold: float
    themes: List[ThemeSurgingItem]

class ThemeHistoryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    
    date: str
    theme_name: str
    avg_rs: Optional[float] = None
    stock_count: Optional[int] = None
    change_sum: Optional[float] = None

class ThemeHistoryResponse(BaseModel):
    theme_name: str
    days: int
    history: List[ThemeHistoryItem]

class ThemeStockItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    
    stock_name: str
    rs_score: Optional[float] = None
    change_pct: Optional[float] = None

class ThemeStocksResponse(BaseModel):
    theme_name: str
    date: str
    stocks: List[ThemeStockItem]

# --- Stock Schemas ---
class PersistentStockItem(BaseModel):
    stock_name: str
    appearance_count: int
    avg_rs: Optional[float] = None
    themes: List[str]
    change_pct: Optional[float] = None
    theme_rs_change: Optional[float] = None

class PersistentStocksResponse(BaseModel):
    days: int
    min_appearances: int
    stocks: List[PersistentStockItem]

class GroupActionItem(BaseModel):
    stock_name: str
    rs_score: Optional[float] = None
    change_pct: Optional[float] = None
    theme_name: str
    theme_rs_change: Optional[float] = None
    first_seen_date: Optional[str] = None
    status_threshold: int

class GroupActionResponse(BaseModel):
    date: str
    stocks: List[GroupActionItem]

class IntersectionStockItem(BaseModel):
    stock_name: str
    rs_score_52w: Optional[float] = None
    rs_score_mtt: Optional[float] = None
    change_pct_52w: Optional[float] = None
    change_pct_mtt: Optional[float] = None

class IntersectionThemeItem(BaseModel):
    theme_name: str
    intersection_stock_count: int
    avg_rs_52w: Optional[float] = None
    avg_rs_mtt: Optional[float] = None
    stock_count_52w: Optional[int] = None
    stock_count_mtt: Optional[int] = None
    intersection_stocks: List[IntersectionStockItem]

class IntersectionResponse(BaseModel):
    date: str
    theme_count: int
    total_stock_count: int
    themes: List[IntersectionThemeItem]

# --- Stock Heatmap Schemas ---
class HeatmapStockItem(BaseModel):
    code: str
    name: str
    market: Optional[str] = None
    marcap: float  # 억원
    ret: Optional[float] = None  # 선택 기간 수익률 (%)
    rs: Optional[int] = None
    mmt: Optional[int] = None
    weight: float  # 트리맵 면적 가중치
    trade_value: Optional[float] = None  # 선택 기간 일평균 거래대금 (억원)
    trade_value_1d: Optional[float] = None  # 당일 거래대금 (억원)
    trade_value_5d: Optional[float] = None  # 5일 평균 거래대금 (억원)
    trade_value_20d: Optional[float] = None  # 20일 평균 거래대금 (억원)
    trade_value_growth: Optional[float] = None  # 직전 동기간 대비 거래대금 증가율 (%)


class HeatmapGroupItem(BaseModel):
    name: str
    stock_count: int
    avg_return: Optional[float] = None  # 구성종목 단순평균 수익률 (%)
    rs: Optional[int] = None  # 구성종목 RS 평균
    weight: float  # 구성종목 weight 합계
    total_trade_value: Optional[float] = None  # 구성종목 선택 기간 거래대금 합계 (억원)
    avg_trade_value_growth: Optional[float] = None  # 구성종목 거래대금 증가율 단순평균 (%)
    stocks: List[HeatmapStockItem]


class StockHeatmapResponse(BaseModel):
    as_of_date: Optional[str] = None
    as_of_time: Optional[str] = None
    grouping: str
    period: str
    size_by: str = "marcap"  # "marcap" | "trade_value"
    color_by: str = "return"  # "return" | "trade_value_growth" | "split"
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    effective_start_date: Optional[str] = None
    effective_end_date: Optional[str] = None
    marcap_min: Optional[float] = None
    marcap_max: Optional[float] = None
    trade_value_min: Optional[float] = None  # 최소 거래대금 (억원)
    min_trade_value_growth: Optional[float] = None  # 최소 거래대금 증가율 (%)
    min_ret: Optional[float] = None
    min_rs: Optional[int] = None
    mmt: Optional[Union[str, List[int], int]] = None
    limit: int = 0
    stock_count: int
    groups: List[HeatmapGroupItem]


# --- AVWAP Chart Schemas ---
class AvwapPoint(BaseModel):
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: float
    change_pct: Optional[float] = None
    
    # Dynamic MA overlays (e.g. EMA_10, SMA_50, etc.)
    ma: Dict[str, Optional[float]] = {}
    
    vol_ma: Optional[float] = None
    amount: Optional[float] = None          # 거래대금 (조원)
    amount_sma50: Optional[float] = None    # 거래대금 SMA (조원)
    bb_upper: Optional[float] = None
    vix_fix: Optional[float] = None
    rsi: Optional[float] = None
    mdd: Optional[float] = None
    h52_chg: Optional[float] = None
    dd_52w: Optional[float] = None
    dd_3y: Optional[float] = None
    
    vwap: Optional[float] = None
    hvwap: Optional[float] = None
    lvwap: Optional[float] = None

    # Distribution Day (DD) & Follow-Through Day (FTD)
    is_dd: Optional[bool] = None
    dd_count: Optional[int] = None
    dd_level: Optional[str] = None  # "normal" | "caution" | "danger"
    is_ftd: Optional[bool] = None
    ftd_status: Optional[str] = None  # "confirmed" | "failed"


class AvwapAnchorValue(BaseModel):
    date: str
    value: float


class AvwapAnchorSeries(BaseModel):
    id: str
    name: str
    anchor_date: str
    color: str
    values: List[AvwapAnchorValue]


class StockSearchResult(BaseModel):
    code: str
    name: str
    market: str


class AvwapChartResponse(BaseModel):
    market: str
    symbol: Optional[str] = None
    name: Optional[str] = None
    interval: str
    amount_unit: str = "조원"
    points: List[AvwapPoint]
    anchors: List[AvwapAnchorSeries]
    preset_dates: List[str]
    source: Optional[str] = None  # 국내 개별주 가격 DB (stock_price | marcap)


class CustomAnchorCreate(BaseModel):
    market_or_symbol: str
    anchor_date: str
    label: Optional[str] = None
    color: str = "#ec4899"
    interval_mask: str = "ALL"


class CustomAnchorUpdate(BaseModel):
    label: Optional[str] = None
    color: Optional[str] = None
    anchor_date: Optional[str] = None
    interval_mask: Optional[str] = None
    is_active: Optional[bool] = None


class CustomAnchorResponse(BaseModel):
    id: str
    market_or_symbol: str
    anchor_date: str
    label: Optional[str] = None
    color: str
    interval_mask: str = "ALL"
    is_active: bool = True
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


class ChartDrawingPoint(BaseModel):
    time: str
    price: float


class ChartDrawingCreate(BaseModel):
    market_or_symbol: str
    drawing_type: str  # "hline" | "trendline" | "fib" | "channel" | "note"
    points: List[ChartDrawingPoint]
    text: Optional[str] = None
    collapsed: bool = False
    color: str = "#38bdf8"
    line_width: int = 2
    extend_right: bool = False
    interval_mask: str = "ALL"


class ChartDrawingUpdate(BaseModel):
    points: Optional[List[ChartDrawingPoint]] = None
    text: Optional[str] = None
    collapsed: Optional[bool] = None
    color: Optional[str] = None
    line_width: Optional[int] = None
    extend_right: Optional[bool] = None
    interval_mask: Optional[str] = None


class ChartDrawingResponse(BaseModel):
    id: str
    market_or_symbol: str
    drawing_type: str
    points: List[ChartDrawingPoint]
    text: Optional[str] = None
    collapsed: bool = False
    color: str = "#38bdf8"
    line_width: int = 2
    extend_right: bool = False
    interval_mask: str = "ALL"
    created_at: Optional[str] = None
    updated_at: Optional[str] = None


# --- 시총 TOP 30 (Market Cap Ranking) ---
class Top30Stock(BaseModel):
    code: str
    name: str
    market: str
    marcap: Optional[float] = None  # 천억원 단위
    rank: int
    previous_rank: Optional[int] = None
    rank_delta: Optional[int] = None  # previous_rank - rank (양수 = 상승)
    new_entrant: bool = False
    series: List[Optional[int]] = []  # window 날짜별 TOP30 랭킹 (없으면 null)


class Top30Response(BaseModel):
    date: str
    market: str
    compare_days: int
    compare_date: Optional[str] = None
    compare_available: bool = True
    window_dates: List[str] = []
    stocks: List[Top30Stock]


class Top30DatesResponse(BaseModel):
    dates: List[str]


class Top30MatrixItem(BaseModel):
    code: str
    name: str
    market: str
    marcap: Optional[float] = None  # 천억원 단위
    rank: int
    previous_rank: Optional[int] = None
    rank_delta: Optional[int] = None  # previous_rank - rank (양수 = 상승)
    new_entrant: bool = False
    sector: Optional[str] = None


class Top30DateRankings(BaseModel):
    date: str
    rankings: List[Top30MatrixItem]


class Top30MatrixResponse(BaseModel):
    market: str
    timeframe: str = "daily"
    dates: List[Top30DateRankings]


# --- 종목/ETF 수익률 비교 (Return Comparison) ---
class ReturnComparisonItem(BaseModel):
    code: str
    name: Optional[str] = None
    market: Optional[str] = None  # KOSPI, KOSDAQ, ETF, US, US_ETF, etc.
    type: Optional[str] = None    # stock, etf, us_stock, us_etf


class ReturnComparisonRequest(BaseModel):
    items: List[ReturnComparisonItem]
    start_date: Optional[str] = None  # YYYY-MM-DD
    end_date: Optional[str] = None    # YYYY-MM-DD


class ReturnDataPoint(BaseModel):
    date: str
    close: float
    return_pct: float  # 누적 수익률 (%)


class ReturnSeries(BaseModel):
    code: str
    name: str
    market: str
    type: str
    currency: str  # KRW or USD
    color: Optional[str] = None
    data: List[ReturnDataPoint] = []


class ReturnStatistics(BaseModel):
    code: str
    name: str
    start_price: Optional[float] = None
    end_price: Optional[float] = None
    currency: str = "KRW"
    return_1w: Optional[float] = None
    return_1m: Optional[float] = None
    return_3m: Optional[float] = None
    return_6m: Optional[float] = None
    return_1y: Optional[float] = None
    return_ytd: Optional[float] = None
    period_return: Optional[float] = None
    max_return: Optional[float] = None
    min_return: Optional[float] = None
    mean_return: Optional[float] = None
    volatility: Optional[float] = None


class CorrelationMatrix(BaseModel):
    labels: List[str]
    matrix: List[List[Optional[float]]]


class RollingCorrelationPoint(BaseModel):
    date: str
    corr: float


class RollingCorrelationPair(BaseModel):
    pair: str
    data: List[RollingCorrelationPoint] = []


class ReturnComparisonResponse(BaseModel):
    start_date: str
    end_date: str
    series: List[ReturnSeries] = []
    statistics: List[ReturnStatistics] = []
    correlations: Dict[str, Optional[CorrelationMatrix]] = {}
    rolling_correlations: Dict[str, List[RollingCorrelationPair]] = {}


# --- KR 종목 수급 분석 (AVWAP 수급 탭) ---
class SupplyDemandSumPeriod(BaseModel):
    preset: str
    start: str
    end: str
    label: str


class SupplyDemandPoint(BaseModel):
    date: str
    close: float
    force_oscillator: Optional[float] = None
    accumulation_3ma: Dict[str, Optional[float]]
    dispersion_pct: Dict[str, Optional[float]]


class SupplyDemandTableRow(BaseModel):
    label: str
    종가: Optional[float] = None
    거래량: Optional[float] = None
    개인: Optional[float] = None
    세력: Optional[float] = None
    외국인: Optional[float] = None
    기관계: Optional[float] = None
    금융투자: Optional[float] = None
    보험: Optional[float] = None
    투신: Optional[float] = None
    기타금융: Optional[float] = None
    은행: Optional[float] = None
    연기금: Optional[float] = None
    사모: Optional[float] = None
    기타법인: Optional[float] = None
    기타외국인: Optional[float] = None


class DispersionTableRow(BaseModel):
    stat: Optional[str] = None
    date: Optional[str] = None
    개인: Optional[float] = None
    세력: Optional[float] = None
    외국인: Optional[float] = None
    기관계: Optional[float] = None
    금융투자: Optional[float] = None
    보험: Optional[float] = None
    투신: Optional[float] = None
    기타금융: Optional[float] = None
    은행: Optional[float] = None
    연기금: Optional[float] = None
    사모: Optional[float] = None
    기타법인: Optional[float] = None
    기타외국인: Optional[float] = None


class PeriodSumItem(BaseModel):
    investor: str
    value: float


class PeriodSumsPresetBundle(BaseModel):
    sum_period: SupplyDemandSumPeriod
    period_sums: List[PeriodSumItem]


class SupplyDemandPeriodSumsResponse(BaseModel):
    code: str
    name: str
    unit: str = "주"
    sum_period: SupplyDemandSumPeriod
    period_sums: List[PeriodSumItem]


class SupplyDemandResponse(BaseModel):
    code: str
    name: str
    unit: str = "주"
    data_first: str
    data_last: str
    sum_period: SupplyDemandSumPeriod
    series: List[SupplyDemandPoint]
    table_supply: List[SupplyDemandTableRow]
    table_lds: List[SupplyDemandTableRow]
    table_dispersion_stats: List[DispersionTableRow]
    table_dispersion_recent: List[DispersionTableRow]
    table_dispersion_peak: List[DispersionTableRow]
    period_sums: List[PeriodSumItem]
    period_sums_by_preset: Dict[str, PeriodSumsPresetBundle]
    columns: List[str]


class SupplyDemandPriceProfileBin(BaseModel):
    bin_index: int
    price_low: float
    price_high: float
    price_label: str
    days: int
    개인: float = 0.0
    외국인: float = 0.0
    금융투자: float = 0.0
    연기금: float = 0.0
    기관계: float = 0.0
    보험: float = 0.0
    투신: float = 0.0
    기타금융: float = 0.0
    은행: float = 0.0
    사모: float = 0.0
    기타법인: float = 0.0
    기타외국인: float = 0.0
    세력: float = 0.0
    거래량: float = 0.0


class PriceProfilePoint(BaseModel):
    date: str
    close: float
    open: Optional[float] = None
    high: Optional[float] = None
    low: Optional[float] = None
    volume: Optional[float] = None
    change_pct: Optional[float] = None


class SupplyDemandPriceProfileResponse(BaseModel):
    code: str
    name: str
    market: str
    unit: str = "주"
    data_first: str
    data_last: str
    start: str
    end: str
    label: str
    preset: str
    min_price: float
    max_price: float
    step_size: float
    bins: List[SupplyDemandPriceProfileBin]
    price_series: List[PriceProfilePoint] = []
    investors: List[str]
    total_period_sums: Dict[str, float]




# --- Trend-up Breadth Schemas ---
class HistogramBin(BaseModel):
    x_start: float
    x_end: float
    x_label: str
    count: int
    is_latest_bin: bool = False


class DistributionStats(BaseModel):
    latest: Optional[float] = None
    percentile: Optional[float] = None
    median: Optional[float] = None
    mean: Optional[float] = None
    min: Optional[float] = None
    max: Optional[float] = None
    total_days: int = 0
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    bins: List[HistogramBin] = []

class TrendUpBreadthPoint(BaseModel):
    time: str
    trend_up_ratio: Optional[float] = None
    trend_up_ratio_5ma: Optional[float] = None
    trend_up_stocks: Optional[int] = None
    total_stocks: Optional[int] = None


class TrendUpBreadthResponse(BaseModel):
    universe: str
    universe_name: str
    index_data: List[ChartDataPoint]
    breadth_data: List[TrendUpBreadthPoint]
    distribution_daily: DistributionStats
    distribution_5ma: DistributionStats


# --- Streamlit Watchlist (Daily Focus) ---
class DailyFocusAddRequest(BaseModel):
    code: str
    name: str
    entry_price: Optional[float] = None
    atr14: Optional[float] = None


class DailyFocusAddResponse(BaseModel):
    added: bool
    already_exists: bool
    group_name: str = "Daily Focus"
    code: str
    name: str


class DailyFocusStatusResponse(BaseModel):
    code: str
    in_daily_focus: bool
    entry_price: Optional[float] = None
    stop_price: Optional[float] = None
    sell_price: Optional[float] = None
    atr14: Optional[float] = None


class AvwapWatchItem(BaseModel):
    code: str
    name: str
    country: str = "kr"
    asset_type: str = "stock"
    supported: bool = True


class AvwapWatchGroup(BaseModel):
    id: int
    name: str
    items: List[AvwapWatchItem]


# --- Weekly Stock Return Top 20 ---
class WeeklyTop20WeeksResponse(BaseModel):
    weeks: List[str]


class WeeklyTop20Item(BaseModel):
    rank: int
    code: str
    name: str
    market: str
    weekly_return: float
    close: int
    prev_close: int
    trading_value: float
    top20_count: int


class WeeklyTop20WeekRankings(BaseModel):
    year_week: str
    week_start_date: str
    week_end_date: str
    rankings: List[WeeklyTop20Item]


class WeeklyTop20Response(BaseModel):
    market: str
    start_week: str
    end_week: str
    limit: int
    index_only: bool = True
    weeks: List[WeeklyTop20WeekRankings]





import gzip
import os
import sqlite3
from datetime import date as date_cls, timedelta
from typing import Optional, List
from fastapi import APIRouter, HTTPException, Query, Request, Response
from app.schemas import (
    ChartDataResponse,
    MacroDataResponse,
    MacroDataPoint,
    ValuationBandsResponse,
    ValuationBandPoint,
    StockbeeMmResponse,
    StockbeeMmRow,
    WicsMonthResponse,
    WicsWeekResponse,
    WicsRankingsResponse,
    WicsMonthRankings,
    WicsRankingItem,
    WicsIndexResponse,
    WicsIndexPoint,
    WicsIndexAllResponse,
    WicsIndexSectorSeries,
    WicsIndexOhlcPoint,
    WicsIndexMetaResponse,
    StockReturnsMetaResponse,
    StockReturnsTopResponse,
    MarketFlowResponse,
    MarketFlowPoint,
    ForeignFlowResponse,
    ForeignFlowPoint,
    AvwapChartResponse,
    StockSearchResult,
    CustomAnchorCreate,
    CustomAnchorUpdate,
    CustomAnchorResponse,
    ChartDrawingCreate,
    ChartDrawingUpdate,
    ChartDrawingResponse,
    ReturnComparisonRequest,
    ReturnComparisonResponse,
    SupplyDemandResponse,
    SupplyDemandPeriodSumsResponse,
    SupplyDemandPriceProfileResponse,
    TrendUpBreadthResponse,
    WeeklyTop20WeeksResponse,
    WeeklyTop20Response,
)
from app.utils.returns_utils import compute_return_comparison
from app.utils.weekly_top20_utils import (
    get_available_weekly_top20_weeks,
    compute_weekly_top20,
    get_index_pdf_paths,
)
from app.utils.mtime_utils import file_mtime, newest_mtime
from app.utils.cache_utils import cached_by_mtime
from app.utils.wics_index_utils import (
    aggregate_closes_to_ohlc,
    default_lookback_start,
    load_market_benchmark_series,
)
from app.utils.theme_index_utils import load_theme_index_all, load_theme_index_meta
from app.utils.stock_return_index_utils import get_stock_returns_meta, load_stock_returns_top
from app.utils.stock_heatmap_utils import (
    PriceDbLockedError,
    get_stock_price_db_path,
    get_theme_db_path,
    stock_heatmap_sources,
)
from app.utils.chart_utils import load_chart_data, load_chart_bytes
from app.utils.above_ma_utils import load_above_ma_data, get_above_ma_db_path
from app.utils.foreign_flow_utils import load_foreign_flow_data, foreign_flow_sources
from app.utils.trend_up_breadth_utils import load_trend_up_breadth_data
from app.utils.stockbee_mm_utils import load_stockbee_mm, get_stockbee_mm_db_path
from app.utils.avwap_utils import load_avwap_chart_data, load_avwap_chart_bytes, search_stocks_db
from app.utils.sugeub_utils import (
    DEFAULT_SUM_PERIOD,
    load_supply_demand_analysis,
    load_supply_demand_period_sums,
    load_supply_demand_price_profile,
)
from app.utils.custom_anchor_utils import (
    get_custom_anchors,
    create_custom_anchor,
    update_custom_anchor,
    delete_custom_anchor,
    suppress_system_anchor,
    reset_all_anchors,
)
from app.utils.drawing_utils import (
    VALID_DRAWING_TYPES,
    get_drawings,
    create_drawing,
    update_drawing,
    delete_drawing,
    reset_drawings,
)
from app.utils.valuation_band_utils import (
    ALLOWED_INDEXES,
    compute_band_levels,
    parse_multiples,
)

router = APIRouter(prefix="/charts", tags=["charts"])

# Investing ISM 발표일 → 참조월 룩백 (seed·구간 경계용)
_ISM_RELEASE_LOOKBACK_DAYS = 90


def _ism_release_to_ref_month(d: date_cls) -> date_cls:
    """Investing 발표일 → 참조월 1일.

    DB는 발표일 원본을 유지하고, 차트 조회 시에만 정규화한다.
    day <= 15 이면 전월(통상 월초 발표), 아니면 당월 1일.
    """
    if d.day <= 15:
        if d.month == 1:
            return date_cls(d.year - 1, 12, 1)
        return date_cls(d.year, d.month - 1, 1)
    return date_cls(d.year, d.month, 1)


def _normalize_ism_observations(
    raw_rows: list[tuple],
) -> list[tuple[str, float]]:
    """(발표일, value) → (참조월1일, value). 동일 참조월은 최신 발표 우선."""
    by_ref: dict[str, tuple[str, float]] = {}
    for release_s, value in raw_rows:
        if value is None:
            continue
        try:
            release_d = date_cls.fromisoformat(release_s)
        except ValueError:
            continue
        ref_s = _ism_release_to_ref_month(release_d).isoformat()
        prev = by_ref.get(ref_s)
        # 같은 참조월에 여러 발표점이 있으면 더 늦은 발표일 유지
        if prev is None or release_s >= prev[0]:
            by_ref[ref_s] = (release_s, float(value))
    return [(ref, val) for ref, (_rel, val) in sorted(by_ref.items())]


# ---------------------------------------------------------------------------
# mtime 기반 인메모리 응답 캐시 (공용)
# ---------------------------------------------------------------------------
# 데이터는 장 마감 후 1회 갱신되므로 원본 파일의 mtime 을 무효화 키로 쓰면 충분하다
# (_CHART_CACHE / _AVWAP_CACHE / _MACRO_CACHE 와 동일한 프로젝트 표준 패턴).
# 캐시별 상한을 두어 무한 증가를 막는다.
# `file_mtime`/`newest_mtime` 은 stocks.py 와, `cached_by_mtime` 은 etf/top30 라우터와
# 공유하므로 utils 로 분리했다.


@router.get("/data", response_model=ChartDataResponse)
def get_chart_data(
    request: Request,
    symbol: str = Query("kodex_leverage", description="차트 종목명 (kodex_leverage, kosdaq_leverage 등)"),
    start_date: Optional[str] = None,
    end_date: Optional[str] = None
):
    """
    KODEX/KOSDAQ 레버리지 실제 시장 데이터를 반환합니다.
    사전 압축(pre-compressed gzip) 캐시를 적용하여 응답 지연을 최소화합니다.
    """
    wants_gzip = "gzip" in request.headers.get("accept-encoding", "")
    raw_bytes, gz_bytes = load_chart_bytes(
        symbol=symbol, start_date=start_date, end_date=end_date, need_raw=not wants_gzip
    )
    if gz_bytes is not None:
        if wants_gzip:
            return Response(
                content=gz_bytes,
                media_type="application/json",
                headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
            )
        return Response(
            content=raw_bytes,
            media_type="application/json",
        )

    # 데이터 로드 실패 시 빈 데이터 반환 (에러 방지)
    return ChartDataResponse(symbol=symbol.upper(), data=[])

_ABOVE_MA_CACHE: dict[tuple, tuple[float, ChartDataResponse]] = {}
_ABOVE_MA_CACHE_MAX = 8


@router.get("/above-ma", response_model=ChartDataResponse)
def get_above_ma_chart_data(
    market: str = Query("KOSPI", description="시장 구분 (KOSPI, KOSPI200, KOSDAQ, KOSDAQ150)"),
    start_date: Optional[str] = None,
    end_date: Optional[str] = None
):
    """
    Above MA 실시간 지표 데이터를 반환합니다 (정전 시 누락 데이터 보간 포함).
    """
    def _compute() -> ChartDataResponse:
        data = load_above_ma_data(market, start_date, end_date)
        if data:
            return data
        return ChartDataResponse(symbol=market.upper(), data=[])

    db_path = get_above_ma_db_path()
    return cached_by_mtime(
        _ABOVE_MA_CACHE,
        _ABOVE_MA_CACHE_MAX,
        (market.upper(), start_date, end_date),
        file_mtime(db_path),
        _compute,
    )


# /stockbee-mm 응답 캐시 (mtime 기준 무효화)
_STOCKBEE_MM_CACHE: dict[tuple, tuple[float, bytes, bytes]] = {}
_STOCKBEE_MM_CACHE_MAX = 8


@router.get("/stockbee-mm", response_model=StockbeeMmResponse)
def get_stockbee_mm_data(
    request: Request,
    market: str = Query(
        "all", pattern="^(all|kospi|kosdaq|us)$", description="시장 구분 (all, kospi, kosdaq, us)"
    ),
    year: Optional[int] = Query(
        None, ge=1990, le=2100, description="연도(YYYY). 미지정 시 DB 최신일 기준 최근 1년"
    ),
    limit: Optional[int] = Query(
        None, ge=1, le=10000, description="선택적 행 상한(테스트용)"
    ),
    all: bool = Query(
        False, description="true면 1년 필터 없이 전체 기간 반환"
    ),
):
    """
    ~/.cache/db/stockbee_mm.db 의 한국 Stockbee Market Monitor 일별 지표를 반환합니다.
    기본: 최근 1년 (all: 전체, kospi: 코스피, kosdaq: 코스닥). year 지정 시 해당 연도 전체.
    """
    db_path = get_stockbee_mm_db_path(market)
    current_mtime = file_mtime(db_path)
    cache_key = (str(db_path), market.lower(), year, limit, all)
    cached = _STOCKBEE_MM_CACHE.get(cache_key)
    if cached is not None and cached[0] == current_mtime:
        raw_bytes, gz_bytes = cached[1], cached[2]
        accept_encoding = request.headers.get("accept-encoding", "")
        if "gzip" in accept_encoding:
            return Response(
                content=gz_bytes,
                media_type="application/json",
                headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
            )
        return Response(
            content=raw_bytes,
            media_type="application/json",
        )

    result = load_stockbee_mm(market=market, year=year, limit=limit, all_history=all)
    if result is None:
        resp_model = StockbeeMmResponse(data=[], years=[])
    else:
        rows, years = result
        resp_model = StockbeeMmResponse(data=[StockbeeMmRow(**r) for r in rows], years=years)

    raw_bytes = resp_model.model_dump_json().encode("utf-8")
    gz_bytes = gzip.compress(raw_bytes, compresslevel=6)

    if len(_STOCKBEE_MM_CACHE) >= _STOCKBEE_MM_CACHE_MAX:
        _STOCKBEE_MM_CACHE.clear()
    _STOCKBEE_MM_CACHE[cache_key] = (current_mtime, raw_bytes, gz_bytes)

    accept_encoding = request.headers.get("accept-encoding", "")
    if "gzip" in accept_encoding:
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )

@router.get("/trend-up-breadth", response_model=TrendUpBreadthResponse)
def get_trend_up_breadth_endpoint(
    universe: str = Query("krx300", description="유니버스 구분 (krx300, kospi, kosdaq, all)"),
    start_date: Optional[str] = Query(None, description="시작일 (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="종료일 (YYYY-MM-DD)"),
):
    """
    Market Breadth - Trend-up Breadth (추세 상승 종목 비율 및 확산도) 및 기술통계/분포 히스토그램을 반환합니다.
    """
    return load_trend_up_breadth_data(universe=universe, start_date=start_date, end_date=end_date)


# /macro 응답 캐시.
# macro.db 는 평일 18:27 KST 수집 후 1회 갱신되므로 mtime 무효화로 충분하다
# (_CHART_CACHE / _AVWAP_CACHE 와 동일한 프로젝트 표준 패턴).
# 대용량 응답(~13MB)이므로 raw JSON 및 pre-compressed gzip 바이트를 캐시하여
# FastAPI 직렬화(500ms+)와 GZipMiddleware 압축(300ms+)을 모두 우회한다.
_MACRO_CACHE: dict[tuple, tuple[float, bytes, bytes]] = {}
_MACRO_CACHE_MAX = 4


@router.get("/macro", response_model=MacroDataResponse)
def get_macro_chart_data(
    request: Request,
    start_date: Optional[str] = Query(None, description="시작일 (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="종료일 (YYYY-MM-DD)")
):
    """
    ~/.cache/db/macro.db에서 주요 매크로 지표 시계열을 날짜 기준으로 병합해 반환합니다.

    [데이터 수집 경로 — 값이 이상하면 여기부터 추적]
      - 이 API는 DB를 읽기만 함. 수집(쓰기)은 screener 저장소가 담당:
        수집기: ~/workspace/git/screener/mmt/macro_collector/ (oil.py, fx.py 등)
        스케줄: crontab 평일 18:27 KST — screener/script/run_macro_refresh.sh 가
                `python -m mmt.macro_collector refresh --days 10` 실행 (최근 10일 덮어씀)
      - 미국 장 데이터(wti/brent/sp500 등)는 18:27 KST 수집 시점에 당일(미국) 장이
        끝나기 전이므로 마지막 행이 1영업일 전(미국 기준)인 것이 정상.
      - 2026-08 사고: Investing 심볼 검색이 "CL"을 Colgate-Palmolive 주식으로
        오해석해 wti 전 구간 오염 → 소스를 Yahoo(CL=F/BZ=F)로 전환하고 재백필.
        상세: screener/mmt/macro_collector/oil.py docstring.

    지표별 소스:
      sp500      index_ohlcv(index_name='sp500')
      nasdaq100  index_ohlcv(index_name='nasdaq100')
      dow30      index_ohlcv(index_name='dow30')
      kospi      index_ohlcv(index_name='kospi')
      sox        index_ohlcv(index_name='sox')
      high_yield fred_macro(BAMLH0A0HYM2)
      vix        fred_macro(VIX)
      cnn_fgi    cnn_fear_greed
      kr_fgi     kr_fear_greed(market='KOSPI')
      vkospi     krx_vkospi
      pcr        krx_pcr
      move       index_ohlcv(index_name='move')
      vxsmh      index_ohlcv(index_name='vxsmh')
      vxn        index_ohlcv(index_name='vxn') — Cboe Nasdaq 100 Volatility Index (2001~)
      us_2y      us_treasury_yield(y2)
      us_10y     us_treasury_yield(y10)
      us_30y     us_treasury_yield(y30)
      us_spread  us_treasury_yield(y2y10_spread)
      kr_10y     us_treasury_yield(kr10)
      usdkrw     fx_rate(usdkrw)
      usdjpy     fx_rate(usdjpy)
      usdcny     fx_rate(usdcny)
      eurusd     fx_rate(eurusd)
      dxy        fx_rate(dxy)
      fed_funds  fred_macro(DFF) — 조회 시 ffill
      bok_base   fred_macro(BOK_BASE) — 조회 시 ffill
      wti        index_ohlcv(index_name='wti') — Yahoo CL=F 선물 (2000-08~)
      brent      index_ohlcv(index_name='brent') — Yahoo BZ=F 선물 (2007-07~; 이전 구간은 구 Investing LCO)
      wti_fred   fred_macro(DCOILWTICO) — FRED spot
      brent_fred fred_macro(DCOILBRENTEU) — FRED spot
      copper     index_ohlcv(index_name='copper')
      gold       index_ohlcv(index_name='gold')
      silver     index_ohlcv(index_name='silver')
      export_avg kr_export_avg — FinJump 주간 일평균수출, 조회 시 ffill
      ism_pmi    fred_macro(ISM_PMI) — Investing 발표일 원본; 조회 시 참조월 정규화 후 ffill
      inv_gdp    fred_macro(A006RE1Q156NBEA) — GDP 대비 민간투자 비율 (%), 분기 발표, 조회 시 ffill
      unrate     fred_macro(UNRATE) — 미국 실업률 (%), 월간 발표, 조회 시 ffill
      cpi        fred_macro(CPIAUCSL) — 미국 CPI YoY (%), 월간 발표, 조회 시 ffill
      core_cpi   fred_macro(CPILFESL) — 미국 Core CPI YoY (%), 월간 발표, 조회 시 ffill
      sticky_cpi fred_macro(CRESTKCPIXSLTRM159SFRBATL) — 미국 Core Sticky CPI less Shelter YoY (%), 월간 발표, 조회 시 ffill
      ppi        fred_macro(PPIFIS) — 미국 PPI Final Demand YoY (%), 월간 발표, 조회 시 ffill
      core_ppi   fred_macro(PPIFES) — 미국 Core PPI Final Demand Less Foods and Energy YoY (%), 월간 발표, 조회 시 ffill
      ppi_all    fred_macro(PPIACO) — 미국 PPI All Commodities YoY (장기 시계열, %), 월간 발표, 조회 시 ffill
      pce        fred_macro(PCEPI) — 미국 PCE 물가지수 YoY (%), 월간 발표, 조회 시 ffill
      core_pce   fred_macro(PCEPILFE) — 미국 Core PCE 물가지수 YoY (Fed 선호 지표, %), 월간 발표, 조회 시 ffill
      wage_growth fred_macro(CES0500000003) — 미국 시간당 평균임금 YoY (%), 월간 발표, 조회 시 ffill
      eci        fred_macro(ECIALLCIV) — 미국 고용비용지수 ECI YoY (%), 분기 발표, 조회 시 ffill
      us_10y_breakeven fred_macro(T10YIE) — 10년물 인플레이션 기대치 (%), 조회 시 ffill
      credit_total / credit_kospi / credit_kosdaq   kofia_credit_loan — 신용잔고 (조원)
      credit_total_pct / credit_kospi_pct / credit_kosdaq_pct  신용잔고 ÷ index_ohlcv.marcap (%)
      forced_sell / forced_sell_ratio       kofia_stock_money — 미수금 반대매매 (억원, %)
      sp500_ey / sp500_forward_pe / sp500_forward_eps / ndx_ey / ndx_forward_pe / fwd_dgs10 / risk_premium_pp
                                            us_forward_ep — 미국 선행 이익수익률 & 밸류에이션 (주간, 조회 시 ffill)
    """
    db_path = os.path.expanduser("~/.cache/db/macro.db")
    if not os.path.exists(db_path):
        return Response(content=b'{"data":[]}', media_type="application/json")

    try:
        db_mtime = os.path.getmtime(db_path)
    except OSError:
        db_mtime = 0.0
    cache_key = (db_path, start_date, end_date)
    cached = _MACRO_CACHE.get(cache_key)
    if cached is not None and cached[0] == db_mtime:
        raw_bytes, gz_bytes = cached[1], cached[2]
        accept_encoding = request.headers.get("accept-encoding", "")
        if "gzip" in accept_encoding:
            return Response(
                content=gz_bytes,
                media_type="application/json",
                headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
            )
        return Response(
            content=raw_bytes,
            media_type="application/json",
        )

    effective_start_date = start_date if start_date is not None else "1980-01-01"

    # (테이블, 컬럼, 조건절) — 조건절은 시리즈 행을 좁히는 SQL, None이면 전체.
    # 원유: Yahoo 선물(wti/brent)과 FRED 스팟(wti_fred/brent_fred)은 혼용하지 않음.
    series_defs = {
        "sp500":     ("index_ohlcv",        "close",       "index_name = 'sp500'"),
        "nasdaq100": ("index_ohlcv",        "close",       "index_name = 'nasdaq100'"),
        "dow30":     ("index_ohlcv",        "close",       "index_name = 'dow30'"),
        "kospi":     ("index_ohlcv",        "close",       "index_name = 'kospi'"),
        "sox":       ("index_ohlcv",        "close",       "index_name = 'sox'"),
        "high_yield": ("fred_macro",        "value",       "series_id = 'BAMLH0A0HYM2'"),
        "vix":       ("fred_macro",         "value",       "series_id = 'VIX'"),
        "cnn_fgi":   ("cnn_fear_greed",     "value",       None),
        "kr_fgi":    ("kr_fear_greed",      "value",       "market = 'KOSPI'"),
        "vkospi":    ("krx_vkospi",         "close",       None),
        "pcr":       ("krx_pcr",            "pcratio",     None),
        "move":      ("index_ohlcv",        "close",       "index_name = 'move'"),
        "vxsmh":     ("index_ohlcv",        "close",       "index_name = 'vxsmh'"),
        "vxn":       ("index_ohlcv",        "close",       "index_name = 'vxn'"),
        "us_2y":     ("us_treasury_yield",  "y2",          None),
        "us_10y":    ("us_treasury_yield",  "y10",         None),
        "us_30y":    ("us_treasury_yield",  "y30",         None),
        "us_spread": ("us_treasury_yield",  "y2y10_spread", None),
        "kr_10y":    ("us_treasury_yield",  "kr10",        None),
        "usdkrw":    ("fx_rate",            "usdkrw",      None),
        "usdjpy":    ("fx_rate",            "usdjpy",      None),
        "usdcny":    ("fx_rate",            "usdcny",      None),
        "eurusd":    ("fx_rate",            "eurusd",      None),
        "dxy":       ("fx_rate",            "dxy",         None),
        "wti":       ("index_ohlcv",        "close",       "index_name = 'wti'"),
        "brent":     ("index_ohlcv",        "close",       "index_name = 'brent'"),
        "wti_fred":  ("fred_macro",         "value",       "series_id = 'DCOILWTICO'"),
        "brent_fred": ("fred_macro",        "value",       "series_id = 'DCOILBRENTEU'"),
        "copper":    ("index_ohlcv",        "close",       "index_name = 'copper'"),
        "gold":      ("index_ohlcv",        "close",       "index_name = 'gold'"),
        "silver":    ("index_ohlcv",        "close",       "index_name = 'silver'"),
        # KOFIA 신용잔고(백만원 원본) + 미수금 반대매매. '_' 접두 키는 파생 계산용 내부 시리즈.
        "credit_total":  ("kofia_credit_loan",  "total",             None),
        "credit_kospi":  ("kofia_credit_loan",  "kospi",             None),
        "credit_kosdaq": ("kofia_credit_loan",  "kosdaq",            None),
        "forced_sell":   ("kofia_stock_money",  "forced_sell",       None),
        "forced_sell_ratio": ("kofia_stock_money", "forced_sell_ratio", None),
        "_kospi_marcap":  ("index_ohlcv",       "marcap",            "index_name = 'kospi'"),
        "_kosdaq_marcap": ("index_ohlcv",       "marcap",            "index_name = 'kosdaq'"),
    }
    # 정책금리 등은 관측일이 희소해 조회 시 기존 날짜축에 ffill
    ffill_series = {
        "fed_funds": "DFF",
        "bok_base": "BOK_BASE",
        "m2": "M2SL",
        "gdp": "GDP",
        "gdp_real": "GDPC1",
        "inv_gdp": "A006RE1Q156NBEA",
        "unrate": "UNRATE",
        "cpi": "CPIAUCSL",
        "core_cpi": "CPILFESL",
        "sticky_cpi": "CRESTKCPIXSLTRM159SFRBATL",
        "ppi": "PPIFIS",
        "core_ppi": "PPIFES",
        "ppi_all": "PPIACO",
        "pce": "PCEPI",
        "core_pce": "PCEPILFE",
        "wage_growth": "CES0500000003",
        "eci": "ECIALLCIV",
        "us_10y_breakeven": "T10YIE",
    }
    # ISM: DB는 발표일 원본, 차트만 참조월 정규화 후 ffill
    ism_ffill_series_id = "ISM_PMI"
    # 테이블 기반 희소 시계열 ffill (table, column)
    ffill_tables = {
        "export_avg": ("kr_export_avg", "export_avg"),
        "sp500_ey": ("us_forward_ep", "sp500_ey"),
        "sp500_forward_pe": ("us_forward_ep", "sp500_forward_pe"),
        "sp500_forward_eps": ("us_forward_ep", "sp500_forward_eps"),
        "ndx_ey": ("us_forward_ep", "ndx_ey"),
        "ndx_forward_pe": ("us_forward_ep", "ndx_forward_pe"),
        "fwd_dgs10": ("us_forward_ep", "dgs10"),
        "risk_premium_pp": ("us_forward_ep", "risk_premium_pp"),
    }

    merged: dict = {}

    def load_series(key: str, table: str, col: str, cond: Optional[str]) -> None:
        where = []
        params: list = []
        if cond:
            where.append(cond)
        if effective_start_date:
            where.append("date >= ?")
            params.append(effective_start_date)
        if end_date:
            where.append("date <= ?")
            params.append(end_date)
        w = (" WHERE " + " AND ".join(where)) if where else ""
        query = f"SELECT date, {col} FROM {table}{w}"
        try:
            for date, value in conn.execute(query, params):
                merged.setdefault(date, {})[key] = value
        except Exception as e:
            print(f"Warning: macro source '{key}' ({table}) failed: {e}")

    def apply_ffill(key: str, series_id: str) -> None:
        """구간 시작 직전 값으로 seed 후, merged 날짜축에 forward-fill."""
        try:
            seed_row = conn.execute(
                "SELECT value FROM fred_macro "
                "WHERE series_id = ? AND date < ? AND value IS NOT NULL "
                "ORDER BY date DESC LIMIT 1",
                (series_id, effective_start_date),
            ).fetchone()
            seed = seed_row[0] if seed_row else None

            where = ["series_id = ?", "date >= ?", "value IS NOT NULL"]
            params: list = [series_id, effective_start_date]
            if end_date:
                where.append("date <= ?")
                params.append(end_date)
            obs = list(
                conn.execute(
                    f"SELECT date, value FROM fred_macro WHERE {' AND '.join(where)} ORDER BY date",
                    params,
                )
            )
        except Exception as e:
            print(f"Warning: macro ffill source '{key}' failed: {e}")
            return

        _ffill_onto_merged(key, seed, obs)

    def apply_ism_ffill(key: str, series_id: str) -> None:
        """Investing 발표일 → 참조월 정규화 후 merged 축에 ffill.

        DB 원본 날짜는 바꾸지 않는다. 발표일이 구간 시작 직후여도
        참조월이 구간 안/전이면 반영되도록 lookback을 둔다.
        """
        try:
            start_d = date_cls.fromisoformat(effective_start_date)
            load_from = (start_d - timedelta(days=_ISM_RELEASE_LOOKBACK_DAYS)).isoformat()
            where = ["series_id = ?", "date >= ?", "value IS NOT NULL"]
            params: list = [series_id, load_from]
            if end_date:
                where.append("date <= ?")
                params.append(end_date)
            raw = list(
                conn.execute(
                    f"SELECT date, value FROM fred_macro WHERE {' AND '.join(where)} ORDER BY date",
                    params,
                )
            )
            # lookback 이전 마지막 발표도 seed용으로 1건
            pre = conn.execute(
                "SELECT date, value FROM fred_macro "
                "WHERE series_id = ? AND date < ? AND value IS NOT NULL "
                "ORDER BY date DESC LIMIT 1",
                (series_id, load_from),
            ).fetchone()
            if pre:
                raw = [pre, *raw]
        except Exception as e:
            print(f"Warning: macro ism ffill source '{key}' failed: {e}")
            return

        normalized = _normalize_ism_observations(raw)
        seed = None
        obs: list[tuple[str, float]] = []
        for ref_s, val in normalized:
            if ref_s < effective_start_date:
                seed = val
            else:
                if end_date and ref_s > end_date:
                    continue
                obs.append((ref_s, val))
        _ffill_onto_merged(key, seed, obs)

    def apply_table_ffill(key: str, table: str, col: str) -> None:
        """희소 테이블 시계열을 merged 날짜축에 forward-fill."""
        try:
            seed_row = conn.execute(
                f'SELECT "{col}" FROM "{table}" '
                f'WHERE date < ? AND "{col}" IS NOT NULL '
                "ORDER BY date DESC LIMIT 1",
                (effective_start_date,),
            ).fetchone()
            seed = seed_row[0] if seed_row else None

            where = [f'"{col}" IS NOT NULL', "date >= ?"]
            params: list = [effective_start_date]
            if end_date:
                where.append("date <= ?")
                params.append(end_date)
            obs = list(
                conn.execute(
                    f'SELECT date, "{col}" FROM "{table}" '
                    f"WHERE {' AND '.join(where)} ORDER BY date",
                    params,
                )
            )
        except Exception as e:
            print(f"Warning: macro table ffill '{key}' ({table}) failed: {e}")
            return

        _ffill_onto_merged(key, seed, obs)

    def _ffill_onto_merged(key: str, seed, obs: list) -> None:
        if not merged and not obs:
            return

        if not merged and obs:
            start_d = date_cls.fromisoformat(effective_start_date)
            last_d = date_cls.fromisoformat(obs[-1][0])
            if end_date:
                last_d = min(last_d, date_cls.fromisoformat(end_date))
            d = start_d
            while d <= last_d:
                merged.setdefault(d.isoformat(), {})
                d += timedelta(days=1)

        idx = 0
        cur = seed
        for d in sorted(merged.keys()):
            while idx < len(obs) and obs[idx][0] <= d:
                cur = obs[idx][1]
                idx += 1
            if cur is not None:
                merged[d][key] = cur

    conn = sqlite3.connect(db_path)
    try:
        for key, (table, col, cond) in series_defs.items():
            load_series(key, table, col, cond)
        for key, series_id in ffill_series.items():
            apply_ffill(key, series_id)
        apply_ism_ffill("ism_pmi", ism_ffill_series_id)
        for key, (table, col) in ffill_tables.items():
            apply_table_ffill(key, table, col)
    except Exception as e:
        logger.error(f"Error loading macro data: {e}")
        return Response(content=b'{"data":[]}', media_type="application/json")
    finally:
        conn.close()

    # 신용잔고 파생 계산: 시총 대비 %(marcap은 원 단위, 신용잔고는 백만원 단위) 후
    # 표시 단위 변환 (신용잔고 백만원→조원, 반대매매 백만원→억원)
    _MILLION_KRW = 1_000_000
    for p in merged.values():
        c_tot = p.get("credit_total")
        if c_tot is None:
            c_kp = p.get("credit_kospi")
            c_kd = p.get("credit_kosdaq")
            if c_kp is not None or c_kd is not None:
                c_tot = (c_kp or 0) + (c_kd or 0)
                p["credit_total"] = c_tot

        kospi_m = p.get("_kospi_marcap")
        kosdaq_m = p.get("_kosdaq_marcap")
        if c_tot is not None and kospi_m and kosdaq_m:
            p["credit_total_pct"] = 100.0 * c_tot * _MILLION_KRW / (kospi_m + kosdaq_m)

        for credit_key, marcap_key, pct_key in (
            ("credit_kospi", "_kospi_marcap", "credit_kospi_pct"),
            ("credit_kosdaq", "_kosdaq_marcap", "credit_kosdaq_pct"),
        ):
            credit = p.get(credit_key)
            marcap = p.get(marcap_key)
            if credit is not None and marcap:
                p[pct_key] = 100.0 * credit * _MILLION_KRW / marcap
            if credit is not None:
                p[credit_key] = credit / 1_000_000  # 백만원 → 조원

        if p.get("credit_total") is not None:
            p["credit_total"] = p["credit_total"] / 1_000_000  # 백만원 → 조원

        if p.get("forced_sell") is not None:
            p["forced_sell"] = p["forced_sell"] / 100.0  # 백만원 → 억원

    result = [
        MacroDataPoint(
            date=d,
            sp500=p.get("sp500"),
            nasdaq100=p.get("nasdaq100"),
            dow30=p.get("dow30"),
            kospi=p.get("kospi"),
            sox=p.get("sox"),
            high_yield=p.get("high_yield"),
            cnn_fgi=p.get("cnn_fgi"),
            kr_fgi=p.get("kr_fgi"),
            vix=p.get("vix"),
            vkospi=p.get("vkospi"),
            pcr=p.get("pcr"),
            move=p.get("move"),
            vxsmh=p.get("vxsmh"),
            vxn=p.get("vxn"),
            us_2y=p.get("us_2y"),
            us_10y=p.get("us_10y"),
            us_10y_breakeven=p.get("us_10y_breakeven"),
            us_30y=p.get("us_30y"),
            us_spread=p.get("us_spread"),
            kr_10y=p.get("kr_10y"),
            usdkrw=p.get("usdkrw"),
            usdjpy=p.get("usdjpy"),
            usdcny=p.get("usdcny"),
            eurusd=p.get("eurusd"),
            dxy=p.get("dxy"),
            fed_funds=p.get("fed_funds"),
            bok_base=p.get("bok_base"),
            wti=p.get("wti"),
            brent=p.get("brent"),
            wti_fred=p.get("wti_fred"),
            brent_fred=p.get("brent_fred"),
            copper=p.get("copper"),
            gold=p.get("gold"),
            silver=p.get("silver"),
            m2=p.get("m2"),
            gdp=p.get("gdp"),
            gdp_real=p.get("gdp_real"),
            inv_gdp=p.get("inv_gdp"),
            unrate=p.get("unrate"),
            cpi=p.get("cpi"),
            core_cpi=p.get("core_cpi"),
            sticky_cpi=p.get("sticky_cpi"),
            ppi=p.get("ppi"),
            core_ppi=p.get("core_ppi"),
            ppi_all=p.get("ppi_all"),
            pce=p.get("pce"),
            core_pce=p.get("core_pce"),
            wage_growth=p.get("wage_growth"),
            eci=p.get("eci"),
            export_avg=p.get("export_avg"),
            ism_pmi=p.get("ism_pmi"),
            credit_total=p.get("credit_total"),
            credit_kospi=p.get("credit_kospi"),
            credit_kosdaq=p.get("credit_kosdaq"),
            credit_total_pct=p.get("credit_total_pct"),
            credit_kospi_pct=p.get("credit_kospi_pct"),
            credit_kosdaq_pct=p.get("credit_kosdaq_pct"),
            forced_sell=p.get("forced_sell"),
            forced_sell_ratio=p.get("forced_sell_ratio"),
            sp500_ey=p.get("sp500_ey"),
            sp500_forward_pe=p.get("sp500_forward_pe"),
            sp500_forward_eps=p.get("sp500_forward_eps"),
            ndx_ey=p.get("ndx_ey"),
            ndx_forward_pe=p.get("ndx_forward_pe"),
            fwd_dgs10=p.get("fwd_dgs10"),
            risk_premium_pp=p.get("risk_premium_pp"),
        )
        for d, p in sorted(merged.items())
    ]
    response = MacroDataResponse(data=result)
    raw_bytes = response.model_dump_json(by_alias=True).encode("utf-8")
    gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
    if len(_MACRO_CACHE) >= _MACRO_CACHE_MAX:
        _MACRO_CACHE.pop(next(iter(_MACRO_CACHE)))
    _MACRO_CACHE[cache_key] = (db_mtime, raw_bytes, gz_bytes)

    accept_encoding = request.headers.get("accept-encoding", "")
    if "gzip" in accept_encoding:
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )


_VALUATION_BANDS_CACHE: dict[tuple, tuple[float, bytes, bytes]] = {}
_VALUATION_BANDS_CACHE_MAX = 32


@router.get("/valuation-bands", response_model=ValuationBandsResponse)
def get_valuation_bands(
    request: Request,
    index: str = Query("kospi", description="kospi | kospi200 | kosdaq | kosdaq150"),
    mode: str = Query("pbr", description="pbr | per"),
    multiples: Optional[str] = Query(
        None,
        description="콤마 구분 배수. 미지정 시 PBR 0.8,1,1.2,1.5,2 / PER 8,10,12,15,20",
    ),
    start_date: Optional[str] = Query(None, description="시작일 YYYY-MM-DD"),
    end_date: Optional[str] = Query(None, description="종료일 YYYY-MM-DD"),
):
    """
    macro.db index_fundamental 기반 PER/PBR 밸류에이션 밴드.

    BPS≈Close/PBR, EPS≈Close/PER. 밴드=배수×BPS|EPS. 결측 구간은 보간하지 않음.
    """
    index_name = index.strip().lower()
    mode_norm = mode.strip().lower()
    if index_name not in ALLOWED_INDEXES:
        raise HTTPException(
            status_code=400,
            detail=f"unsupported index: {index}. allowed={sorted(ALLOWED_INDEXES)}",
        )
    if mode_norm not in ("pbr", "per"):
        raise HTTPException(status_code=400, detail="mode must be 'pbr' or 'per'")

    try:
        mults = parse_multiples(multiples, mode_norm)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    db_path = os.path.expanduser("~/.cache/db/macro.db")
    if not os.path.exists(db_path):
        empty = ValuationBandsResponse(
            index_name=index_name, mode=mode_norm, multiples=mults, data=[]
        )
        return Response(
            content=empty.model_dump_json(by_alias=True).encode("utf-8"),
            media_type="application/json",
        )

    try:
        db_mtime = os.path.getmtime(db_path)
    except OSError:
        db_mtime = 0.0

    cache_key = (db_path, index_name, mode_norm, tuple(mults), start_date, end_date)
    cached = _VALUATION_BANDS_CACHE.get(cache_key)
    if cached is not None and cached[0] == db_mtime:
        raw_bytes, gz_bytes = cached[1], cached[2]
    else:
        query = """
            SELECT date, close, per, pbr, div_yd
            FROM index_fundamental
            WHERE index_name = ?
        """
        params: list = [index_name]
        if start_date:
            query += " AND date >= ?"
            params.append(start_date)
        if end_date:
            query += " AND date <= ?"
            params.append(end_date)
        query += " ORDER BY date ASC"

        try:
            with sqlite3.connect(db_path) as conn:
                rows = conn.execute(query, params).fetchall()
        except sqlite3.OperationalError:
            # 테이블 미생성 등
            empty = ValuationBandsResponse(
                index_name=index_name, mode=mode_norm, multiples=mults, data=[]
            )
            return Response(
                content=empty.model_dump_json(by_alias=True).encode("utf-8"),
                media_type="application/json",
            )

        points: list[ValuationBandPoint] = []
        for date_s, close, per, pbr, div_yd in rows:
            bands = compute_band_levels(close, per, pbr, mode_norm, mults)
            points.append(
                ValuationBandPoint(
                    date=date_s,
                    close=close,
                    per=per,
                    pbr=pbr,
                    div_yd=div_yd,
                    bands=bands,
                )
            )

        response = ValuationBandsResponse(
            index_name=index_name,
            mode=mode_norm,
            multiples=mults,
            data=points,
        )
        raw_bytes = response.model_dump_json(by_alias=True).encode("utf-8")
        gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
        if len(_VALUATION_BANDS_CACHE) >= _VALUATION_BANDS_CACHE_MAX:
            _VALUATION_BANDS_CACHE.pop(next(iter(_VALUATION_BANDS_CACHE)))
        _VALUATION_BANDS_CACHE[cache_key] = (db_mtime, raw_bytes, gz_bytes)

    accept_encoding = request.headers.get("accept-encoding", "")
    if "gzip" in accept_encoding:
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )


# /foreign-flow 응답 캐시.
_FOREIGN_FLOW_CACHE: dict[tuple, tuple[float, bytes, bytes]] = {}
_FOREIGN_FLOW_CACHE_MAX = 4


@router.get("/foreign-flow", response_model=ForeignFlowResponse)
def get_foreign_flow_chart_data(
    request: Request,
    start_date: Optional[str] = Query(None, description="시작일 (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="종료일 (YYYY-MM-DD)"),
    etf: bool = Query(False, description="True면 KOSPI 현물+ETF 수급 캐시 사용"),
):
    """
    finance_krx 캐시에서 외국인 현·선물 순매수 MA와 KOSPI를 반환합니다 (읽기 전용).

    단위: 순매수/MA = 억원, kospi = 지수.
    """
    cache_key = (start_date, end_date, etf)
    current_mtime = newest_mtime(*foreign_flow_sources())

    cached = _FOREIGN_FLOW_CACHE.get(cache_key)
    if cached is not None and cached[0] == current_mtime:
        raw_bytes, gz_bytes = cached[1], cached[2]
    else:
        rows = load_foreign_flow_data(start_date, end_date, etf=etf)
        resp = ForeignFlowResponse(
            etf=etf,
            data=[ForeignFlowPoint(**row) for row in rows],
        )
        raw_bytes = resp.model_dump_json(by_alias=True).encode("utf-8")
        gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
        if len(_FOREIGN_FLOW_CACHE) >= _FOREIGN_FLOW_CACHE_MAX:
            _FOREIGN_FLOW_CACHE.pop(next(iter(_FOREIGN_FLOW_CACHE)))
        _FOREIGN_FLOW_CACHE[cache_key] = (current_mtime, raw_bytes, gz_bytes)

    accept_encoding = request.headers.get("accept-encoding", "")
    if "gzip" in accept_encoding:
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )


_MARKET_FLOW_CACHE: dict[tuple, tuple[float, MarketFlowResponse]] = {}
_MARKET_FLOW_CACHE_MAX = 16

_MARKET_FLOW_DATES_CACHE: dict[tuple, tuple[float, list[str]]] = {}
_MARKET_FLOW_DATES_CACHE_MAX = 2


@router.get("/market-flow", response_model=MarketFlowResponse)
def get_market_flow_chart_data(
    start_date: Optional[str] = Query(None, description="시작일 (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="종료일 (YYYY-MM-DD)")
):
    """
    ~/.cache/db/macro.db에서 수급 데이터(market_flow)를 반환합니다.
    """
    db_path = os.path.expanduser("~/.cache/db/macro.db")

    def _compute() -> MarketFlowResponse:
        if not os.path.exists(db_path):
            return MarketFlowResponse(data=[])

        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()

        query = "SELECT * FROM market_flow"
        filters = []
        params = []
        if start_date:
            filters.append("date >= ?")
            params.append(start_date)
        if end_date:
            filters.append("date <= ?")
            params.append(end_date)
        if filters:
            query += " WHERE " + " AND ".join(filters)
        query += " ORDER BY date ASC, time ASC"

        try:
            cursor.execute(query, params)
            rows = cursor.fetchall()
            result = []
            for row in rows:
                result.append(MarketFlowPoint(
                    date=row["date"],
                    time=row["time"],
                    kospi_price=row["kospi_price"],
                    kospi200_price=row["kospi200_price"],
                    kosdaq_price=row["kosdaq_price"],
                    kq150_price=row["kq150_price"],
                    kospi_foreigner=row["kospi_foreigner"],
                    kospi_institution=row["kospi_institution"],
                    kospi_individual=row["kospi_individual"],
                    kospi_program=row["kospi_program"],
                    kosdaq_foreigner=row["kosdaq_foreigner"],
                    kosdaq_institution=row["kosdaq_institution"],
                    kosdaq_individual=row["kosdaq_individual"],
                    future_foreigner=row["future_foreigner"],
                    future_institution=row["future_institution"],
                    future_individual=row["future_individual"],
                    emini_nasdaq_price=row["emini_nasdaq_price"] if "emini_nasdaq_price" in row.keys() else None
                ))
            return MarketFlowResponse(data=result)
        except Exception as e:
            logger.error(f"Error loading market flow data: {e}")
            return MarketFlowResponse(data=[])
        finally:
            conn.close()

    return cached_by_mtime(
        _MARKET_FLOW_CACHE,
        _MARKET_FLOW_CACHE_MAX,
        (start_date, end_date),
        file_mtime(db_path),
        _compute,
    )


@router.get("/market-flow/dates", response_model=list[str])
def get_market_flow_dates():
    """market_flow 테이블의 모든 고유 날짜 목록을 반환합니다."""
    db_path = os.path.expanduser("~/.cache/db/macro.db")

    def _compute() -> list[str]:
        if not os.path.exists(db_path):
            return []
        conn = sqlite3.connect(db_path)
        cursor = conn.cursor()
        try:
            cursor.execute("""
                SELECT DISTINCT date FROM market_flow
                WHERE time >= '09:00' AND time <= '15:45'
                ORDER BY date ASC
            """)
            rows = cursor.fetchall()
            return [row[0] for row in rows if row[0]]
        except Exception as e:
            logger.error(f"Error loading market flow dates: {e}")
            return []
        finally:
            conn.close()

    return cached_by_mtime(
        _MARKET_FLOW_DATES_CACHE,
        _MARKET_FLOW_DATES_CACHE_MAX,
        (),
        file_mtime(db_path),
        _compute,
    )

def get_stock_master_db_path() -> str:
    override = os.environ.get("STOCK_MASTER_DB_PATH")
    if override:
        return os.path.expanduser(override)
    return os.path.expanduser("~/.cache/db/stock_master.db")

_WICS_MONTHS_CACHE: dict[tuple, tuple[float, WicsMonthResponse]] = {}
_WICS_MONTHS_CACHE_MAX = 4

_WICS_RANKINGS_CACHE: dict[tuple, tuple[float, bytes, bytes]] = {}
_WICS_RANKINGS_CACHE_MAX = 16


@router.get("/wics-months", response_model=WicsMonthResponse)
def get_wics_months():
    """
    wics_monthly_rankings 테이블에서 고유한 YearMonth 목록을 시간 오름차순으로 반환합니다.
    """
    db_path = get_stock_master_db_path()
    current_mtime = file_mtime(db_path)

    def _compute() -> WicsMonthResponse:
        if not os.path.exists(db_path):
            return WicsMonthResponse(months=[])

        conn = sqlite3.connect(db_path)
        cursor = conn.cursor()
        try:
            cursor.execute("SELECT DISTINCT YearMonth FROM wics_monthly_rankings ORDER BY YearMonth ASC")
            rows = cursor.fetchall()
            months = [row[0] for row in rows if row[0]]
            return WicsMonthResponse(months=months)
        except Exception as e:
            logger.error(f"Error loading WICS months: {e}")
            return WicsMonthResponse(months=[])
        finally:
            conn.close()

    return cached_by_mtime(
        _WICS_MONTHS_CACHE,
        _WICS_MONTHS_CACHE_MAX,
        (db_path,),
        current_mtime,
        _compute,
    )


@router.get("/wics-rankings", response_model=WicsRankingsResponse)
def get_wics_rankings(
    request: Request,
    start_month: Optional[str] = Query(None, description="시작월 (YYYY-MM)"),
    end_month: Optional[str] = Query(None, description="종료월 (YYYY-MM)")
):
    """
    wics_monthly_rankings 테이블에서 시작월과 종료월 사이의 데이터를 조회하여
    월별로 그룹화된 랭킹 데이터를 반환합니다.
    """
    db_path = get_stock_master_db_path()
    if not os.path.exists(db_path):
        empty = WicsRankingsResponse(months=[])
        return Response(content=empty.model_dump_json(by_alias=True).encode("utf-8"), media_type="application/json")

    current_mtime = file_mtime(db_path)
    cache_key = (db_path, start_month, end_month)

    cached = _WICS_RANKINGS_CACHE.get(cache_key)
    if cached is not None and cached[0] == current_mtime:
        raw_bytes, gz_bytes = cached[1], cached[2]
    else:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()

        query = """
            SELECT date, YearMonth, WICS, EW_12m_Return, MC_12m_Return, 
                   Rank_EW, Rank_MC, Top2_Share, Display_EW, Display_MC
            FROM wics_monthly_rankings
            WHERE 1=1
        """
        params = []
        if start_month:
            query += " AND YearMonth >= ?"
            params.append(start_month)
        if end_month:
            query += " AND YearMonth <= ?"
            params.append(end_month)

        query += " ORDER BY YearMonth ASC"

        try:
            cursor.execute(query, params)
            rows = cursor.fetchall()

            top_stocks_query = """
                SELECT YearMonth, WICS, stock_name, stock_code, stock_12m_return, sector_weight, marcap, rank_in_sector
                FROM wics_monthly_rankings_top_stocks
                WHERE 1=1
            """
            top_params = []
            if start_month:
                top_stocks_query += " AND YearMonth >= ?"
                top_params.append(start_month)
            if end_month:
                top_stocks_query += " AND YearMonth <= ?"
                top_params.append(end_month)

            top_stocks_query += " ORDER BY YearMonth ASC, WICS ASC, rank_in_sector ASC"
            cursor.execute(top_stocks_query, top_params)
            top_rows = cursor.fetchall()

            from collections import defaultdict
            top_stocks_map = defaultdict(list)
            for r in top_rows:
                key = (r["YearMonth"], r["WICS"])
                top_stocks_map[key].append({
                    "stock_name": r["stock_name"],
                    "stock_code": r["stock_code"],
                    "stock_12m_return": r["stock_12m_return"],
                    "sector_weight": r["sector_weight"],
                    "marcap": r["marcap"],
                    "rank_in_sector": r["rank_in_sector"]
                })

            grouped = defaultdict(list)

            for row in rows:
                ym = row["YearMonth"]
                wics_name = row["WICS"]
                t_stocks = top_stocks_map.get((ym, wics_name))

                item = WicsRankingItem(
                    WICS=wics_name,
                    Rank_EW=row["Rank_EW"],
                    Rank_MC=row["Rank_MC"],
                    EW_12m_Return=row["EW_12m_Return"],
                    MC_12m_Return=row["MC_12m_Return"],
                    Top2_Share=row["Top2_Share"],
                    Display_EW=row["Display_EW"],
                    Display_MC=row["Display_MC"],
                    top_stocks=t_stocks
                )
                grouped[ym].append(item)

            months_list = []
            for ym in sorted(grouped.keys()):
                months_list.append(WicsMonthRankings(
                    YearMonth=ym,
                    rankings=grouped[ym]
                ))

            resp = WicsRankingsResponse(months=months_list)
            raw_bytes = resp.model_dump_json(by_alias=True).encode("utf-8")
            gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
            if len(_WICS_RANKINGS_CACHE) >= _WICS_RANKINGS_CACHE_MAX:
                _WICS_RANKINGS_CACHE.pop(next(iter(_WICS_RANKINGS_CACHE)))
            _WICS_RANKINGS_CACHE[cache_key] = (current_mtime, raw_bytes, gz_bytes)
        except Exception as e:
            logger.error(f"Error loading WICS rankings: {e}")
            empty = WicsRankingsResponse(months=[])
            return Response(content=empty.model_dump_json(by_alias=True).encode("utf-8"), media_type="application/json")
        finally:
            conn.close()

    accept_encoding = request.headers.get("accept-encoding", "")
    if "gzip" in accept_encoding:
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )

_WICS_WEEKS_CACHE: dict[tuple, tuple[float, WicsWeekResponse]] = {}
_WICS_WEEKS_CACHE_MAX = 4

_WICS_WEEKLY_RANKINGS_CACHE: dict[tuple, tuple[float, bytes, bytes]] = {}
_WICS_WEEKLY_RANKINGS_CACHE_MAX = 16

_WICS_INDEX_CACHE: dict[tuple, tuple[float, WicsIndexResponse]] = {}
_WICS_INDEX_CACHE_MAX = 64


@router.get("/wics-weeks", response_model=WicsWeekResponse)
def get_wics_weeks():
    """
    wics_weekly_rankings 테이블에서 고유한 YearWeek 목록을 시간 오름차순으로 반환합니다.
    """
    db_path = get_stock_master_db_path()
    current_mtime = file_mtime(db_path)

    def _compute() -> WicsWeekResponse:
        if not os.path.exists(db_path):
            return WicsWeekResponse(weeks=[])

        conn = sqlite3.connect(db_path)
        cursor = conn.cursor()
        try:
            cursor.execute("SELECT DISTINCT YearWeek FROM wics_weekly_rankings ORDER BY YearWeek ASC")
            rows = cursor.fetchall()
            weeks = [row[0] for row in rows if row[0]]
            return WicsWeekResponse(weeks=weeks)
        except Exception as e:
            logger.error(f"Error loading WICS weeks: {e}")
            return WicsWeekResponse(weeks=[])
        finally:
            conn.close()

    return cached_by_mtime(
        _WICS_WEEKS_CACHE,
        _WICS_WEEKS_CACHE_MAX,
        (db_path,),
        current_mtime,
        _compute,
    )


@router.get("/wics-rankings/weekly", response_model=WicsRankingsResponse)
def get_wics_weekly_rankings(
    request: Request,
    start_week: Optional[str] = Query(None, description="시작주차 (YYYY-Www)"),
    end_week: Optional[str] = Query(None, description="종료주차 (YYYY-Www)")
):
    """
    wics_weekly_rankings 테이블에서 시작주차와 종료주차 사이의 데이터를 조회하여
    주간별로 그룹화된 랭킹 데이터를 반환합니다.
    """
    db_path = get_stock_master_db_path()
    if not os.path.exists(db_path):
        empty = WicsRankingsResponse(months=[])
        return Response(content=empty.model_dump_json(by_alias=True).encode("utf-8"), media_type="application/json")

    current_mtime = file_mtime(db_path)
    cache_key = (db_path, start_week, end_week)

    cached = _WICS_WEEKLY_RANKINGS_CACHE.get(cache_key)
    if cached is not None and cached[0] == current_mtime:
        raw_bytes, gz_bytes = cached[1], cached[2]
    else:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()

        # 기본값 처리 (최근 26주치 범위 추출)
        resolved_start = start_week
        resolved_end = end_week
        if not resolved_start and not resolved_end:
            try:
                cursor.execute("SELECT DISTINCT YearWeek FROM wics_weekly_rankings ORDER BY YearWeek DESC LIMIT 26")
                latest_weeks = [r[0] for r in cursor.fetchall() if r[0]]
                if latest_weeks:
                    latest_weeks.reverse()
                    resolved_start = latest_weeks[0]
                    resolved_end = latest_weeks[-1]
            except Exception as e:
                logger.error(f"Error resolving default weeks: {e}")

        query = """
            SELECT date, YearWeek, WICS, EW_12m_Return, MC_12m_Return, 
                   Rank_EW, Rank_MC, Top2_Share, Display_EW, Display_MC
            FROM wics_weekly_rankings
            WHERE 1=1
        """
        params = []
        if resolved_start:
            query += " AND YearWeek >= ?"
            params.append(resolved_start)
        if resolved_end:
            query += " AND YearWeek <= ?"
            params.append(resolved_end)

        query += " ORDER BY YearWeek ASC"

        try:
            cursor.execute(query, params)
            rows = cursor.fetchall()

            top_stocks_query = """
                SELECT YearWeek, WICS, stock_name, stock_code, stock_12m_return, sector_weight, marcap, rank_in_sector
                FROM wics_weekly_rankings_top_stocks
                WHERE 1=1
            """
            top_params = []
            if resolved_start:
                top_stocks_query += " AND YearWeek >= ?"
                top_params.append(resolved_start)
            if resolved_end:
                top_stocks_query += " AND YearWeek <= ?"
                top_params.append(resolved_end)

            top_stocks_query += " ORDER BY YearWeek ASC, WICS ASC, rank_in_sector ASC"
            cursor.execute(top_stocks_query, top_params)
            top_rows = cursor.fetchall()

            from collections import defaultdict
            top_stocks_map = defaultdict(list)
            for r in top_rows:
                key = (r["YearWeek"], r["WICS"])
                top_stocks_map[key].append({
                    "stock_name": r["stock_name"],
                    "stock_code": r["stock_code"],
                    "stock_12m_return": r["stock_12m_return"],
                    "sector_weight": r["sector_weight"],
                    "marcap": r["marcap"],
                    "rank_in_sector": r["rank_in_sector"]
                })

            grouped = defaultdict(list)

            for row in rows:
                yw = row["YearWeek"]
                wics_name = row["WICS"]
                t_stocks = top_stocks_map.get((yw, wics_name))

                item = WicsRankingItem(
                    WICS=wics_name,
                    Rank_EW=row["Rank_EW"],
                    Rank_MC=row["Rank_MC"],
                    EW_12m_Return=row["EW_12m_Return"],
                    MC_12m_Return=row["MC_12m_Return"],
                    Top2_Share=row["Top2_Share"],
                    Display_EW=row["Display_EW"],
                    Display_MC=row["Display_MC"],
                    top_stocks=t_stocks
                )
                grouped[yw].append(item)

            months_list = []
            for yw in sorted(grouped.keys()):
                months_list.append(WicsMonthRankings(
                    YearMonth=yw,
                    rankings=grouped[yw]
                ))

            resp = WicsRankingsResponse(months=months_list)
            raw_bytes = resp.model_dump_json(by_alias=True).encode("utf-8")
            gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
            if len(_WICS_WEEKLY_RANKINGS_CACHE) >= _WICS_WEEKLY_RANKINGS_CACHE_MAX:
                _WICS_WEEKLY_RANKINGS_CACHE.pop(next(iter(_WICS_WEEKLY_RANKINGS_CACHE)))
            _WICS_WEEKLY_RANKINGS_CACHE[cache_key] = (current_mtime, raw_bytes, gz_bytes)
        except Exception as e:
            logger.error(f"Error loading WICS weekly rankings: {e}")
            empty = WicsRankingsResponse(months=[])
            return Response(content=empty.model_dump_json(by_alias=True).encode("utf-8"), media_type="application/json")
        finally:
            conn.close()

    accept_encoding = request.headers.get("accept-encoding", "")
    if "gzip" in accept_encoding:
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )


@router.get("/wics-index", response_model=WicsIndexResponse)
def get_wics_index(
    wics: str = Query(..., description="WICS 섹터명"),
    start_date: Optional[str] = Query(None, description="시작일 YYYY-MM-DD"),
    end_date: Optional[str] = Query(None, description="종료일 YYYY-MM-DD"),
):
    """
    wics_daily_index 테이블에서 특정 섹터의 일별 지수(EW/MC, base=100)를 반환합니다.
    테이블이 없으면 빈 data를 반환합니다.
    """
    db_path = get_stock_master_db_path()
    current_mtime = file_mtime(db_path)

    def _compute() -> WicsIndexResponse:
        if not os.path.exists(db_path):
            return WicsIndexResponse(WICS=wics, data=[])

        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cursor = conn.cursor()
        try:
            cursor.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='wics_daily_index'"
            )
            if cursor.fetchone() is None:
                return WicsIndexResponse(WICS=wics, data=[])

            clauses = ["WICS = ?"]
            params: list = [wics]
            if start_date:
                clauses.append("date >= ?")
                params.append(start_date)
            if end_date:
                clauses.append("date <= ?")
                params.append(end_date)
            where = " AND ".join(clauses)
            cursor.execute(
                f"""
                SELECT date, EW_Index, MC_Index
                FROM wics_daily_index
                WHERE {where}
                ORDER BY date ASC
                """,
                params,
            )
            rows = cursor.fetchall()
            data = [
                WicsIndexPoint(
                    date=row["date"],
                    EW_Index=row["EW_Index"],
                    MC_Index=row["MC_Index"],
                )
                for row in rows
            ]
            return WicsIndexResponse(WICS=wics, data=data)
        except Exception as e:
            logger.error(f"Error loading WICS index: {e}")
            return WicsIndexResponse(WICS=wics, data=[])
        finally:
            conn.close()

    return cached_by_mtime(
        _WICS_INDEX_CACHE,
        _WICS_INDEX_CACHE_MAX,
        (db_path, wics, start_date, end_date),
        current_mtime,
        _compute,
    )


# /wics-index/meta 응답 캐시 (파라미터 없음 → 단일 엔트리).
# wics_daily_index 약 59만 행에 DISTINCT 스캔을 두 번(섹터 목록 + MIN/MAX) 돌려 ~98ms 를
# 쓰지만 응답은 1.5KB 이고 사실상 정적이다. stock_master.db 갱신 시에만 무효화한다.
_WICS_INDEX_META_CACHE: dict[tuple, tuple[float, WicsIndexMetaResponse]] = {}


def _load_wics_index_meta() -> Optional[WicsIndexMetaResponse]:
    """섹터 목록 + 날짜 범위 조회. 일시적 오류 시 None (호출부가 빈 응답으로 폴백·비캐시)."""
    db_path = get_stock_master_db_path()
    if not os.path.exists(db_path):
        return WicsIndexMetaResponse(sectors=[], min_date=None, max_date=None)

    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='wics_daily_index'"
        )
        if cursor.fetchone() is None:
            return WicsIndexMetaResponse(sectors=[], min_date=None, max_date=None)

        cursor.execute("SELECT DISTINCT WICS FROM wics_daily_index ORDER BY WICS ASC")
        sectors = [r[0] for r in cursor.fetchall() if r[0]]
        cursor.execute("SELECT MIN(date), MAX(date) FROM wics_daily_index")
        row = cursor.fetchone()
        min_date = row[0] if row else None
        max_date = row[1] if row else None
        return WicsIndexMetaResponse(sectors=sectors, min_date=min_date, max_date=max_date)
    except Exception as e:
        print(f"Error loading WICS index meta: {e}")
        return None
    finally:
        conn.close()


@router.get("/wics-index/meta", response_model=WicsIndexMetaResponse)
def get_wics_index_meta(
    grouping: str = Query("wics", description="wics | theme | theme2"),
):
    """wics_daily_index / 테마 / 테마2 섹터 목록 및 날짜 범위."""
    grp = grouping if grouping in ("wics", "theme", "theme2") else "wics"
    empty = WicsIndexMetaResponse(sectors=[], min_date=None, max_date=None)
    if grp in ("theme", "theme2"):
        mtime = max(file_mtime(get_stock_price_db_path()), file_mtime(get_theme_db_path()))
        result = cached_by_mtime(
            _WICS_INDEX_META_CACHE,
            4,
            (grp,),
            mtime,
            lambda: load_theme_index_meta(grp),  # type: ignore[arg-type]
            should_cache=lambda v: v is not None,
        )
        return result if result is not None else empty

    result = cached_by_mtime(
        _WICS_INDEX_META_CACHE,
        4,
        ("wics",),
        file_mtime(get_stock_master_db_path()),
        _load_wics_index_meta,
        should_cache=lambda v: v is not None,
    )
    return result if result is not None else empty


# /wics-index/all 응답 캐시.
# 전 섹터 시계열(2.58MB)을 매 요청 직렬화(96ms)하고 GZipMiddleware(110ms)로 실시간 압축하면
# 캐시 히트여도 115ms가 소모된다. raw JSON 바이트와 pre-compressed gzip 바이트를 함께 캐싱하여
# FastAPI 직렬화와 GZipMiddleware를 모두 우회(~1.9ms 응답)한다.
_WICS_INDEX_ALL_CACHE: dict[tuple, tuple[float, bytes, bytes]] = {}
_WICS_INDEX_ALL_CACHE_MAX = 8


def _load_wics_index_all(
    start_date: Optional[str],
    end_date: Optional[str],
    tf_u: str,
    weight_u: str,
) -> Optional[WicsIndexAllResponse]:
    """전 WICS 섹터 지수 시계열 조회. 일시적 오류 시 None (호출부가 빈 응답으로 폴백·비캐시)."""
    col = "MC_Index" if weight_u == "MC" else "EW_Index"

    db_path = get_stock_master_db_path()
    empty = WicsIndexAllResponse(tf=tf_u, weight=weight_u, sectors=[])
    if not os.path.exists(db_path):
        return empty

    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='wics_daily_index'"
        )
        if cursor.fetchone() is None:
            return empty

        # Default window from max date when start omitted
        eff_start = start_date
        eff_end = end_date
        if not eff_start or not eff_end:
            cursor.execute("SELECT MIN(date), MAX(date) FROM wics_daily_index")
            mn, mx = cursor.fetchone()
            if not eff_end:
                eff_end = mx
            if not eff_start:
                eff_start = default_lookback_start(eff_end or mx, tf_u) or mn

        clauses = []
        params: list = []
        if eff_start:
            clauses.append("date >= ?")
            params.append(eff_start)
        if eff_end:
            clauses.append("date <= ?")
            params.append(eff_end)
        where = (" WHERE " + " AND ".join(clauses)) if clauses else ""

        cursor.execute(
            f"""
            SELECT WICS, date, {col}
            FROM wics_daily_index
            {where}
            ORDER BY WICS ASC, date ASC
            """,
            params,
        )
        rows = cursor.fetchall()

        by_sector: dict[str, list[tuple[str, float]]] = {}
        for wics_name, d, val in rows:
            if wics_name is None or val is None:
                continue
            by_sector.setdefault(wics_name, []).append((d, float(val)))

        sectors: list[WicsIndexSectorSeries] = []
        for wics_name, series in by_sector.items():
            points = aggregate_closes_to_ohlc(series, tf_u)  # type: ignore[arg-type]
            sectors.append(
                WicsIndexSectorSeries(
                    WICS=wics_name,
                    points=[WicsIndexOhlcPoint(**p) for p in points],
                )
            )

        sectors.extend(load_market_benchmark_series(eff_start, eff_end, tf_u))  # type: ignore[arg-type]
        return WicsIndexAllResponse(tf=tf_u, weight=weight_u, sectors=sectors)
    except Exception as e:
        print(f"Error loading WICS index all: {e}")
        return None
    finally:
        conn.close()


@router.get("/wics-index/all", response_model=WicsIndexAllResponse)
def get_wics_index_all(
    request: Request,
    start_date: Optional[str] = Query(None, description="시작일 YYYY-MM-DD"),
    end_date: Optional[str] = Query(None, description="종료일 YYYY-MM-DD"),
    tf: str = Query("D", description="D | W | M"),
    weight: str = Query("MC", description="MC | EW"),
    grouping: str = Query("wics", description="wics | theme | theme2"),
):
    """
    전 WICS 섹터(또는 테마/테마2) 지수 시계열(절대 레벨). rebase는 클라이언트 책임.
    tf=W|M 이면 일별 close를 OHLC로 집계한다.
    대용량 응답(~2.58MB)이므로 raw JSON 및 pre-compressed gzip 바이트를 캐시하여
    FastAPI 직렬화(96ms)와 GZipMiddleware 압축(110ms)을 모두 우회한다.
    """
    grp = grouping if grouping in ("wics", "theme", "theme2") else "wics"
    tf_u = (tf or "D").upper()
    if tf_u not in ("D", "W", "M"):
        tf_u = "D"
    weight_u = (weight or "MC").upper()
    if weight_u not in ("MC", "EW"):
        weight_u = "MC"

    cache_key = (grp, start_date, end_date, tf_u, weight_u)
    current_mtime = (
        max(file_mtime(get_stock_price_db_path()), file_mtime(get_theme_db_path()))
        if grp in ("theme", "theme2")
        else file_mtime(get_stock_master_db_path())
    )

    cached = _WICS_INDEX_ALL_CACHE.get(cache_key)
    if cached is not None and cached[0] == current_mtime:
        raw_bytes, gz_bytes = cached[1], cached[2]
    else:
        model = (
            load_theme_index_all(grp, start_date, end_date, tf_u, weight_u)  # type: ignore[arg-type]
            if grp in ("theme", "theme2")
            else _load_wics_index_all(start_date, end_date, tf_u, weight_u)
        )
        if model is None:
            empty = WicsIndexAllResponse(tf=tf_u, weight=weight_u, sectors=[])
            return Response(
                content=empty.model_dump_json(by_alias=True).encode("utf-8"),
                media_type="application/json",
            )
        raw_bytes = model.model_dump_json(by_alias=True).encode("utf-8")
        gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
        if len(_WICS_INDEX_ALL_CACHE) >= _WICS_INDEX_ALL_CACHE_MAX:
            _WICS_INDEX_ALL_CACHE.pop(next(iter(_WICS_INDEX_ALL_CACHE)))
        _WICS_INDEX_ALL_CACHE[cache_key] = (current_mtime, raw_bytes, gz_bytes)

    accept_encoding = request.headers.get("accept-encoding", "")
    # 핸들러가 Content-Encoding 을 직접 설정하면 GZipMiddleware 가 이 응답을 건너뛰므로
    # Vary 가 자동으로 붙지 않는다 → 여기서 직접 붙인다.
    # (비압축 경로는 미들웨어가 Vary 를 붙여주므로 중복을 피해 생략한다.)
    if "gzip" in accept_encoding:
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )


_STOCK_RETURNS_META_CACHE: dict = {}
_STOCK_RETURNS_TOP_CACHE: dict = {}
_STOCK_RETURNS_TOP_CACHE_MAX = 32


@router.get("/stock-returns/meta", response_model=StockReturnsMetaResponse)
def get_stock_returns_meta_endpoint():
    """종목 수익률 Explorer 필터 메타(섹터/업종/테마/테마2, 날짜 범위)."""
    return cached_by_mtime(
        _STOCK_RETURNS_META_CACHE,
        2,
        "meta",
        newest_mtime(*stock_heatmap_sources()),
        get_stock_returns_meta,
    )


@router.get("/stock-returns/top", response_model=StockReturnsTopResponse)
def get_stock_returns_top_endpoint(
    period: str = Query("1M", description="1D | 5D | 1M | 3M | 6M | 12M | CUSTOM"),
    tf: str = Query("D", description="D | W | M"),
    limit: int = Query(50, ge=1, le=200, description="상위 종목 개수 (기본 50)"),
    market: str = Query("ALL", description="ALL | KOSPI | KOSDAQ"),
    sector: Optional[str] = Query(None, description="섹터 필터"),
    industry: Optional[str] = Query(None, description="업종(WICS) 필터"),
    theme: Optional[str] = Query(None, description="테마 필터"),
    theme2: Optional[str] = Query(None, description="테마2(커스텀) 필터"),
    marcap_min: Optional[float] = Query(None, description="시가총액 하한 (억원)"),
    marcap_max: Optional[float] = Query(None, description="시가총액 상한 (억원)"),
    start_date: Optional[str] = Query(None, description="시작일 YYYY-MM-DD"),
    end_date: Optional[str] = Query(None, description="종료일 YYYY-MM-DD"),
):
    """필터 조건에 맞는 종목 중 기간 수익률 상위 N개 시계열 + KOSPI/KOSDAQ 벤치마크."""
    cache_key = (
        period,
        tf,
        limit,
        market,
        sector,
        industry,
        theme,
        theme2,
        marcap_min,
        marcap_max,
        start_date,
        end_date,
    )
    try:
        return cached_by_mtime(
            _STOCK_RETURNS_TOP_CACHE,
            _STOCK_RETURNS_TOP_CACHE_MAX,
            cache_key,
            newest_mtime(*stock_heatmap_sources()),
            lambda: load_stock_returns_top(
                period=period,
                tf=tf,
                limit=limit,
                market=market,
                sector=sector,
                industry=industry,
                theme=theme,
                theme2=theme2,
                marcap_min=marcap_min,
                marcap_max=marcap_max,
                start_date=start_date,
                end_date=end_date,
            ),
        )
    except PriceDbLockedError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@router.get("/stocks/search", response_model=List[StockSearchResult])
def search_stocks_endpoint(
    q: str = Query(..., min_length=1, description="검색할 종목명 또는 종목코드"),
    type: str = Query("stock", description="자산 유형: stock | etf | all"),
    market: Optional[str] = Query(None, description="국가/시장 구분: kr | us | all"),
    limit: int = Query(10, ge=1, le=50, description="최대 반환 개수")
):
    """
    종목명 또는 종목코드로 주식/ETF 검색 목록을 반환합니다.
    """
    return search_stocks_db(query=q, limit=limit, asset_type=type, market=market)


@router.get("/supply-demand", response_model=SupplyDemandResponse)
def get_supply_demand_data(
    code: str = Query(..., description="KR 종목코드 또는 종목명 (예: 005930, 삼성전자)"),
    sum: str = Query(DEFAULT_SUM_PERIOD, description="순매수 합계 프리셋: 1m | 3m | 6m | 12m"),
    sum_start: str = Query("", description="순매수 합계 시작일 YYYY-MM-DD (지정 시 sum 무시)"),
    sum_end: str = Query("", description="순매수 합계 종료일 YYYY-MM-DD"),
):
    """
    KR 종목 수급 분석 데이터 (stock_analyzer 동일 산출물, JSON).
    sugeub.sqlite + marcap.duckdb 기반.
    """
    data = load_supply_demand_analysis(code, sum, sum_start, sum_end)
    if not data:
        raise HTTPException(
            status_code=404,
            detail=f"Supply-demand data not found for '{code}'. Check sugeub DB and marcap price DB.",
        )
    return data


@router.get("/supply-demand/period-sums", response_model=SupplyDemandPeriodSumsResponse)
def get_supply_demand_period_sums(
    code: str = Query(..., description="KR 종목코드 또는 종목명"),
    sum_start: str = Query("", description="순매수 합계 시작일 YYYY-MM-DD"),
    sum_end: str = Query("", description="순매수 합계 종료일 YYYY-MM-DD"),
):
    """순매수 합계만 재계산 (커스텀 기간). 시계열 JSON 재전송 없음."""
    data = load_supply_demand_period_sums(code, sum_start, sum_end)
    if not data:
        raise HTTPException(
            status_code=404,
            detail=f"Supply-demand period sums not found for '{code}'.",
        )
    return data


@router.get("/supply-demand/price-profile", response_model=SupplyDemandPriceProfileResponse)
def get_supply_demand_price_profile(
    code: str = Query(..., description="KR 종목코드 또는 종목명 (예: 005930, 삼성전자)"),
    preset: str = Query("1y", description="순매수 매물대 프리셋: 1m | 3m | 6m | 1y | 3y | ytd | all (기본값: 1y)"),
    start: str = Query("", description="시작일 YYYY-MM-DD (지정 시 preset 무시)"),
    end: str = Query("", description="종료일 YYYY-MM-DD"),
    bins: int = Query(7, ge=3, le=30, description="가격대 구간 개수 (기본값: 7)"),
):
    """
    KR 종목 수급별 매물대 데이터 (기본 1y 기준, 시작/종료일 지정 가능).
    체슬리투자자문 스타일 수급별 매물대 (가로 막대 차트).
    """
    data = load_supply_demand_price_profile(
        code_or_name=code,
        preset=preset,
        start_str=start,
        end_str=end,
        bins_count=bins,
    )
    if not data:
        raise HTTPException(
            status_code=404,
            detail=f"Supply-demand price profile not found for '{code}'. Check sugeub DB and marcap price DB.",
        )
    return data



@router.get("/avwap", response_model=AvwapChartResponse)
def get_avwap_chart_data(
    request: Request,
    market: str = Query("kospi", description="kospi | kosdaq | sp500 | nasdaq100 | dow | sox | etf"),
    interval: str = Query("1D", description="1D | 1W | 1M | 1Q | 1Y"),
    symbol: Optional[str] = Query(None, description="개별 종목코드 또는 종목명 (예: 005930, 삼성전자, 069500, KODEX 200)"),
    source: str = Query("stock_price", pattern="^(stock_price|marcap)$", description="국내 개별주 가격 DB (우선 조회, 없으면 나머지로 fallback)"),
):
    """
    KOSPI / KOSDAQ / S&P500 / NASDAQ100 / DOW / SOX 지수, 개별 주식 또는 ETF의 AVWAP(Anchored VWAP) 및 다중 주기(1D/1W/1M/1Q/1Y) 기술 지표 차트 데이터를 반환합니다.
    사전 압축(pre-compressed gzip) 캐시를 적용하여 응답 지연을 최소화합니다.
    """
    wants_gzip = "gzip" in request.headers.get("accept-encoding", "")
    # 비압축 클라이언트일 때만 raw 를 직렬화한다(캐시에는 gz 만 보관 → 엔트리당 3.3MB 절약).
    raw_bytes, gz_bytes = load_avwap_chart_bytes(
        market=market, interval=interval, symbol=symbol, need_raw=not wants_gzip, source=source
    )
    if gz_bytes is None:
        target_desc = f"symbol '{symbol}'" if symbol else f"market '{market}'"
        raise HTTPException(
            status_code=404,
            detail=f"AVWAP chart data not found for {target_desc} with interval '{interval}'."
        )

    if wants_gzip:
        # 핸들러가 Content-Encoding 을 직접 설정하면 GZipMiddleware 가 이 응답을 건너뛰므로
        # Vary 가 자동으로 붙지 않는다 → 여기서 직접 붙인다.
        # (비압축 경로는 미들웨어가 Vary 를 붙여주므로 중복을 피해 생략한다.)
        return Response(
            content=gz_bytes,
            media_type="application/json",
            headers={"Content-Encoding": "gzip", "Vary": "Accept-Encoding"},
        )
    return Response(
        content=raw_bytes,
        media_type="application/json",
    )


@router.get("/avwap/anchors", response_model=List[CustomAnchorResponse])
def list_custom_avwap_anchors(
    target: Optional[str] = Query(None, description="마켓 또는 종목코드 (예: sp500, kospi, 005930)"),
    include_inactive: bool = Query(False, description="비활성 앵커 포함 여부"),
):
    """
    사용자가 등록한 커스텀 AVWAP 앵커(변곡점) 목록을 반환합니다.
    """
    return get_custom_anchors(market_or_symbol=target, include_inactive=include_inactive)


@router.post("/avwap/anchors", response_model=CustomAnchorResponse)
def add_custom_avwap_anchor(
    payload: CustomAnchorCreate,
):
    """
    새로운 커스텀 AVWAP 앵커(변곡점 일자)를 등록합니다.
    """
    if not payload.anchor_date or len(payload.anchor_date.strip()) < 10:
        raise HTTPException(status_code=400, detail="유효한 anchor_date(YYYY-MM-DD)를 입력해주세요.")
    return create_custom_anchor(payload)


@router.put("/avwap/anchors/{anchor_id}", response_model=CustomAnchorResponse)
def edit_custom_avwap_anchor(
    anchor_id: str,
    payload: CustomAnchorUpdate,
):
    """
    기존 커스텀 AVWAP 앵커를 수정합니다.
    """
    updated = update_custom_anchor(anchor_id, payload)
    if not updated:
        raise HTTPException(status_code=404, detail="해당 앵커를 찾을 수 없습니다.")
    return updated


@router.delete("/avwap/anchors/{anchor_id}")
def remove_custom_avwap_anchor(
    anchor_id: str,
    target: Optional[str] = Query(None, description="마켓 또는 종목코드 (시스템 앵커 삭제 시 필요)"),
    anchor_date: Optional[str] = Query(None, description="앵커 기준일자 (시스템 앵커 삭제 시 필요)"),
):
    """
    커스텀 또는 시스템 AVWAP 앵커를 삭제(숨김)합니다.
    """
    success = delete_custom_anchor(anchor_id)
    if success:
        return {"status": "ok", "deleted_id": anchor_id}
    
    # If not a custom anchor in DB, check if target & anchor_date provided for system anchor suppression
    if target and anchor_date:
        supp = suppress_system_anchor(target, anchor_date)
        return {"status": "ok", "suppressed_id": supp.id, "anchor_date": anchor_date}

    raise HTTPException(status_code=404, detail="해당 앵커를 찾을 수 없습니다.")


@router.post("/avwap/anchors/reset")
def reset_custom_avwap_anchors(
    target: str = Query(..., description="마켓 또는 종목코드 (예: sp500, kospi, 005930)"),
):
    """
    해당 대상(지수/종목)의 모든 커스텀 등록 및 시스템 삭제 이력을 초기화하여 기본 프리셋 상태로 복원합니다.
    """
    success = reset_all_anchors(target)
    return {"status": "ok", "target": target}


@router.get("/avwap/drawings", response_model=List[ChartDrawingResponse])
def list_avwap_drawings(
    target: str = Query(..., description="마켓 또는 종목코드 (예: kospi, sp500, 005930)"),
):
    """AVWAP 차트에 저장된 작도(추세선/수평선/피보나치/채널/텍스트 메모) 목록을 반환합니다."""
    return get_drawings(target)


@router.post("/avwap/drawings", response_model=ChartDrawingResponse)
def add_avwap_drawing(payload: ChartDrawingCreate):
    """AVWAP 차트 작도 또는 접이식 텍스트 메모를 저장합니다."""
    if payload.drawing_type not in VALID_DRAWING_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"지원하지 않는 작도 유형입니다: {payload.drawing_type}",
        )
    if not payload.points:
        raise HTTPException(status_code=400, detail="최소 1개 이상의 좌표가 필요합니다.")
    return create_drawing(payload)


@router.put("/avwap/drawings/{drawing_id}", response_model=ChartDrawingResponse)
def edit_avwap_drawing(drawing_id: str, payload: ChartDrawingUpdate):
    """기존 작도의 좌표, 텍스트, 접힘(collapsed) 상태 또는 스타일을 수정합니다."""
    updated = update_drawing(drawing_id, payload)
    if not updated:
        raise HTTPException(status_code=404, detail="해당 작도를 찾을 수 없습니다.")
    return updated


@router.delete("/avwap/drawings/{drawing_id}")
def remove_avwap_drawing(drawing_id: str):
    """특정 작도를 삭제합니다."""
    if not delete_drawing(drawing_id):
        raise HTTPException(status_code=404, detail="해당 작도를 찾을 수 없습니다.")
    return {"status": "ok", "deleted_id": drawing_id}


@router.post("/avwap/drawings/reset")
def reset_avwap_drawings(
    target: str = Query(..., description="마켓 또는 종목코드 (예: kospi, sp500, 005930)"),
):
    """해당 대상의 모든 작도 및 메모를 초기화합니다."""
    deleted = reset_drawings(target)
    return {"status": "ok", "target": target, "deleted_count": deleted}


@router.post("/returns/compare", response_model=ReturnComparisonResponse)
def compare_returns_endpoint(
    request: ReturnComparisonRequest,
):
    """
    선택된 다중 종목/ETF의 누적 수익률(%), 기술 통계, 기간별 상관계수 매트릭스 및 롤링 상관계수를 계산하여 반환합니다.
    """
    try:
        return compute_return_comparison(request)
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"수익률 비교 데이터 연산 중 오류가 발생했습니다: {str(e)}",
        )


_WEEKLY_TOP20_WEEKS_CACHE: dict = {}
_WEEKLY_TOP20_WEEKS_CACHE_MAX = 4
_WEEKLY_TOP20_CACHE: dict = {}
_WEEKLY_TOP20_CACHE_MAX = 24


@router.get("/weekly-top20/weeks", response_model=WeeklyTop20WeeksResponse)
def get_weekly_top20_weeks():
    """주간 수익률 TOP 20 조회 가능한 ISO 주차 목록(오름차순)을 반환합니다."""
    db_path = get_stock_price_db_path()
    try:
        return cached_by_mtime(
            _WEEKLY_TOP20_WEEKS_CACHE,
            _WEEKLY_TOP20_WEEKS_CACHE_MAX,
            (str(db_path),),
            file_mtime(db_path),
            lambda: WeeklyTop20WeeksResponse(weeks=get_available_weekly_top20_weeks(db_path)),
        )
    except PriceDbLockedError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.get("/weekly-top20", response_model=WeeklyTop20Response)
def get_weekly_top20(
    start_week: Optional[str] = Query(None, description="시작 주차 (YYYY-Www, 미지정 시 최근 13주)"),
    end_week: Optional[str] = Query(None, description="종료 주차 (YYYY-Www, 미지정 시 최신 주차)"),
    market: str = Query("ALL", description="시장 필터: ALL|KOSPI|KOSDAQ"),
    limit: int = Query(20, ge=1, le=50, description="주차별 상위 종목 수 (기본 20)"),
    index_only: bool = Query(True, description="KOSPI 200 / KOSDAQ 150 구성종목 필터 (기본 True)"),
):
    """주간 수익률 TOP N 개별 종목 랭킹과 선택 기간 내 TOP N 진입 횟수를 반환합니다."""
    db_path = get_stock_price_db_path()
    market_u = (market or "ALL").upper()
    if market_u not in ("ALL", "KOSPI", "KOSDAQ"):
        raise HTTPException(status_code=422, detail="market must be one of ['ALL', 'KOSPI', 'KOSDAQ']")
    mtimes = [file_mtime(db_path)]
    if index_only:
        mtimes.extend(file_mtime(p) for p in get_index_pdf_paths(db_path, market_u))
    try:
        return cached_by_mtime(
            _WEEKLY_TOP20_CACHE,
            _WEEKLY_TOP20_CACHE_MAX,
            (str(db_path), start_week, end_week, market_u, limit, index_only),
            max(mtimes),
            lambda: compute_weekly_top20(
                start_week=start_week,
                end_week=end_week,
                market=market_u,
                limit=limit,
                index_only=index_only,
                db_path=db_path,
            ),
        )
    except PriceDbLockedError as e:
        raise HTTPException(status_code=503, detail=str(e))




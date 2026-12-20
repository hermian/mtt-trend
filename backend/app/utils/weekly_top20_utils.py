"""
주간 수익률 TOP 20 개별 종목 랭킹 계산 유틸.

~/.cache/db/stock_price.duckdb 의 일별 종가를 ISO 주차(YYYY-Www) 기준으로 집계하여
주간 수익률 상위 N(기본 20) 종목과 조회 기간(기본 52주=12개월) 내 TOP N 진입 횟수를 반환한다.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import List, Optional, Tuple

import duckdb

from app.schemas import (
    WeeklyTop20Item,
    WeeklyTop20Response,
    WeeklyTop20WeekRankings,
)
from app.utils.stock_heatmap_utils import (
    PriceDbLockedError,
    _is_duckdb_lock_error,
    get_stock_price_db_path,
)

VALID_MARKETS = ("ALL", "KOSPI", "KOSDAQ")
DEFAULT_WEEKS = 13
INDEX_PDF_FILES = {
    "KOSPI": ("kospi200_pdf.parquet",),
    "KOSDAQ": ("kosdaq150_pdf.parquet",),
    "ALL": ("kospi200_pdf.parquet", "kosdaq150_pdf.parquet"),
}


def get_index_pdf_paths(db_path: Path, market: str = "ALL") -> List[Path]:
    """시장 구분에 맞는 대표지수 구성종목 parquet 파일 경로 목록(존재하는 파일만)을 반환한다."""
    market_u = (market or "ALL").upper()
    names = INDEX_PDF_FILES.get(market_u, INDEX_PDF_FILES["ALL"])
    return [db_path.parent / name for name in names if (db_path.parent / name).exists()]


def _iso_week_bounds(year_week: str) -> Optional[Tuple[date, date]]:
    """ISO 주차 문자열('YYYY-Www') → (월요일, 일요일) date 튜플."""
    try:
        year_s, week_s = year_week.split("-W")
        monday = date.fromisocalendar(int(year_s), int(week_s), 1)
        return monday, monday + timedelta(days=6)
    except (ValueError, TypeError):
        return None


def _connect_readonly(db_path: Path) -> duckdb.DuckDBPyConnection:
    try:
        return duckdb.connect(str(db_path), read_only=True)
    except Exception as e:
        if _is_duckdb_lock_error(e):
            raise PriceDbLockedError("stock_price.duckdb가 갱신 중입니다. 잠시 후 다시 시도해 주세요.") from e
        raise


def get_available_weekly_top20_weeks(db_path: Optional[Path] = None) -> List[str]:
    """stock_price.duckdb에서 주간 수익률 산출이 가능한 ISO 주차 목록(오름차순)을 반환한다."""
    path = db_path or get_stock_price_db_path()
    if not path.exists():
        return []

    con = _connect_readonly(path)
    try:
        rows = con.execute(
            """
            SELECT DISTINCT strftime(날짜, '%G-W%V') AS yw
            FROM stock_price
            WHERE 시장구분 IN ('KOSPI', 'KOSDAQ')
              AND 종가 > 0
            ORDER BY yw ASC
            """
        ).fetchall()
        weeks = [str(r[0]) for r in rows if r[0]]
        # 첫 주차는 직전 주 종가가 없어 주간 수익률을 계산할 수 없으므로 제외
        return weeks[1:] if len(weeks) > 1 else []
    except Exception as e:
        if _is_duckdb_lock_error(e):
            raise PriceDbLockedError("stock_price.duckdb가 갱신 중입니다. 잠시 후 다시 시도해 주세요.") from e
        raise
    finally:
        con.close()


def compute_weekly_top20(
    start_week: Optional[str] = None,
    end_week: Optional[str] = None,
    market: str = "ALL",
    limit: int = 20,
    index_only: bool = True,
    db_path: Optional[Path] = None,
) -> WeeklyTop20Response:
    """지정 주차 범위(기본 최근 13주)의 주간 수익률 상위 N 종목 및 기간 내 진입 횟수를 계산한다."""
    market_u = (market or "ALL").upper()
    if market_u not in VALID_MARKETS:
        market_u = "ALL"
    limit_n = max(1, min(int(limit), 50))

    path = db_path or get_stock_price_db_path()
    if not path.exists():
        return WeeklyTop20Response(
            market=market_u,
            start_week=start_week or "",
            end_week=end_week or "",
            limit=limit_n,
            index_only=index_only,
            weeks=[],
        )

    all_weeks = get_available_weekly_top20_weeks(path)
    if not all_weeks:
        return WeeklyTop20Response(
            market=market_u,
            start_week="",
            end_week="",
            limit=limit_n,
            index_only=index_only,
            weeks=[],
        )

    eff_end = end_week if (end_week and end_week in all_weeks) else all_weeks[-1]
    end_idx = all_weeks.index(eff_end)
    if start_week and start_week in all_weeks and start_week <= eff_end:
        eff_start = start_week
    else:
        eff_start = all_weeks[max(0, end_idx - (DEFAULT_WEEKS - 1))]

    start_bounds = _iso_week_bounds(eff_start)
    end_bounds = _iso_week_bounds(eff_end)
    if not start_bounds or not end_bounds:
        return WeeklyTop20Response(
            market=market_u,
            start_week=eff_start,
            end_week=eff_end,
            limit=limit_n,
            index_only=index_only,
            weeks=[],
        )

    # 직전 주 종가(LAG) 확보를 위해 시작주 월요일 기준 28일 전부터 조회 (명절·휴장·거래정지 여유)
    fetch_start_date = (start_bounds[0] - timedelta(days=28)).isoformat()
    fetch_end_date = end_bounds[1].isoformat()

    market_filter_sql = (
        "시장구분 IN ('KOSPI', 'KOSDAQ')"
        if market_u == "ALL"
        else "시장구분 = ?"
    )
    index_files = [str(p) for p in get_index_pdf_paths(path, market_u)] if index_only else []
    use_index_filter = bool(index_files)

    params: list = [fetch_start_date, fetch_end_date]
    if market_u != "ALL":
        params.append(market_u)

    if use_index_filter:
        params.extend([index_files, fetch_start_date, fetch_end_date, eff_start, eff_end])
        index_cte_sql = """
        idx_raw AS (
            SELECT CAST(기준일 AS DATE) AS dt, LPAD(CAST(종목코드 AS VARCHAR), 6, '0') AS code
            FROM read_parquet(?)
            WHERE CAST(기준일 AS DATE) BETWEEN ? AND ?
        ),
        idx_dates AS (
            SELECT DISTINCT dt FROM idx_raw
        ),
        week_ref_dt AS (
            SELECT w.yw, MAX(d.dt) AS ref_dt
            FROM (
                SELECT yw, MAX(week_end_dt) AS w_end
                FROM with_prev
                WHERE yw >= ? AND yw <= ?
                GROUP BY 1
            ) w
            JOIN idx_dates d ON d.dt <= w.w_end
            GROUP BY 1
        ),
        idx_members AS (
            SELECT DISTINCT wr.yw, r.code
            FROM week_ref_dt wr
            JOIN idx_raw r ON r.dt = wr.ref_dt
        ),
        """
        index_join_sql = "JOIN idx_members im ON wp.yw = im.yw AND wp.code = im.code"
    else:
        index_cte_sql = ""
        index_join_sql = ""

    params.extend([eff_start, eff_end, limit_n])

    query = f"""
        WITH weekly_close AS (
            SELECT
                strftime(날짜, '%G-W%V') AS yw,
                종목코드 AS code,
                arg_max(종목명, 날짜) AS name,
                arg_max(시장구분, 날짜) AS market,
                arg_max(종가, 날짜) AS close,
                MIN(날짜) AS week_start_dt,
                MAX(날짜) AS week_end_dt,
                SUM(CAST(종가 AS DOUBLE) * CAST(거래량 AS DOUBLE)) AS trading_value
            FROM stock_price
            WHERE 날짜 BETWEEN ? AND ?
              AND {market_filter_sql}
              AND 종가 > 0
            GROUP BY 1, 2
        ),
        with_prev AS (
            SELECT
                yw, code, name, market, close, week_start_dt, week_end_dt, trading_value,
                LAG(close) OVER (PARTITION BY code ORDER BY yw) AS prev_close
            FROM weekly_close
        ),
        {index_cte_sql}
        ranked AS (
            SELECT
                wp.yw, wp.code, wp.name, wp.market, wp.close, wp.prev_close,
                wp.week_start_dt::VARCHAR AS week_start_date,
                wp.week_end_dt::VARCHAR AS week_end_date,
                wp.trading_value,
                ROUND((wp.close - wp.prev_close) * 100.0 / wp.prev_close, 2) AS weekly_return,
                ROW_NUMBER() OVER (
                    PARTITION BY wp.yw
                    ORDER BY (wp.close - wp.prev_close) * 1.0 / wp.prev_close DESC, wp.trading_value DESC, wp.code ASC
                ) AS rk
            FROM with_prev wp
            {index_join_sql}
            WHERE wp.prev_close IS NOT NULL AND wp.prev_close > 0
              AND wp.yw >= ? AND wp.yw <= ?
        )
        SELECT
            yw, rk, code, name, market, weekly_return, close, prev_close,
            trading_value, week_start_date, week_end_date
        FROM ranked
        WHERE rk <= ?
        ORDER BY yw ASC, rk ASC
    """

    con = _connect_readonly(path)
    try:
        rows = con.execute(query, params).fetchall()
    except Exception as e:
        if _is_duckdb_lock_error(e):
            raise PriceDbLockedError("stock_price.duckdb가 갱신 중입니다. 잠시 후 다시 시도해 주세요.") from e
        raise
    finally:
        con.close()

    # 선택 기간 내 종목별 TOP N 진입 횟수 집계
    count_by_code: Counter[str] = Counter()
    by_week: dict[str, list] = defaultdict(list)
    week_dates: dict[str, Tuple[str, str]] = {}

    for row in rows:
        yw, rk, code, name, mkt, ret, close_v, prev_v, tval, ws, we = row
        count_by_code[code] += 1
        by_week[yw].append((rk, code, name, mkt, ret, close_v, prev_v, tval))
        if yw not in week_dates:
            week_dates[yw] = (ws, we)
        else:
            prev_ws, prev_we = week_dates[yw]
            week_dates[yw] = (min(prev_ws, ws), max(prev_we, we))

    weeks_out: List[WeeklyTop20WeekRankings] = []
    for yw in sorted(by_week.keys()):
        ws, we = week_dates[yw]
        items = [
            WeeklyTop20Item(
                rank=int(rk),
                code=str(code),
                name=str(name),
                market=str(mkt),
                weekly_return=float(ret),
                close=int(close_v),
                prev_close=int(prev_v),
                trading_value=float(tval or 0.0),
                top20_count=int(count_by_code[code]),
            )
            for (rk, code, name, mkt, ret, close_v, prev_v, tval) in by_week[yw]
        ]
        weeks_out.append(
            WeeklyTop20WeekRankings(
                year_week=yw,
                week_start_date=ws,
                week_end_date=we,
                rankings=items,
            )
        )

    return WeeklyTop20Response(
        market=market_u,
        start_week=eff_start,
        end_week=eff_end,
        limit=limit_n,
        index_only=index_only,
        weeks=weeks_out,
    )

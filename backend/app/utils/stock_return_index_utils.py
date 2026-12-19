"""
Top-N stock return overlay series filtered by market / sector / industry(WICS) / theme / theme2 / marcap.
Reuses `stock_heatmap_utils` (RS universe + DuckDB returns) and `wics_index_utils` (OHLC aggregation + benchmarks).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

import duckdb

from app.schemas import (
    StockReturnMetaItem,
    StockReturnsMetaResponse,
    StockReturnsTopResponse,
    WicsIndexOhlcPoint,
    WicsIndexSectorSeries,
)
from app.utils.stock_heatmap_utils import (
    PERIOD_TRADING_DAYS,
    PriceDbLockedError,
    _compute_custom_period_returns_cached,
    _is_duckdb_lock_error,
    get_base_frame,
    get_stock_price_db_path,
)
from app.utils.theme_index_utils import _query_price_min_max
from app.utils.wics_index_utils import (
    aggregate_closes_to_ohlc,
    load_market_benchmark_series,
)

VALID_MARKETS = ("ALL", "KOSPI", "KOSDAQ")


def get_stock_returns_meta() -> StockReturnsMetaResponse:
    """Return available filter values (sectors, industries, themes, themes2) and DB date bounds."""
    frame = get_base_frame()
    sectors: set[str] = set()
    industries: set[str] = set()
    themes: set[str] = set()
    themes2: set[str] = set()

    for row in frame.get("rows", []):
        if row.get("sector"):
            sectors.add(str(row["sector"]))
        if row.get("wics"):
            industries.add(str(row["wics"]))
        for t in row.get("themes") or []:
            if t:
                themes.add(str(t))
        for t2 in row.get("custom_themes") or []:
            if t2:
                themes2.add(str(t2))

    mn, mx = _query_price_min_max()
    return StockReturnsMetaResponse(
        sectors=sorted(sectors),
        industries=sorted(industries),
        themes=sorted(themes),
        themes2=sorted(themes2),
        min_date=mn,
        max_date=mx,
    )


def _resolve_period_dates(
    con: duckdb.DuckDBPyConnection,
    period: str,
    start_date: Optional[str],
    end_date: Optional[str],
) -> tuple[Optional[str], Optional[str]]:
    """Resolve effective (start_date, end_date) in trading days from sp.stock_price."""
    if period == "CUSTOM" or start_date:
        end_bound = end_date or datetime.now().strftime("%Y-%m-%d")
        row = con.execute(
            """
            SELECT
                (SELECT MAX(날짜)::VARCHAR FROM sp.stock_price WHERE 날짜 <= ?) AS eff_start,
                (SELECT MAX(날짜)::VARCHAR FROM sp.stock_price WHERE 날짜 <= ?) AS eff_end
            """,
            [start_date or end_bound, end_bound],
        ).fetchone()
        if not row or not row[0] or not row[1]:
            return None, None
        return str(row[0]), str(row[1])

    n_days = PERIOD_TRADING_DAYS.get(period, 21)
    rows = con.execute(
        """
        SELECT DISTINCT 날짜::VARCHAR AS d
        FROM sp.stock_price
        ORDER BY d DESC
        LIMIT ?
        """,
        [n_days + 1],
    ).fetchall()
    if not rows:
        return None, None
    eff_end = str(rows[0][0])
    eff_start = str(rows[-1][0])
    return eff_start, eff_end


def load_stock_returns_top(
    period: str = "1M",
    tf: str = "D",
    limit: int = 50,
    market: str = "ALL",
    sector: Optional[str] = None,
    industry: Optional[str] = None,
    theme: Optional[str] = None,
    theme2: Optional[str] = None,
    marcap_min: Optional[float] = None,
    marcap_max: Optional[float] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> StockReturnsTopResponse:
    """Filter RS stocks, pick top-N by period return, and return their OHLC series + benchmarks."""
    tf_u = (tf or "D").upper()
    if tf_u not in ("D", "W", "M"):
        tf_u = "D"
    market_u = (market or "ALL").upper()
    if market_u not in VALID_MARKETS:
        market_u = "ALL"

    eff_period = "CUSTOM" if (start_date or period == "CUSTOM") else period
    if eff_period != "CUSTOM" and eff_period not in PERIOD_TRADING_DAYS:
        eff_period = "1M"

    frame = get_base_frame()
    rows: List[Dict[str, Any]] = frame.get("rows", [])

    # 1. Attribute filters
    if market_u in ("KOSPI", "KOSDAQ"):
        rows = [r for r in rows if r.get("market_label") == market_u]
    if sector:
        rows = [r for r in rows if r.get("sector") == sector]
    if industry:
        rows = [r for r in rows if r.get("wics") == industry]
    if theme:
        rows = [r for r in rows if theme in (r.get("themes") or ())]
    if theme2:
        rows = [r for r in rows if theme2 in (r.get("custom_themes") or ())]
    if marcap_min is not None:
        rows = [r for r in rows if (r.get("marcap") or 0.0) >= marcap_min]
    if marcap_max is not None:
        rows = [r for r in rows if (r.get("marcap") or 0.0) <= marcap_max]

    total_filtered = len(rows)
    empty = StockReturnsTopResponse(
        tf=tf_u,
        period=eff_period,
        effective_start_date=None,
        effective_end_date=None,
        total_filtered=total_filtered,
        sectors=[],
        stock_meta={},
    )
    if not rows:
        return empty

    price_db = get_stock_price_db_path()
    if not price_db.is_file():
        return empty

    # 2. Period return per filtered stock
    custom_rets: Dict[str, Optional[float]] = {}
    eff_start_custom: Optional[str] = None
    eff_end_custom: Optional[str] = None
    if eff_period == "CUSTOM":
        as_of = frame.get("as_of_date") or datetime.now().strftime("%Y-%m-%d")
        req_start = start_date or as_of
        req_end = end_date or as_of
        price_mtime = price_db.stat().st_mtime
        eff_start_custom, eff_end_custom, custom_rets, _, _ = (
            _compute_custom_period_returns_cached(
                str(price_db), price_mtime, req_start, req_end
            )
        )

    scored: List[tuple[float, Dict[str, Any]]] = []
    for r in rows:
        ret = (
            custom_rets.get(r["code"])
            if eff_period == "CUSTOM"
            else (r.get("rets") or {}).get(eff_period)
        )
        if ret is None:
            continue
        scored.append((float(ret), r))

    if not scored:
        return empty

    scored.sort(key=lambda x: x[0], reverse=True)
    top_n = scored[: max(1, min(limit, 200))]

    # 3. Query daily closes for only the top-N codes
    top_codes = [r["code"] for _, r in top_n]
    escaped = str(price_db.resolve()).replace("'", "''")
    con = duckdb.connect(":memory:")
    try:
        try:
            con.execute(f"ATTACH '{escaped}' AS sp (READ_ONLY)")
        except Exception as exc:  # noqa: BLE001
            if _is_duckdb_lock_error(exc):
                raise PriceDbLockedError() from exc
            raise

        if eff_period == "CUSTOM" and eff_start_custom and eff_end_custom:
            eff_start, eff_end = eff_start_custom, eff_end_custom
        else:
            eff_start, eff_end = _resolve_period_dates(con, eff_period, start_date, end_date)

        if not eff_start or not eff_end:
            return empty

        con.execute("CREATE TEMP TABLE _top_codes (c VARCHAR)")
        con.executemany("INSERT INTO _top_codes VALUES (?)", [(c,) for c in top_codes])

        price_rows = con.execute(
            """
            SELECT p.종목코드 AS code, p.날짜::VARCHAR AS d, p.종가 AS close_price
            FROM sp.stock_price p
            JOIN _top_codes t ON p.종목코드 = t.c
            WHERE p.날짜 >= ? AND p.날짜 <= ?
            ORDER BY p.종목코드 ASC, p.날짜 ASC
            """,
            [eff_start, eff_end],
        ).fetchall()
    finally:
        con.close()

    by_code: Dict[str, List[tuple[str, float]]] = {}
    for code, d, close_p in price_rows:
        if close_p is None:
            continue
        by_code.setdefault(str(code), []).append((str(d), float(close_p)))

    sectors: List[WicsIndexSectorSeries] = []
    stock_meta: Dict[str, StockReturnMetaItem] = {}
    used_labels: set[str] = set()

    for ret_val, r in top_n:
        code = str(r["code"])
        series = by_code.get(code)
        if not series:
            continue
        pts = aggregate_closes_to_ohlc(series, tf_u)  # type: ignore[arg-type]
        if not pts:
            continue
        name = str(r.get("name") or code)
        label = name if name not in used_labels else f"{name} ({code})"
        used_labels.add(label)

        sectors.append(
            WicsIndexSectorSeries(
                WICS=label,
                points=[WicsIndexOhlcPoint(**p) for p in pts],
            )
        )
        stock_meta[label] = StockReturnMetaItem(
            code=code,
            name=name,
            market=str(r.get("market_label") or r.get("market") or ""),
            marcap=round(float(r.get("marcap") or 0.0), 1),
            sector=str(r.get("sector") or ""),
            industry=str(r.get("wics") or ""),
            period_return=round(ret_val, 2),
            rs=r.get("rs"),
        )

    sectors.extend(load_market_benchmark_series(eff_start, eff_end, tf_u))  # type: ignore[arg-type]

    return StockReturnsTopResponse(
        tf=tf_u,
        period=eff_period,
        effective_start_date=eff_start,
        effective_end_date=eff_end,
        total_filtered=total_filtered,
        sectors=sectors,
        stock_meta=stock_meta,
    )

"""
Compute daily/weekly/monthly EW and MC indices for RS `테마` (theme) and
custom `테마2` (theme2) groups from `stock_price.duckdb` + `get_base_frame()`.
"""

from __future__ import annotations

from typing import Literal, Optional

import duckdb
import numpy as np

from app.schemas import (
    WicsIndexAllResponse,
    WicsIndexMetaResponse,
    WicsIndexOhlcPoint,
    WicsIndexSectorSeries,
)
from app.utils.stock_heatmap_utils import get_base_frame, get_stock_price_db_path
from app.utils.wics_index_utils import (
    aggregate_closes_to_ohlc,
    default_lookback_start,
    load_market_benchmark_series,
)

ThemeGrouping = Literal["theme", "theme2"]


def _build_group_code_map(
    grouping: ThemeGrouping,
) -> tuple[dict[str, list[str]], dict[str, float]]:
    base = get_base_frame()
    key = "themes" if grouping == "theme" else "custom_themes"
    group_map: dict[str, list[str]] = {}
    marcap_map: dict[str, float] = {}
    for row in base.get("rows", []):
        code = str(row.get("code") or "").strip()
        if not code:
            continue
        marcap_map[code] = float(row.get("marcap") or 0.0)
        for name in row.get(key) or []:
            nm = str(name).strip()
            if nm:
                group_map.setdefault(nm, []).append(code)
    return group_map, marcap_map


def _query_price_min_max() -> tuple[Optional[str], Optional[str]]:
    price_db = get_stock_price_db_path()
    if not price_db.is_file():
        return None, None
    con = duckdb.connect(":memory:")
    try:
        escaped = str(price_db.resolve()).replace("'", "''")
        con.execute(f"ATTACH '{escaped}' AS sp (READ_ONLY)")
        row = con.execute(
            "SELECT MIN(날짜)::VARCHAR, MAX(날짜)::VARCHAR FROM sp.stock_price"
        ).fetchone()
        if not row:
            return None, None
        return (str(row[0]) if row[0] else None, str(row[1]) if row[1] else None)
    finally:
        con.close()


def load_theme_index_meta(grouping: ThemeGrouping) -> WicsIndexMetaResponse:
    group_map, _ = _build_group_code_map(grouping)
    mn, mx = _query_price_min_max()
    return WicsIndexMetaResponse(
        sectors=sorted(group_map.keys()),
        min_date=mn,
        max_date=mx,
    )


def load_theme_index_all(
    grouping: ThemeGrouping,
    start_date: Optional[str],
    end_date: Optional[str],
    tf: str,
    weight: str,
) -> Optional[WicsIndexAllResponse]:
    group_map, marcap_map = _build_group_code_map(grouping)
    empty = WicsIndexAllResponse(
        tf=tf, weight=weight, min_date=None, max_date=None, sectors=[]
    )
    if not group_map:
        return empty

    price_db = get_stock_price_db_path()
    if not price_db.is_file():
        return empty

    mn, mx = _query_price_min_max()
    if not mx:
        return empty

    eff_end = end_date or mx
    eff_start = start_date or default_lookback_start(eff_end, tf) or mn

    # Only query codes that belong to at least one group
    needed_codes = sorted({c for codes in group_map.values() for c in codes})
    if not needed_codes:
        return empty

    con = duckdb.connect(":memory:")
    try:
        escaped = str(price_db.resolve()).replace("'", "''")
        con.execute(f"ATTACH '{escaped}' AS sp (READ_ONLY)")
        con.execute("CREATE TEMP TABLE _codes (c VARCHAR)")
        con.executemany("INSERT INTO _codes VALUES (?)", [(c,) for c in needed_codes])

        clauses = ["p.종목코드 = _codes.c"]
        params: list[str] = []
        if eff_start:
            clauses.append("p.날짜 >= ?")
            params.append(eff_start)
        if eff_end:
            clauses.append("p.날짜 <= ?")
            params.append(eff_end)
        where_sql = " AND ".join(clauses)

        df = con.execute(
            f"""
            SELECT p.날짜::VARCHAR AS d, p.종목코드 AS c, p.종가 AS p
            FROM sp.stock_price p
            JOIN _codes ON {where_sql}
            ORDER BY d ASC
            """,
            params,
        ).df()
    finally:
        con.close()

    if df.empty:
        return empty

    piv = df.pivot_table(index="d", columns="c", values="p", aggfunc="last").sort_index()
    if piv.empty:
        return empty

    dates = [str(d) for d in piv.index]
    # Daily simple returns; ignore <= 0 prices
    vals = piv.to_numpy(dtype=np.float64, copy=False)
    prev_vals = np.roll(vals, 1, axis=0)
    prev_vals[0, :] = np.nan
    with np.errstate(divide="ignore", invalid="ignore"):
        rets = np.where((prev_vals > 0) & (vals > 0), vals / prev_vals - 1.0, np.nan)

    col_idx = {str(c): i for i, c in enumerate(piv.columns)}
    use_mc = weight == "MC"

    sectors: list[WicsIndexSectorSeries] = []
    for name in sorted(group_map.keys()):
        idxs = [col_idx[c] for c in group_map[name] if c in col_idx]
        if not idxs:
            continue
        sub_rets = rets[:, idxs]
        valid = np.isfinite(sub_rets)

        if use_mc:
            mc_weights = np.array(
                [max(marcap_map.get(str(piv.columns[i]), 0.0), 0.0) for i in idxs],
                dtype=np.float64,
            )
            w_mat = np.where(valid, mc_weights[None, :], 0.0)
            w_sum = w_mat.sum(axis=1)
            ret_clean = np.where(valid, sub_rets, 0.0)
            with np.errstate(divide="ignore", invalid="ignore"):
                daily_ret = np.where(w_sum > 0, (ret_clean * w_mat).sum(axis=1) / w_sum, 0.0)
        else:
            cnt = valid.sum(axis=1)
            ret_clean = np.where(valid, sub_rets, 0.0)
            with np.errstate(divide="ignore", invalid="ignore"):
                daily_ret = np.where(cnt > 0, ret_clean.sum(axis=1) / cnt, 0.0)

        daily_ret[0] = 0.0
        index_vals = 100.0 * np.cumprod(1.0 + daily_ret)
        raw_series = list(zip(dates, index_vals.tolist()))
        ohlc_pts = aggregate_closes_to_ohlc(raw_series, tf)  # type: ignore[arg-type]
        if not ohlc_pts:
            continue
        sectors.append(
            WicsIndexSectorSeries(
                WICS=name,
                points=[
                    WicsIndexOhlcPoint(
                        time=pt["time"],
                        open=round(pt["open"], 4),
                        high=round(pt["high"], 4),
                        low=round(pt["low"], 4),
                        close=round(pt["close"], 4),
                    )
                    for pt in ohlc_pts
                ],
            )
        )

    sectors.extend(load_market_benchmark_series(eff_start, eff_end, tf))  # type: ignore[arg-type]

    return WicsIndexAllResponse(
        tf=tf,
        weight=weight,
        min_date=dates[0] if dates else mn,
        max_date=dates[-1] if dates else mx,
        sectors=sectors,
    )

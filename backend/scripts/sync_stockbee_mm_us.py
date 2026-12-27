#!/usr/bin/env python3
"""Sync Stockbee US Market Monitor Google Sheets into ~/.cache/db/stockbee_mm_us.db.

Usage:
    backend/.venv/bin/python backend/scripts/sync_stockbee_mm_us.py          # all years (2014-2026)
    backend/.venv/bin/python backend/scripts/sync_stockbee_mm_us.py --year 2026
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sqlite3
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Optional

US_SHEET_ID = "1O6OhS7ciA8zwfycBfGPbP2fWJnR0pn2UUvFZVDP9jpE"

# Matches STOCKBEE_MM_US_YEAR_GIDS in StockbeeMmPanel.tsx
US_YEAR_GIDS: dict[int, int] = {
    2026: 1082103394,
    2025: 780188096,
    2024: 1146204629,
    2023: 632667710,
    2022: 1394777987,
    2021: 1981550515,
    2020: 2093835319,
    2019: 1089581064,
    2018: 280217788,
    2017: 1391207759,
    2016: 233732777,
    2015: 0,
    2014: 1622090416,
}

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS stockbee_mm_us (
    date TEXT PRIMARY KEY,
    bo_up REAL,
    bo_dn REAL,
    five_d_r REAL,
    ten_d_r REAL,
    q_up_25p REAL,
    q_dn_25p REAL,
    m_up_25p REAL,
    m_dn_25p REAL,
    m_up_50p REAL,
    m_dn_50p REAL,
    d34_up_13p REAL,
    d34_dn_13p REAL,
    stock_count REAL,
    t2108 REAL,
    sp500 REAL
);
"""


def get_db_path() -> Path:
    override = os.environ.get("STOCKBEE_MM_US_DB_PATH")
    if override:
        return Path(override).expanduser().resolve()
    return Path.home() / ".cache" / "db" / "stockbee_mm_us.db"


def _parse_date(raw: str) -> Optional[str]:
    s = (raw or "").strip()
    if not s:
        return None
    for fmt in ("%m/%d/%Y", "%m/%d/%y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def _parse_float(raw: str) -> Optional[float]:
    s = (raw or "").strip().replace(",", "").replace("%", "")
    if not s or s in {"-", "N/A", "#DIV/0!", "#N/A", "#VALUE!"}:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def fetch_year_rows(year: int, gid: int, timeout: int = 30) -> list[tuple]:
    url = (
        f"https://docs.google.com/spreadsheets/d/{US_SHEET_ID}"
        f"/export?format=csv&gid={gid}"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "mtt-trend-stockbee-sync/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        text = resp.read().decode("utf-8", errors="replace")

    rows: list[tuple] = []
    reader = csv.reader(io.StringIO(text))
    for cols in reader:
        if len(cols) < 15:
            continue
        iso_date = _parse_date(cols[0])
        if iso_date is None:
            continue
        # Ensure year matches sheet tab? Some older sheets might include a boundary row; keep valid dates.
        padded = cols + [""] * (16 - len(cols))
        values = tuple(_parse_float(padded[i]) for i in range(1, 16))
        if all(v is None for v in values):
            continue
        rows.append((iso_date, *values))
    return rows


def sync(years: list[int], db_path: Path) -> int:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    total = 0
    try:
        conn.execute(SCHEMA_SQL)
        for year in years:
            gid = US_YEAR_GIDS.get(year)
            if gid is None:
                print(f"[skip] {year}: unknown gid")
                continue
            rows = fetch_year_rows(year, gid)
            conn.executemany(
                """
                INSERT OR REPLACE INTO stockbee_mm_us (
                    date, bo_up, bo_dn, five_d_r, ten_d_r,
                    q_up_25p, q_dn_25p, m_up_25p, m_dn_25p,
                    m_up_50p, m_dn_50p, d34_up_13p, d34_dn_13p,
                    stock_count, t2108, sp500
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
            conn.commit()
            total += len(rows)
            print(f"[ok] {year} (gid={gid}): {len(rows)} rows")
    finally:
        conn.close()
    return total


def _load_env_file(env_path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not env_path.exists():
        return values
    for line in env_path.read_text(encoding="utf-8", errors="replace").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        values[k.strip()] = v.strip().strip('"').strip("'")
    return values


def send_telegram_alert(message: str, timeout: int = 15) -> bool:
    env = _load_env_file(Path.home() / ".env")
    token = os.getenv("API_TOKEN_SIGNAL") or env.get("API_TOKEN_SIGNAL") or os.getenv("API_TOKEN") or env.get("API_TOKEN")
    raw_chat_ids = os.getenv("CHAT_ID") or env.get("CHAT_ID") or "[]"
    if not token:
        print("[warn] Telegram token not found (API_TOKEN_SIGNAL / API_TOKEN)")
        return False
    try:
        chat_ids = json.loads(raw_chat_ids)
        if not isinstance(chat_ids, list):
            chat_ids = [str(chat_ids)]
    except json.JSONDecodeError:
        chat_ids = [raw_chat_ids] if raw_chat_ids else []
    if not chat_ids:
        print("[warn] Telegram CHAT_ID not configured")
        return False

    sent = False
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    for cid in chat_ids:
        payload = urllib.parse.urlencode({"chat_id": str(cid), "text": message}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                if resp.status == 200:
                    sent = True
        except Exception as e:
            print(f"[warn] Telegram send failed ({cid}): {e}")
    return sent


def check_and_alert_t2108(db_path: Path, threshold: float = 20.0, sma_window: int = 150, force: bool = False) -> bool:
    if not db_path.exists():
        return False
    conn = sqlite3.connect(str(db_path))
    try:
        row = conn.execute(
            """
            SELECT date, t2108, sp500
            FROM stockbee_mm_us
            WHERE t2108 IS NOT NULL
            ORDER BY date DESC
            LIMIT 1
            """
        ).fetchone()
        if not row:
            return False
        date_str, t2108, sp500 = row
        closes = [
            r[0]
            for r in conn.execute(
                """
                SELECT sp500
                FROM stockbee_mm_us
                WHERE sp500 IS NOT NULL AND date <= ?
                ORDER BY date DESC
                LIMIT ?
                """,
                (date_str, sma_window),
            ).fetchall()
        ]
    finally:
        conn.close()

    if len(closes) < sma_window or sp500 is None:
        print(f"[alert] {date_str} insufficient S&P500 history ({len(closes)}/{sma_window}), skip")
        return False

    sma150 = sum(closes) / len(closes)
    if t2108 > threshold or sp500 >= sma150:
        print(
            f"[alert] {date_str} T2108={t2108:.2f}% (<= {threshold:.0f}%), "
            f"S&P500={sp500:,.2f} vs SMA{sma_window}={sma150:,.2f}, skip"
        )
        return False

    state_file = db_path.parent / ".stockbee_t2108_alerted_date"
    if not force and state_file.exists():
        if state_file.read_text(encoding="utf-8").strip() == date_str:
            print(f"[alert] {date_str} already alerted, skip")
            return False

    msg = (
        f"🚨 [401K 매수 시그널] 미국 T2108 ≤ {threshold:.0f} & S&P500 < SMA{sma_window}\n"
        f"• 날짜: {date_str}\n"
        f"• T2108: {t2108:.2f}%\n"
        f"• S&P 500: {sp500:,.2f} (SMA{sma_window}: {sma150:,.2f})"
    )
    ok = send_telegram_alert(msg)
    if ok:
        state_file.write_text(date_str, encoding="utf-8")
        print(f"[alert] Telegram sent for {date_str} (T2108={t2108:.2f}%, S&P500={sp500:,.2f} < SMA{sma_window}={sma150:,.2f})")
    return ok


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Stockbee US Market Monitor to SQLite.")
    parser.add_argument("--year", type=int, help="Sync only a single year (default: all years).")
    parser.add_argument("--db", type=Path, help="Override output SQLite DB path.")
    parser.add_argument("--no-alert", action="store_true", help="Disable Telegram T2108 <= 20 alert.")
    parser.add_argument("--force-alert", action="store_true", help="Ignore last alerted date dedupe.")
    args = parser.parse_args()

    db_path = args.db.expanduser().resolve() if args.db else get_db_path()
    years = [args.year] if args.year else sorted(US_YEAR_GIDS.keys(), reverse=True)
    try:
        total = sync(years, db_path)
        print(f"Done: {total} rows upserted into {db_path}")
        if not args.no_alert:
            check_and_alert_t2108(db_path, threshold=20.0, force=args.force_alert)
    except Exception as e:
        print(f"[error] Sync failed: {type(e).__name__}: {e}")
        if not args.no_alert:
            send_telegram_alert(
                f"❌ [Stockbee MM US 갱신 실패]\n"
                f"• 대상 연도: {', '.join(map(str, years))}\n"
                f"• 오류: {type(e).__name__}: {e}"
            )
        raise


if __name__ == "__main__":
    main()

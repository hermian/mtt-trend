"""
AVWAP 관심종목(노선별 그룹) 저장 및 조회.
기존 mtt-trend 사용자 DB(~/.cache/db/user_anchors.db)를 재사용하여
screener(watchlist.db)와 분리된 국장/미장 혼합 그룹을 관리한다.
"""

from contextlib import closing
from datetime import datetime, timezone
import logging
import os
from pathlib import Path
import sqlite3
from typing import Dict, List, Set, Tuple

from app.schemas import AvwapWatchGroup, AvwapWatchItem
from app.utils.custom_anchor_utils import _get_user_anchors_db_path

logger = logging.getLogger(__name__)

# (group_name, [(code, name, country, asset_type), ...])
DEFAULT_SUBWAY_GROUPS: List[Tuple[str, List[Tuple[str, str, str, str]]]] = [
    ("1호선 반도체", [
        ("005930", "삼성전자", "kr", "stock"),
        ("000660", "SK하이닉스", "kr", "stock"),
        ("MU", "마이크론 테크놀로지", "us", "stock"),
        ("042700", "한미반도체", "kr", "stock"),
        ("ASML", "ASML 홀딩", "us", "stock"),
        ("TER", "테라다인", "us", "stock"),
        ("NVDA", "엔비디아", "us", "stock"),
        ("AVGO", "브로드컴", "us", "stock"),
        ("AMD", "AMD", "us", "stock"),
        ("TSM", "TSMC", "us", "stock"),
        ("ASX", "ASE 테크놀로지 홀딩", "us", "stock"),
        ("011070", "LG이노텍", "kr", "stock"),
        ("SKHY", "SK하이닉스(ADR)", "us", "stock"),
    ]),
    ("2호선 AI", [
        ("NVDA", "엔비디아", "us", "stock"),
        ("AVGO", "브로드컴", "us", "stock"),
        ("AMD", "AMD", "us", "stock"),
        ("MSFT", "마이크로소프트", "us", "stock"),
        ("PLTR", "팔란티어 테크놀로지스", "us", "stock"),
        ("VRT", "버티브 홀딩스", "us", "stock"),
        ("GOOGL", "알파벳(구글)", "us", "stock"),
        ("ANT", "앤트로픽", "us", "stock"),
        ("SPCX", "스페이스X", "us", "stock"),
        ("MRVL", "마블 테크놀로지", "us", "stock"),
        ("CRDO", "크레도 테크놀로지 그룹", "us", "stock"),
        ("CLS", "셀레스티카", "us", "stock"),
        ("DELL", "델 테크놀로지스", "us", "stock"),
        ("ALAB", "아스테라 랩스", "us", "stock"),
        ("ANET", "아리스타 네트웍스", "us", "stock"),
    ]),
    ("3호선 전력", [
        ("298040", "효성중공업", "kr", "stock"),
        ("267260", "HD현대일렉트릭", "kr", "stock"),
        ("010120", "LS ELECTRIC", "kr", "stock"),
        ("103590", "일진전기", "kr", "stock"),
        ("062040", "산일전기", "kr", "stock"),
        ("PWR", "콴타 서비스", "us", "stock"),
        ("GEV", "GE 버노바", "us", "stock"),
        ("ETN", "이턴 코퍼레이션", "us", "stock"),
        ("VRT", "버티브 홀딩스", "us", "stock"),
        ("BE", "블룸 에너지", "us", "stock"),
        ("FIX", "컴포트 시스템스 USA", "us", "stock"),
        ("034020", "두산에너빌리티", "kr", "stock"),
        ("CEG", "콘스텔레이션 에너지", "us", "stock"),
    ]),
    ("4호선 원전", [
        ("SMR", "뉴스케일 파워", "us", "stock"),
        ("OKLO", "오클로", "us", "stock"),
        ("LEU", "센트러스 에너지", "us", "stock"),
        ("CCJ", "카메코", "us", "stock"),
        ("052690", "한전기술", "kr", "stock"),
        ("000720", "현대건설", "kr", "stock"),
        ("034020", "두산에너빌리티", "kr", "stock"),
        ("CEG", "콘스텔레이션 에너지", "us", "stock"),
        ("BWXT", "BWX 테크놀로지스", "us", "stock"),
    ]),
    ("5호선 로봇", [
        ("TSLA", "테슬라", "us", "stock"),
        ("005380", "현대자동차", "kr", "stock"),
        ("277810", "레인보우로보틱스", "kr", "stock"),
        ("6954", "화낙", "jp", "stock"),
        ("454910", "두산로보틱스", "kr", "stock"),
        ("108490", "로보티즈", "kr", "stock"),
        ("TER", "테라다인", "us", "stock"),
        ("NVDA", "엔비디아", "us", "stock"),
    ]),
    ("6호선 방산", [
        ("CW", "커티스라이트", "us", "stock"),
        ("LMT", "록히드마틴", "us", "stock"),
        ("BWXT", "BWX 테크놀로지스", "us", "stock"),
        ("327260", "RF머트리얼즈", "kr", "stock"),
        ("012450", "한화에어로스페이스", "kr", "stock"),
        ("047810", "한국항공우주", "kr", "stock"),
        ("272210", "한화시스템", "kr", "stock"),
        ("079550", "LIG D&A (구 LIG넥스원)", "kr", "stock"),
        ("064350", "현대로템", "kr", "stock"),
        ("042660", "한화오션", "kr", "stock"),
        ("329180", "HD현대중공업", "kr", "stock"),
    ]),
    ("7호선 조선", [
        ("010140", "삼성중공업", "kr", "stock"),
        ("009540", "HD한국조선해양", "kr", "stock"),
        ("042660", "한화오션", "kr", "stock"),
        ("329180", "HD현대중공업", "kr", "stock"),
        ("082740", "한화엔진", "kr", "stock"),
        ("443060", "HD현대마린솔루션", "kr", "stock"),
    ]),
    ("8호선 우주항공", [
        ("099320", "셋트렉아이", "kr", "stock"),
        ("RKLB", "로켓 랩", "us", "stock"),
        ("PL", "플래닛 랩스", "us", "stock"),
        ("MDA", "MDA 스페이스", "us", "stock"),
        ("186A", "아스트로스케일 홀딩스", "jp", "stock"),
        ("HWM", "하우멧 에어로스페이스", "us", "stock"),
        ("SPCX", "스페이스X", "us", "stock"),
        ("189300", "인텔리안테크", "kr", "stock"),
        ("ASTS", "AST 스페이스모바일", "us", "stock"),
        ("012450", "한화에어로스페이스", "kr", "stock"),
        ("047810", "한국항공우주", "kr", "stock"),
        ("272210", "한화시스템", "kr", "stock"),
    ]),
    ("9호선 6G·차세대 통신", [
        ("ERIC", "에릭슨", "us", "stock"),
        ("NOK", "노키아", "us", "stock"),
        ("QCOM", "퀄컴", "us", "stock"),
        ("032500", "케이엠더블유", "kr", "stock"),
        ("073490", "LIG아큐버 (구 이노와이어리스)", "kr", "stock"),
        ("MTSI", "마콤 테크놀로지 솔루션스", "us", "stock"),
        ("GLW", "코닝", "us", "stock"),
        ("CIEN", "시에나", "us", "stock"),
        ("MRVL", "마블 테크놀로지", "us", "stock"),
        ("SPCX", "스페이스X", "us", "stock"),
        ("189300", "인텔리안테크", "kr", "stock"),
        ("ASTS", "AST 스페이스모바일", "us", "stock"),
        ("327260", "RF머트리얼즈", "kr", "stock"),
    ]),
]

_SCHEMA = """
CREATE TABLE IF NOT EXISTS avwap_watch_groups (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS avwap_watch_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id   INTEGER NOT NULL REFERENCES avwap_watch_groups(id) ON DELETE CASCADE,
    code       TEXT NOT NULL,
    name       TEXT NOT NULL,
    country    TEXT NOT NULL DEFAULT 'kr',
    asset_type TEXT NOT NULL DEFAULT 'stock',
    sort_order INTEGER NOT NULL DEFAULT 0,
    UNIQUE(group_id, code)
);
"""


def _init_and_seed() -> Path:
    db_path = _get_user_anchors_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(db_path)) as conn:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.executescript(_SCHEMA)
        count = conn.execute("SELECT COUNT(*) FROM avwap_watch_groups").fetchone()[0]
        if count == 0:
            now = datetime.now(timezone.utc).isoformat()
            with conn:
                for g_idx, (g_name, items) in enumerate(DEFAULT_SUBWAY_GROUPS):
                    cur = conn.execute(
                        "INSERT INTO avwap_watch_groups (name, sort_order, created_at) VALUES (?, ?, ?)",
                        (g_name, g_idx, now),
                    )
                    gid = int(cur.lastrowid or 0)
                    conn.executemany(
                        """INSERT OR IGNORE INTO avwap_watch_items
                           (group_id, code, name, country, asset_type, sort_order)
                           VALUES (?, ?, ?, ?, ?, ?)""",
                        [
                            (gid, code, name, country, asset_type, i_idx)
                            for i_idx, (code, name, country, asset_type) in enumerate(items)
                        ],
                    )
    return db_path


def _load_supported_codes() -> Tuple[Set[str], Set[str]]:
    db_dir = Path.home() / ".cache" / "db"
    kr_codes: Set[str] = set()
    us_codes: Set[str] = set()

    kr_master = Path(os.environ.get("STOCK_MASTER_DB_PATH") or (db_dir / "stock_master.db"))
    if kr_master.exists():
        try:
            with closing(sqlite3.connect(f"file:{kr_master.resolve()}?mode=ro", uri=True)) as conn:
                kr_codes = {
                    str(r[0]).zfill(6)
                    for r in conn.execute("SELECT 종목코드 FROM stock_master").fetchall()
                }
        except Exception as exc:
            logger.warning("Failed to load KR master codes: %s", exc)

    us_price = Path(os.environ.get("STOCK_US_PRICE_DB_PATH") or (db_dir / "stock_us_price.db"))
    if us_price.exists():
        try:
            with closing(sqlite3.connect(f"file:{us_price.resolve()}?mode=ro", uri=True)) as conn:
                us_codes = {
                    str(r[0]).upper()
                    for r in conn.execute("SELECT DISTINCT Code FROM stock_us_price").fetchall()
                }
        except Exception as exc:
            logger.warning("Failed to load US price codes: %s", exc)

    return kr_codes, us_codes


def get_avwap_watchlist_groups() -> List[AvwapWatchGroup]:
    db_path = _init_and_seed()
    kr_codes, us_codes = _load_supported_codes()
    has_kr_db = bool(kr_codes)
    has_us_db = bool(us_codes)

    with closing(sqlite3.connect(db_path)) as conn:
        conn.row_factory = sqlite3.Row
        groups = conn.execute(
            "SELECT id, name FROM avwap_watch_groups ORDER BY sort_order, id"
        ).fetchall()
        rows = conn.execute(
            """SELECT group_id, code, name, country, asset_type
               FROM avwap_watch_items
               ORDER BY group_id, sort_order, id"""
        ).fetchall()

    by_group: Dict[int, List[AvwapWatchItem]] = {}
    for r in rows:
        code = str(r["code"])
        country = str(r["country"])
        if country == "kr":
            supported = (code.zfill(6) in kr_codes) if has_kr_db else True
        elif country == "us":
            supported = (code.upper() in us_codes) if has_us_db else True
        else:
            supported = False
        by_group.setdefault(int(r["group_id"]), []).append(
            AvwapWatchItem(
                code=code,
                name=str(r["name"]),
                country=country,
                asset_type=str(r["asset_type"]),
                supported=supported,
            )
        )

    return [
        AvwapWatchGroup(
            id=int(g["id"]),
            name=str(g["name"]),
            items=by_group.get(int(g["id"]), []),
        )
        for g in groups
    ]

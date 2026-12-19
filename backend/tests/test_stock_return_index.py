"""Unit tests for stock_return_index_utils (Top-N stock return overlay)."""

from pathlib import Path
from unittest.mock import patch

import duckdb
import pytest

from app.utils import stock_return_index_utils as sri


def _create_test_price_db(db_path: Path) -> None:
    con = duckdb.connect(str(db_path))
    con.execute(
        """
        CREATE TABLE stock_price (
            종목코드 VARCHAR,
            날짜 DATE,
            종가 DOUBLE,
            거래량 BIGINT
        )
        """
    )
    rows = [
        # 000001: +50% (100 -> 150), KOSPI, IT, 반도체, AI, 내테마, 5000억
        ("000001", "2026-01-02", 100.0, 1000),
        ("000001", "2026-01-05", 120.0, 1000),
        ("000001", "2026-01-09", 150.0, 1000),
        # 000002: +100% (100 -> 200), KOSDAQ, IT, 소프트웨어, AI, 내테마, 1500억
        ("000002", "2026-01-02", 100.0, 1000),
        ("000002", "2026-01-05", 140.0, 1000),
        ("000002", "2026-01-09", 200.0, 1000),
        # 000003: +10% (100 -> 110), KOSPI, 헬스케어, 제약, 바이오, 기타테마, 12000억
        ("000003", "2026-01-02", 100.0, 1000),
        ("000003", "2026-01-05", 105.0, 1000),
        ("000003", "2026-01-09", 110.0, 1000),
    ]
    con.executemany("INSERT INTO stock_price VALUES (?, ?, ?, ?)", rows)
    con.close()


SAMPLE_FRAME = {
    "as_of_date": "2026-01-09",
    "rows": [
        {
            "code": "000001",
            "name": "알파전자",
            "market": "KOSPI",
            "market_label": "KOSPI",
            "sector": "IT",
            "wics": "반도체",
            "themes": ["AI", "반도체장비"],
            "custom_themes": ["내테마"],
            "marcap": 5000.0,
            "rs": 92,
            "rets": {"1D": 5.0, "5D": 50.0, "1M": 50.0},
        },
        {
            "code": "000002",
            "name": "베타소프트",
            "market": "KQ",
            "market_label": "KOSDAQ",
            "sector": "IT",
            "wics": "소프트웨어",
            "themes": ["AI"],
            "custom_themes": ["내테마"],
            "marcap": 1500.0,
            "rs": 98,
            "rets": {"1D": 10.0, "5D": 100.0, "1M": 100.0},
        },
        {
            "code": "000003",
            "name": "감마제약",
            "market": "KOSPI",
            "market_label": "KOSPI",
            "sector": "헬스케어",
            "wics": "제약",
            "themes": ["바이오"],
            "custom_themes": ["기타테마"],
            "marcap": 12000.0,
            "rs": 70,
            "rets": {"1D": 1.0, "5D": 10.0, "1M": 10.0},
        },
    ],
}


@pytest.fixture()
def test_price_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "stock_price.duckdb"
    _create_test_price_db(db_path)
    return db_path


def test_get_stock_returns_meta(test_price_db: Path):
    with (
        patch.object(sri, "get_base_frame", return_value=SAMPLE_FRAME),
        patch.object(sri, "_query_price_min_max", return_value=("2026-01-02", "2026-01-09")),
    ):
        meta = sri.get_stock_returns_meta()
        assert meta.sectors == ["IT", "헬스케어"]
        assert meta.industries == ["반도체", "소프트웨어", "제약"]
        assert meta.themes == ["AI", "바이오", "반도체장비"]
        assert meta.themes2 == ["기타테마", "내테마"]
        assert meta.min_date == "2026-01-02"
        assert meta.max_date == "2026-01-09"


def test_load_stock_returns_top_ordering_and_limit(test_price_db: Path):
    with (
        patch.object(sri, "get_base_frame", return_value=SAMPLE_FRAME),
        patch.object(sri, "get_stock_price_db_path", return_value=test_price_db),
        patch.object(sri, "load_market_benchmark_series", return_value=[]),
    ):
        res = sri.load_stock_returns_top(period="1M", limit=2)
        assert res.total_filtered == 3
        names = [s.WICS for s in res.sectors]
        assert names == ["베타소프트", "알파전자"]
        assert res.stock_meta["베타소프트"].code == "000002"
        assert res.stock_meta["베타소프트"].period_return == 100.0
        assert len(res.sectors[0].points) == 3


def test_load_stock_returns_filters(test_price_db: Path):
    with (
        patch.object(sri, "get_base_frame", return_value=SAMPLE_FRAME),
        patch.object(sri, "get_stock_price_db_path", return_value=test_price_db),
        patch.object(sri, "load_market_benchmark_series", return_value=[]),
    ):
        # Market filter
        kospi = sri.load_stock_returns_top(market="KOSPI")
        assert [s.WICS for s in kospi.sectors] == ["알파전자", "감마제약"]

        kosdaq = sri.load_stock_returns_top(market="KOSDAQ")
        assert [s.WICS for s in kosdaq.sectors] == ["베타소프트"]

        # Sector + marcap_min
        it_large = sri.load_stock_returns_top(sector="IT", marcap_min=3000)
        assert [s.WICS for s in it_large.sectors] == ["알파전자"]

        # Industry
        ind = sri.load_stock_returns_top(industry="제약")
        assert [s.WICS for s in ind.sectors] == ["감마제약"]

        # Theme & Theme2
        thm = sri.load_stock_returns_top(theme="AI")
        assert [s.WICS for s in thm.sectors] == ["베타소프트", "알파전자"]

        thm2 = sri.load_stock_returns_top(theme2="내테마", marcap_max=2000)
        assert [s.WICS for s in thm2.sectors] == ["베타소프트"]


def test_load_stock_returns_custom_date_range(test_price_db: Path):
    with (
        patch.object(sri, "get_base_frame", return_value=SAMPLE_FRAME),
        patch.object(sri, "get_stock_price_db_path", return_value=test_price_db),
        patch.object(sri, "load_market_benchmark_series", return_value=[]),
    ):
        res = sri.load_stock_returns_top(
            period="CUSTOM",
            start_date="2026-01-05",
            end_date="2026-01-09",
            tf="D",
        )
        assert res.period == "CUSTOM"
        assert res.effective_start_date == "2026-01-05"
        assert res.effective_end_date == "2026-01-09"
        # From 2026-01-05 to 2026-01-09:
        # 000002: 140->200 (+42.86%), 000001: 120->150 (+25%), 000003: 105->110 (+4.76%)
        assert [s.WICS for s in res.sectors] == ["베타소프트", "알파전자", "감마제약"]
        assert len(res.sectors[0].points) == 2

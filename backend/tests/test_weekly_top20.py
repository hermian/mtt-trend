"""주간 수익률 TOP 20 개별 종목 랭킹 유틸 및 API 테스트."""

from pathlib import Path
import duckdb
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routers import charts as charts_router
from app.utils.weekly_top20_utils import (
    compute_weekly_top20,
    get_available_weekly_top20_weeks,
)


def _create_sample_duckdb(path: Path) -> None:
    con = duckdb.connect(str(path))
    con.execute(
        """
        CREATE TABLE stock_price (
            날짜 DATE,
            종목코드 VARCHAR,
            종목명 VARCHAR,
            시장구분 VARCHAR,
            시가 BIGINT,
            고가 BIGINT,
            저가 BIGINT,
            종가 BIGINT,
            거래량 BIGINT
        )
        """
    )
    # 3주간(2026-W01, W02, W03) 데이터:
    # A(000001, KOSPI): W01=1000 -> W02=1500 (+50%) -> W03=1800 (+20%)  => W02 1위, W03 1위 (top20_count=2)
    # B(000002, KOSDAQ): W01=1000 -> W02=1200 (+20%) -> W03=1080 (-10%) => W02 2위, W03 2위 (top20_count=2)
    # C(000003, KONEX): 제외되어야 함
    rows = [
        ("2026-01-02", "000001", "알파전자", "KOSPI", 1000, 1000, 1000, 1000, 10000),
        ("2026-01-02", "000002", "베타바이오", "KOSDAQ", 1000, 1000, 1000, 1000, 10000),
        ("2026-01-02", "000003", "코넥스주", "KONEX", 1000, 1000, 1000, 1000, 10000),
        # W02
        ("2026-01-09", "000001", "알파전자", "KOSPI", 1100, 1500, 1100, 1500, 20000),
        ("2026-01-09", "000002", "베타바이오", "KOSDAQ", 1050, 1200, 1050, 1200, 15000),
        ("2026-01-09", "000003", "코넥스주", "KONEX", 1000, 3000, 1000, 3000, 10000),
        # W03
        ("2026-01-16", "000001", "알파전자", "KOSPI", 1500, 1800, 1500, 1800, 25000),
        ("2026-01-16", "000002", "베타바이오", "KOSDAQ", 1200, 1200, 1080, 1080, 12000),
    ]
    con.executemany("INSERT INTO stock_price VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
    con.close()


def test_compute_weekly_top20_counts_and_market_filter(tmp_path: Path):
    db_path = tmp_path / "stock_price.duckdb"
    _create_sample_duckdb(db_path)

    weeks = get_available_weekly_top20_weeks(db_path)
    assert weeks == ["2026-W02", "2026-W03"]

    # ALL 시장: limit=1 일 때 알파전자만 2주 모두 1위 (top20_count=2), 베타바이오는 제외
    res_top1 = compute_weekly_top20(limit=1, db_path=db_path)
    assert len(res_top1.weeks) == 2
    assert res_top1.weeks[0].rankings[0].code == "000001"
    assert res_top1.weeks[0].rankings[0].weekly_return == 50.0
    assert res_top1.weeks[0].rankings[0].top20_count == 2
    assert res_top1.weeks[1].rankings[0].code == "000001"
    assert res_top1.weeks[1].rankings[0].weekly_return == 20.0
    assert res_top1.weeks[1].rankings[0].top20_count == 2

    # ALL 시장 limit=20: KONEX는 제외, 알파/베타 모두 2회 진입
    res_all = compute_weekly_top20(limit=20, db_path=db_path)
    codes_w2 = [r.code for r in res_all.weeks[0].rankings]
    assert codes_w2 == ["000001", "000002"]
    assert all(r.top20_count == 2 for r in res_all.weeks[0].rankings)

    # KOSDAQ 필터
    res_kq = compute_weekly_top20(market="KOSDAQ", limit=20, db_path=db_path)
    assert len(res_kq.weeks) == 2
    assert [r.code for r in res_kq.weeks[0].rankings] == ["000002"]
    assert res_kq.weeks[0].rankings[0].weekly_return == 20.0


def test_weekly_top20_api_endpoints(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "stock_price.duckdb"
    _create_sample_duckdb(db_path)

    monkeypatch.setattr(charts_router, "get_stock_price_db_path", lambda: db_path)
    charts_router._WEEKLY_TOP20_WEEKS_CACHE.clear()
    charts_router._WEEKLY_TOP20_CACHE.clear()

    client = TestClient(app)
    r_weeks = client.get("/api/charts/weekly-top20/weeks")
    assert r_weeks.status_code == 200
    assert r_weeks.json() == {"weeks": ["2026-W02", "2026-W03"]}

    r_data = client.get("/api/charts/weekly-top20?market=ALL&limit=20")
    assert r_data.status_code == 200
    body = r_data.json()
    assert body["start_week"] == "2026-W02"
    assert body["end_week"] == "2026-W03"
    assert len(body["weeks"]) == 2
    assert body["weeks"][0]["rankings"][0]["name"] == "알파전자"
    assert body["weeks"][0]["rankings"][0]["top20_count"] == 2

    # 잘못된 market 파라미터 -> 422
    r_bad = client.get("/api/charts/weekly-top20?market=KONEX")
    assert r_bad.status_code == 422


def test_weekly_top20_index_only_filter(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "stock_price.duckdb"
    _create_sample_duckdb(db_path)

    # 000001(KOSPI)만 K200 편입, 000002(KOSDAQ)는 KQ150 미편입인 parquet 생성
    con = duckdb.connect()
    con.execute(
        f"""
        COPY (
            SELECT TIMESTAMP '2026-01-09 00:00:00' AS 기준일, '000001' AS 종목코드
            UNION ALL
            SELECT TIMESTAMP '2026-01-16 00:00:00' AS 기준일, '000001' AS 종목코드
        ) TO '{tmp_path / "kospi200_pdf.parquet"}' (FORMAT PARQUET)
        """
    )
    con.execute(
        f"""
        COPY (
            SELECT TIMESTAMP '2026-01-09 00:00:00' AS 기준일, '999999' AS 종목코드
            UNION ALL
            SELECT TIMESTAMP '2026-01-16 00:00:00' AS 기준일, '999999' AS 종목코드
        ) TO '{tmp_path / "kosdaq150_pdf.parquet"}' (FORMAT PARQUET)
        """
    )
    con.close()

    # 기본값(index_only=True): 000001만 포함, 000002 제외
    res_on = compute_weekly_top20(limit=20, db_path=db_path)
    assert res_on.index_only is True
    assert [r.code for r in res_on.weeks[0].rankings] == ["000001"]
    assert [r.code for r in res_on.weeks[1].rankings] == ["000001"]

    # index_only=False: 000001, 000002 모두 포함
    res_off = compute_weekly_top20(limit=20, index_only=False, db_path=db_path)
    assert res_off.index_only is False
    assert [r.code for r in res_off.weeks[0].rankings] == ["000001", "000002"]

    # API 기본값 ON vs index_only=false 검증
    monkeypatch.setattr(charts_router, "get_stock_price_db_path", lambda: db_path)
    charts_router._WEEKLY_TOP20_CACHE.clear()
    client = TestClient(app)

    r_default = client.get("/api/charts/weekly-top20?market=ALL&limit=20")
    assert r_default.status_code == 200
    assert r_default.json()["index_only"] is True
    assert [r["code"] for r in r_default.json()["weeks"][0]["rankings"]] == ["000001"]

    r_off = client.get("/api/charts/weekly-top20?market=ALL&limit=20&index_only=false")
    assert r_off.status_code == 200
    assert r_off.json()["index_only"] is False
    assert [r["code"] for r in r_off.json()["weeks"][0]["rankings"]] == ["000001", "000002"]

import os

from fastapi.testclient import TestClient

from app.main import app
from app.utils.avwap_watchlist_utils import (
    DEFAULT_SUBWAY_GROUPS,
    get_avwap_watchlist_groups,
)


def test_default_subway_groups_counts():
    assert len(DEFAULT_SUBWAY_GROUPS) == 9
    total_rows = sum(len(items) for _, items in DEFAULT_SUBWAY_GROUPS)
    unique_codes = {code for _, items in DEFAULT_SUBWAY_GROUPS for code, *_ in items}
    assert total_rows == 100
    assert len(unique_codes) == 80


def test_avwap_watchlist_seed_and_endpoint(tmp_path, monkeypatch):
    monkeypatch.setenv("MTT_USER_ANCHORS_DB_PATH", str(tmp_path / "user_anchors.db"))

    # First call seeds DB; second call is idempotent
    groups1 = get_avwap_watchlist_groups()
    groups2 = get_avwap_watchlist_groups()

    assert len(groups1) == 9
    assert len(groups2) == 9
    assert sum(len(g.items) for g in groups1) == 100
    assert groups1[0].name == "1호선 반도체"
    assert groups1[0].items[0].code == "005930"
    assert groups1[-1].name == "9호선 6G·차세대 통신"

    # JP tickers are marked unsupported
    jp_items = [it for g in groups1 for it in g.items if it.country == "jp"]
    assert {it.code for it in jp_items} == {"6954", "186A"}
    assert all(not it.supported for it in jp_items)

    client = TestClient(app)
    resp = client.get("/api/stocks/avwap-watchlist")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 9
    assert data[0]["name"] == "1호선 반도체"

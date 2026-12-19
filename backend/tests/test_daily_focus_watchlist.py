import sqlite3
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_daily_focus_watchlist_add_check_and_duplicate(tmp_path, monkeypatch):
    db_file = tmp_path / "watchlist.db"
    monkeypatch.setenv("MTT_WATCHLIST_DB_PATH", str(db_file))

    # Initially not registered
    res0 = client.get("/api/stocks/watchlist/daily-focus", params={"code": "005930"})
    assert res0.status_code == 200
    assert res0.json() == {"code": "005930", "in_daily_focus": False}

    # Add stock with entry_price & atr14
    res1 = client.post(
        "/api/stocks/watchlist/daily-focus",
        json={"code": "005930", "name": "삼성전자", "entry_price": 72000, "atr14": 1500.4},
    )
    assert res1.status_code == 200
    assert res1.json() == {
        "added": True,
        "already_exists": False,
        "group_name": "Daily Focus",
        "code": "005930",
        "name": "삼성전자",
    }

    # Check status is now True
    res2 = client.get("/api/stocks/watchlist/daily-focus", params={"code": "005930"})
    assert res2.status_code == 200
    assert res2.json() == {"code": "005930", "in_daily_focus": True}

    # Duplicate add returns already_exists=True without error
    res3 = client.post(
        "/api/stocks/watchlist/daily-focus",
        json={"code": "005930", "name": "삼성전자"},
    )
    assert res3.status_code == 200
    assert res3.json()["added"] is False
    assert res3.json()["already_exists"] is True

    # Verify DB row directly (stop_price = round(72000 - 3 * 1500.4) = 67499)
    conn = sqlite3.connect(str(db_file))
    row = conn.execute(
        "SELECT code, name, status, entry_price, stop_price, atr14 FROM watch_items"
    ).fetchone()
    conn.close()
    assert row == ("005930", "삼성전자", "관찰", 72000.0, 67499.0, 1500.4)

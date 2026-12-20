import json
import logging
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any, List, Optional

from app.schemas import (
    ChartDrawingCreate,
    ChartDrawingPoint,
    ChartDrawingResponse,
    ChartDrawingUpdate,
)
from app.utils.custom_anchor_utils import (
    _get_user_anchors_db_path,
    get_target_aliases,
    normalize_anchor_date,
)

logger = logging.getLogger(__name__)

VALID_DRAWING_TYPES = {"hline", "trendline", "fib", "channel", "note", "long_pos", "measure"}


def _init_drawings_db() -> None:
    db_path = _get_user_anchors_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(db_path) as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS avwap_drawings (
                id TEXT PRIMARY KEY,
                market_or_symbol TEXT NOT NULL,
                drawing_type TEXT NOT NULL,
                points_json TEXT NOT NULL,
                text TEXT,
                collapsed INTEGER DEFAULT 0,
                color TEXT NOT NULL,
                line_width INTEGER DEFAULT 2,
                extend_right INTEGER DEFAULT 0,
                interval_mask TEXT DEFAULT 'ALL',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        """)
        conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_avwap_drawings_target
            ON avwap_drawings(market_or_symbol);
        """)
        conn.commit()


def _normalize_points(points: List[ChartDrawingPoint]) -> List[ChartDrawingPoint]:
    return [
        ChartDrawingPoint(time=normalize_anchor_date(p.time), price=float(p.price))
        for p in points
    ]


def _row_to_response(row: sqlite3.Row) -> ChartDrawingResponse:
    raw_pts = json.loads(row["points_json"] or "[]")
    pts = [ChartDrawingPoint(**p) for p in raw_pts]
    return ChartDrawingResponse(
        id=row["id"],
        market_or_symbol=row["market_or_symbol"],
        drawing_type=row["drawing_type"],
        points=pts,
        text=row["text"],
        collapsed=bool(row["collapsed"]),
        color=row["color"],
        line_width=int(row["line_width"] or 2),
        extend_right=bool(row["extend_right"]),
        interval_mask=row["interval_mask"] or "ALL",
        created_at=str(row["created_at"]) if row["created_at"] else None,
        updated_at=str(row["updated_at"]) if row["updated_at"] else None,
    )


def get_drawings(market_or_symbol: str) -> List[ChartDrawingResponse]:
    """Retrieve saved drawings for a target market/symbol (including aliases)."""
    _init_drawings_db()
    db_path = _get_user_anchors_db_path()
    aliases = get_target_aliases(market_or_symbol)
    placeholders = ",".join(["?"] * len(aliases))
    res: List[ChartDrawingResponse] = []
    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            f"SELECT * FROM avwap_drawings WHERE lower(market_or_symbol) IN ({placeholders}) "
            "ORDER BY created_at ASC",
            aliases,
        ).fetchall()
        for row in rows:
            res.append(_row_to_response(row))
    return res


def create_drawing(payload: ChartDrawingCreate) -> ChartDrawingResponse:
    """Create a new chart drawing or collapsible text note."""
    _init_drawings_db()
    db_path = _get_user_anchors_db_path()
    drawing_id = f"drw_{uuid.uuid4().hex[:12]}"
    now_iso = datetime.now(timezone.utc).isoformat()
    norm_pts = _normalize_points(payload.points)
    pts_json = json.dumps([p.model_dump() for p in norm_pts], ensure_ascii=False)
    target = payload.market_or_symbol.strip()

    with sqlite3.connect(db_path) as conn:
        conn.execute(
            """
            INSERT INTO avwap_drawings (
                id, market_or_symbol, drawing_type, points_json, text,
                collapsed, color, line_width, extend_right, interval_mask,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                drawing_id,
                target,
                payload.drawing_type,
                pts_json,
                payload.text,
                1 if payload.collapsed else 0,
                payload.color,
                payload.line_width,
                1 if payload.extend_right else 0,
                payload.interval_mask,
                now_iso,
                now_iso,
            ),
        )
        conn.commit()
        conn.row_factory = sqlite3.Row
        row = conn.execute("SELECT * FROM avwap_drawings WHERE id = ?", (drawing_id,)).fetchone()
        return _row_to_response(row)


def update_drawing(drawing_id: str, payload: ChartDrawingUpdate) -> Optional[ChartDrawingResponse]:
    """Update points, text, collapsed state, or style of an existing drawing."""
    _init_drawings_db()
    db_path = _get_user_anchors_db_path()
    updates: List[str] = []
    params: List[Any] = []

    if payload.points is not None:
        norm_pts = _normalize_points(payload.points)
        updates.append("points_json = ?")
        params.append(json.dumps([p.model_dump() for p in norm_pts], ensure_ascii=False))
    if payload.text is not None:
        updates.append("text = ?")
        params.append(payload.text)
    if payload.collapsed is not None:
        updates.append("collapsed = ?")
        params.append(1 if payload.collapsed else 0)
    if payload.color is not None:
        updates.append("color = ?")
        params.append(payload.color)
    if payload.line_width is not None:
        updates.append("line_width = ?")
        params.append(payload.line_width)
    if payload.extend_right is not None:
        updates.append("extend_right = ?")
        params.append(1 if payload.extend_right else 0)
    if payload.interval_mask is not None:
        updates.append("interval_mask = ?")
        params.append(payload.interval_mask)

    now_iso = datetime.now(timezone.utc).isoformat()
    updates.append("updated_at = ?")
    params.append(now_iso)
    params.append(drawing_id)

    with sqlite3.connect(db_path) as conn:
        conn.row_factory = sqlite3.Row
        cur = conn.execute(
            f"UPDATE avwap_drawings SET {', '.join(updates)} WHERE id = ?",
            params,
        )
        conn.commit()
        if cur.rowcount == 0:
            return None
        row = conn.execute("SELECT * FROM avwap_drawings WHERE id = ?", (drawing_id,)).fetchone()
        return _row_to_response(row) if row else None


def delete_drawing(drawing_id: str) -> bool:
    """Delete a drawing by ID."""
    _init_drawings_db()
    db_path = _get_user_anchors_db_path()
    with sqlite3.connect(db_path) as conn:
        cur = conn.execute("DELETE FROM avwap_drawings WHERE id = ?", (drawing_id,))
        conn.commit()
        return cur.rowcount > 0


def reset_drawings(market_or_symbol: str) -> int:
    """Delete all drawings for a target market/symbol (including aliases)."""
    _init_drawings_db()
    db_path = _get_user_anchors_db_path()
    aliases = get_target_aliases(market_or_symbol)
    placeholders = ",".join(["?"] * len(aliases))
    with sqlite3.connect(db_path) as conn:
        cur = conn.execute(
            f"DELETE FROM avwap_drawings WHERE lower(market_or_symbol) IN ({placeholders})",
            aliases,
        )
        conn.commit()
        return cur.rowcount

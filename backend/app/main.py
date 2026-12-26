"""
FastAPI application entry point for the 52-week high theme trend dashboard.

Startup:
    uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
"""

import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy.orm import Session

from app.database import create_tables, SessionLocal
from app.models import ThemeDaily
from app.routers import themes, stocks, sync, charts, etf, heatmap, top30
from app.file_watcher import create_file_watcher, set_watchdog_active


# 파일 감시자 및 초기화 태스크 전역 변수
_file_observer = None
_file_watcher_handler = None
_initial_sync_task = None
_charts_prewarm_task = None
_breadth_prewarm_task = None
_returns_prewarm_task = None


async def run_initial_sync_async(data_dir: Path, logger: logging.Logger) -> None:
    """
    서버 시작 시 초기 동기화를 백그라운드 스레드에서 비동기적으로 수행

    SPEC-MTT-010: 서버 시작 시 자동 동기화
    - REQ-MTT-010-01: data/ 폴더의 모든 HTML 파일을 스캔하여 미적재 파일을 자동으로 DB에 적재
    - REQ-MTT-010-02: 이미 DB에 적재된 파일(날짜 + data_source 기준)은 건너뛰고 로그 기록
    - REQ-MTT-010-03: 초기 동기화 완료 시 스캔한 파일 수, 적재된 파일 수, 건너뛴 파일 수, 에러 목록을 INFO 레벨로 로깅
    - REQ-MTT-010-05: 개별 파일 적재 중 에러 발생 시 에러 로깅 후 다음 파일 처리 계속
    - REQ-MTT-010-06: 초기 동기화 중 에러 발생해도 서버 시작 계속 (Graceful Degradation)

    Args:
        data_dir: 데이터 디렉토리 경로
        logger: 로거 인스턴스

    @MX:ANCHOR: 초기 동기화 비동기 함수
    @MX:REASON: lifespan 함수에서 비동기 백그라운드 태스크로 실행되어 서버 기동 속도를 지연시키지 않음
    """
    if not data_dir.exists() or not data_dir.is_dir():
        logger.warning(f"Data directory not found: {data_dir}")
        return

    try:
        from app.sync_service import sync_service
        db = SessionLocal()
        try:
            logger.info("Starting initial sync in background...")
            # sync_files는 CPU/IO-bound 동기 함수이므로 asyncio.to_thread를 사용하여 백그라운드 스레드에서 안전하게 실행
            result = await asyncio.to_thread(sync_service.sync_files, data_dir, db)
            if result:
                # REQ-MTT-010-03: 초기 동기화 완료 로그
                logger.info(
                    f"Initial sync completed: {result.files_processed} files processed, "
                    f"{result.files_skipped} skipped, {len(result.errors)} errors"
                )
                if result.errors:
                    logger.warning(f"Initial sync errors: {result.errors}")
        finally:
            db.close()
    except Exception as e:
        # REQ-MTT-010-06: 초기 동기화 실패해도 서버 시작 계속
        logger.error(f"Initial sync failed in background: {e}", exc_info=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    서버 수명 주기 관리

    - 시작 시: DB 테이블 생성 + 초기 동기화 + Watchdog 시작
    - 종료 시: Watchdog 정상 종료 (ACC-01 시나리오 1-3)

    SPEC-MTT-010: 서버 시작 시 자동 동기화
    - REQ-MTT-010-04: 초기 동기화 완료 후 Watchdog 파일 감시자 정상 시작
    """
    global _file_observer, _file_watcher_handler, _initial_sync_task

    import logging
    logger = logging.getLogger(__name__)

    # 데이터베이스 테이블 생성
    create_tables()

    # data 디렉토리 경로 확인
    data_dir = Path(__file__).resolve().parent.parent / "data"

    # 테스트 환경(pytest)인 경우 불필요한 백그라운드 동기화 및 Watchdog 감시자 구동을 건너뜁니다.
    # 이를 통해 테스트용 SQLite 임시 파일 DB 락 및 데드락 문제를 근본적으로 차단합니다.
    import sys
    if "pytest" in sys.modules:
        logger.info("Test environment (pytest) detected. Skipping initial sync and file watcher.")
        yield
        return

    # 초기 동기화 및 Watchdog 실행을 담당하는 백그라운드 코루틴
    # @MX:NOTE: 초기 동기화는 Watchdog 시작 전에 완료되어야 하므로 비동기 코루틴 내 선후 관계 유지
    # @MX:REASON: 서버 시작 시 기존 파일들을 먼저 백그라운드에서 적재한 후, 새로운 파일만 Watchdog가 감시해야 함
    async def run_initial_sync_and_start_watcher():
        global _file_observer, _file_watcher_handler
        
        # 1. 초기 동기화 비동기 실행 (REQ-MTT-010-01 ~ REQ-MTT-010-06)
        await run_initial_sync_async(data_dir, logger)
        
        # 2. Watchdog 파일 감시자 시작 (REQ-MTT-009-01, REQ-MTT-010-04)
        if data_dir.exists() and data_dir.is_dir():
            try:
                _file_observer, _file_watcher_handler = create_file_watcher(data_dir)
                set_watchdog_active(True, str(data_dir))
                logger.info("File watcher started successfully")
            except Exception as e:
                # Watchdog 시작 실패는 서버 시작을 막지 않음
                logger.error(f"Failed to start file watcher: {e}", exc_info=True)
                set_watchdog_active(False)
        else:
            set_watchdog_active(False)
            logger.warning(f"Data directory not found: {data_dir}")

    async def run_avwap_prewarm():
        """서버 시작 시 주요 지수 및 대표 종목의 AVWAP 데이터를 사전 웜업하여 사용자 첫 접속 시 0ms 체감 제공"""
        try:
            from app.utils.avwap_utils import load_avwap_chart_bytes
            targets = [
                ("kospi", "1D", None),
                ("kosdaq", "1D", None),
                ("sp500", "1D", None),
                ("sox", "1D", None),
                ("nasdaq100", "1D", None),
                ("kospi", "1D", "005930"),
            ]
            for m, inv, sym in targets:
                # need_raw=False: 캐시에는 gz 바이트만 남긴다. 프리웜 대상 6건의 raw 는
                # 엔트리당 ~3.3MB 인데, 브라우저는 항상 Accept-Encoding: gzip 을 보내므로
                # 실사용 경로가 없다(비압축 클라이언트만 요청 시 직렬화).
                await asyncio.to_thread(
                    load_avwap_chart_bytes,
                    market=m,
                    interval=inv,
                    symbol=sym,
                    need_raw=False,
                )
            logger.info("AVWAP startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"AVWAP startup pre-warm encountered non-fatal error: {e}")

    async def run_charts_prewarm():
        """서버 시작 시 주요 지수의 심층지표 데이터를 사전 웜업하여 사용자 첫 접속 시 0ms 체감 제공"""
        try:
            from app.utils.chart_utils import prewarm_charts_cache
            await asyncio.to_thread(prewarm_charts_cache)
            logger.info("Charts startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"Charts startup pre-warm encountered non-fatal error: {e}")

    async def run_trend_up_breadth_prewarm():
        """서버 시작 시 4대 유니버스의 Trend-up Breadth 데이터를 사전 웜업하여 사용자 첫 접속 시 0ms 체감 제공"""
        try:
            from app.utils.trend_up_breadth_utils import prewarm_trend_up_breadth_cache
            await asyncio.to_thread(prewarm_trend_up_breadth_cache)
            logger.info("Trend-up Breadth startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"Trend-up Breadth startup pre-warm encountered non-fatal error: {e}")

    async def run_returns_prewarm():
        """서버 시작 시 주요 종목의 수익률 비교 데이터를 사전 웜업하여 사용자 첫 접속 시 0ms 체감 제공"""
        try:
            from app.utils.returns_utils import prewarm_returns_cache
            await asyncio.to_thread(prewarm_returns_cache)
            logger.info("Returns comparison startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"Returns comparison startup pre-warm encountered non-fatal error: {e}")

    async def run_macro_prewarm():
        """서버 시작 시 매크로 지표 데이터를 사전 웜업하여 사용자 첫 접속 시 0ms 체감 제공"""
        try:
            from fastapi import Request
            from app.routers.charts import get_macro_chart_data
            req = Request(scope={"type": "http", "headers": [(b"accept-encoding", b"gzip")]})
            await asyncio.to_thread(get_macro_chart_data, req)
            logger.info("Macro startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"Macro startup pre-warm encountered non-fatal error: {e}")

    async def run_valuation_prewarm():
        """서버 시작 시 주요 지수의 Valuation 밴드 데이터를 사전 웜업하여 0ms 체감 제공"""
        try:
            from fastapi import Request
            from app.routers.charts import get_valuation_bands
            req = Request(scope={"type": "http", "headers": [(b"accept-encoding", b"gzip")]})
            for idx in ("kospi", "kosdaq"):
                for m in ("pbr", "per"):
                    await asyncio.to_thread(get_valuation_bands, req, index=idx, mode=m)
            logger.info("Valuation bands startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"Valuation bands startup pre-warm encountered non-fatal error: {e}")

    async def run_foreign_flow_prewarm():
        """서버 시작 시 외국인 현선물 데이터를 사전 웜업하여 0ms 체감 제공"""
        try:
            from fastapi import Request
            from app.routers.charts import get_foreign_flow_chart_data
            req = Request(scope={"type": "http", "headers": [(b"accept-encoding", b"gzip")]})
            for etf_val in (False, True):
                await asyncio.to_thread(get_foreign_flow_chart_data, req, etf=etf_val)
            logger.info("Foreign flow startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"Foreign flow startup pre-warm encountered non-fatal error: {e}")

    async def run_wics_ranking_prewarm():
        """서버 시작 시 WICS 월별/주별 랭킹 메타 및 기본 랭킹 데이터를 사전 웜업하여 0ms 체감 제공"""
        try:
            from fastapi import Request
            from app.routers.charts import get_wics_months, get_wics_weeks, get_wics_rankings
            await asyncio.to_thread(get_wics_months)
            await asyncio.to_thread(get_wics_weeks)
            req = Request(scope={"type": "http", "headers": [(b"accept-encoding", b"gzip")]})
            await asyncio.to_thread(get_wics_rankings, req)
            logger.info("WICS ranking startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"WICS ranking startup pre-warm encountered non-fatal error: {e}")

    async def run_stockbee_mm_prewarm():
        """서버 시작 시 Stockbee MM 기본 데이터(최근 1년)를 사전 웜업하여 0ms 체감 제공"""
        try:
            from fastapi import Request
            from app.routers.charts import get_stockbee_mm_data
            req = Request(scope={"type": "http", "headers": [(b"accept-encoding", b"gzip")]})
            await asyncio.to_thread(get_stockbee_mm_data, req)
            logger.info("Stockbee MM startup pre-warm completed successfully.")
        except Exception as e:
            logger.warning(f"Stockbee MM startup pre-warm encountered non-fatal error: {e}")

    # 백그라운드 비동기 태스크로 즉시 기동하여 Uvicorn 서버가 즉시 응답 가능하게 처리
    _initial_sync_task = asyncio.create_task(run_initial_sync_and_start_watcher())
    _prewarm_task = asyncio.create_task(run_avwap_prewarm())
    _charts_prewarm_task = asyncio.create_task(run_charts_prewarm())
    _breadth_prewarm_task = asyncio.create_task(run_trend_up_breadth_prewarm())
    _returns_prewarm_task = asyncio.create_task(run_returns_prewarm())
    _macro_prewarm_task = asyncio.create_task(run_macro_prewarm())
    _valuation_prewarm_task = asyncio.create_task(run_valuation_prewarm())
    _foreign_flow_prewarm_task = asyncio.create_task(run_foreign_flow_prewarm())
    _wics_ranking_prewarm_task = asyncio.create_task(run_wics_ranking_prewarm())
    _stockbee_mm_prewarm_task = asyncio.create_task(run_stockbee_mm_prewarm())

    yield

    # lifespan 종료 시 백그라운드 동기화 및 감시자 기동 태스크를 안전하게 취소하고 정리
    if _stockbee_mm_prewarm_task and not _stockbee_mm_prewarm_task.done():
        _stockbee_mm_prewarm_task.cancel()
    if _wics_ranking_prewarm_task and not _wics_ranking_prewarm_task.done():
        _wics_ranking_prewarm_task.cancel()
    if _foreign_flow_prewarm_task and not _foreign_flow_prewarm_task.done():
        _foreign_flow_prewarm_task.cancel()
    if _valuation_prewarm_task and not _valuation_prewarm_task.done():
        _valuation_prewarm_task.cancel()
    if _macro_prewarm_task and not _macro_prewarm_task.done():
        _macro_prewarm_task.cancel()
    if _returns_prewarm_task and not _returns_prewarm_task.done():
        _returns_prewarm_task.cancel()
    if _breadth_prewarm_task and not _breadth_prewarm_task.done():
        _breadth_prewarm_task.cancel()
    if _charts_prewarm_task and not _charts_prewarm_task.done():
        _charts_prewarm_task.cancel()
    if _prewarm_task and not _prewarm_task.done():
        _prewarm_task.cancel()
    if _initial_sync_task and not _initial_sync_task.done():
        _initial_sync_task.cancel()
        try:
            await _initial_sync_task
        except asyncio.CancelledError:
            pass

    # 서버 종료 시 Watchdog 정상 종료 (REQ-MTT-009-03)
    if _file_watcher_handler:
        _file_watcher_handler.stop()
    if _file_observer:
        try:
            _file_observer.stop()
            _file_observer.join(timeout=5)
        except Exception:
            pass


app = FastAPI(
    title="52-Week High Theme Trend Dashboard API",
    description="Backend API for tracking 52-week high theme trends in Korean stock market",
    version="1.0.0",
    lifespan=lifespan,
)

# ---------------------------------------------------------------------------
# CORS – allow frontend dev server at localhost:3000
# ---------------------------------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://192.168.1.150:3000",  # 서버 IP
        "http://hermian.duckdns.org:30000",  # DuckDNS 도메인 (30000 포트)
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# GZip – 대용량 차트 JSON(수급 ~5MB, AVWAP ~3MB) 응답 압축
# ---------------------------------------------------------------------------
# compresslevel 은 Starlette 기본값이 9 인데, 실측(2.58MB JSON) L9 106.3ms/489,605B 대비
# L6 43.9ms/487,527B 로 2.4배 빠르고 크기는 0.4% 만 늘어난다(921KB 는 39.8→17.5ms, +1.2%).
# 대용량 응답이 많아 CPU 가 지배적이므로 6 을 쓴다.
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=6)

# ---------------------------------------------------------------------------
# Routers
# ---------------------------------------------------------------------------
app.include_router(themes.router, prefix="/api")
app.include_router(stocks.router, prefix="/api")
app.include_router(sync.router, prefix="/api")
app.include_router(charts.router, prefix="/api")
app.include_router(etf.router, prefix="/api")
app.include_router(heatmap.router, prefix="/api")
app.include_router(top30.router, prefix="/api")


# ---------------------------------------------------------------------------
# /api/dates
# ---------------------------------------------------------------------------
from fastapi import Depends, Query
from app.database import get_db
from app.models import SOURCE_52W
from app.schemas import DatesResponse


@app.get("/api/dates", response_model=DatesResponse, tags=["dates"])
def list_dates(
    source: str = Query(SOURCE_52W, description="Data source: '52w_high' or 'mtt'"),
    db: Session = Depends(get_db),
):
    """Return all ingested dates in ascending order for the given source."""
    rows = (
        db.query(ThemeDaily.date)
        .filter(ThemeDaily.data_source == source)
        .distinct()
        .order_by(ThemeDaily.date.asc())
        .all()
    )
    return DatesResponse(dates=[r[0] for r in rows])


# ---------------------------------------------------------------------------
# /api/super-stocks/html & /api/super-stocks/refresh
# ---------------------------------------------------------------------------
import json
import os
import subprocess
import tempfile
import threading
from fastapi import HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

_super_stocks_refresh_lock = threading.Lock()
_super_stocks_memo_lock = threading.Lock()
_SUPER_STOCKS_MEMOS_PATH = Path.home() / ".cache" / "db" / "super_stocks_memos.json"


class SuperStockMemoPayload(BaseModel):
    key: str
    memo: str = ""


def _read_super_stocks_memos() -> dict[str, str]:
    if not _SUPER_STOCKS_MEMOS_PATH.is_file():
        return {}
    try:
        data = json.loads(_SUPER_STOCKS_MEMOS_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


@app.get("/api/super-stocks/memos", tags=["super-stocks"])
def get_super_stocks_memos():
    """Return all saved memos keyed by 'CODE|YYYY-MM-DD'."""
    with _super_stocks_memo_lock:
        return _read_super_stocks_memos()


@app.put("/api/super-stocks/memos", tags=["super-stocks"])
def save_super_stocks_memo(payload: SuperStockMemoPayload):
    """Save or delete a single row memo atomically."""
    key = payload.key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="key is required")
    with _super_stocks_memo_lock:
        memos = _read_super_stocks_memos()
        if payload.memo.strip():
            memos[key] = payload.memo
        else:
            memos.pop(key, None)
        _SUPER_STOCKS_MEMOS_PATH.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(dir=str(_SUPER_STOCKS_MEMOS_PATH.parent), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(memos, f, ensure_ascii=False, indent=2)
            os.replace(tmp_path, _SUPER_STOCKS_MEMOS_PATH)
        except Exception:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            raise
    return {"status": "ok"}


_SUPER_STOCKS_EXCLUDED_PATH = Path.home() / ".cache" / "db" / "super_stocks_excluded.json"


class SuperStockExcludedPayload(BaseModel):
    key: str
    excluded: bool


def _read_super_stocks_excluded() -> list[str]:
    if not _SUPER_STOCKS_EXCLUDED_PATH.is_file():
        return []
    try:
        data = json.loads(_SUPER_STOCKS_EXCLUDED_PATH.read_text(encoding="utf-8"))
        return [str(x) for x in data] if isinstance(data, list) else []
    except Exception:
        return []


@app.get("/api/super-stocks/excluded", tags=["super-stocks"])
def get_super_stocks_excluded():
    """Return excluded row keys ['CODE|YYYY-MM-DD', ...]."""
    with _super_stocks_memo_lock:
        return _read_super_stocks_excluded()


@app.put("/api/super-stocks/excluded", tags=["super-stocks"])
def save_super_stocks_excluded(payload: SuperStockExcludedPayload):
    """Add or remove a row key in the excluded list atomically."""
    key = payload.key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="key is required")
    with _super_stocks_memo_lock:
        excluded = set(_read_super_stocks_excluded())
        if payload.excluded:
            excluded.add(key)
        else:
            excluded.discard(key)
        _SUPER_STOCKS_EXCLUDED_PATH.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(dir=str(_SUPER_STOCKS_EXCLUDED_PATH.parent), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(sorted(excluded), f, ensure_ascii=False, indent=2)
            os.replace(tmp_path, _SUPER_STOCKS_EXCLUDED_PATH)
        except Exception:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            raise
    return {"status": "ok"}


@app.get("/api/super-stocks/html", tags=["super-stocks"])
def get_super_stocks_html():
    """Serve imarcap-generated ~/.cache/db/super_stocks.html."""
    html_path = Path.home() / ".cache" / "db" / "super_stocks.html"
    if not html_path.is_file():
        raise HTTPException(status_code=404, detail=f"super_stocks.html not found: {html_path}")
    return FileResponse(html_path, media_type="text/html; charset=utf-8")


@app.post("/api/super-stocks/refresh", tags=["super-stocks"])
def refresh_super_stocks():
    """Re-run imarcap super_stocks_pl job on demand to regenerate HTML/Parquet/CSV."""
    if not _super_stocks_refresh_lock.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="이미 갱신 작업이 실행 중입니다.")
    try:
        imarcap_python = Path("/Users/hosung/workspace/git/marcap/imarcap/.venv/bin/python")
        if not imarcap_python.is_file():
            raise HTTPException(status_code=500, detail=f"imarcap python not found: {imarcap_python}")
        result = subprocess.run(
            [str(imarcap_python), "-m", "imarcap.jobs.super_stocks_pl"],
            capture_output=True,
            text=True,
            timeout=300,
        )
        if result.returncode != 0:
            err = (result.stderr or result.stdout or "").strip()[-500:]
            raise HTTPException(status_code=500, detail=f"super_stocks_pl 실패 (exit {result.returncode}): {err}")
        return {"status": "ok"}
    except subprocess.TimeoutExpired:
        raise HTTPException(status_code=504, detail="super_stocks_pl 실행 시간 초과 (300초)")
    finally:
        _super_stocks_refresh_lock.release()


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------
@app.get("/health", tags=["health"])
def health_check():
    return {"status": "ok"}

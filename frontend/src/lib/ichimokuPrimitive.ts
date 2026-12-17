import {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { IchimokuResult } from "@/lib/ichimoku";

interface CanvasRenderingTarget2D {
  useMediaCoordinateSpace(
    cb: (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => void
  ): void;
}

export interface IchimokuLineVisibility {
  tenkan: boolean;
  kijun: boolean;
  chikou: boolean;
  spanA: boolean;
  spanB: boolean;
}

export const DEFAULT_ICHIMOKU_VISIBILITY: IchimokuLineVisibility = {
  tenkan: true,
  kijun: true,
  chikou: true,
  spanA: true,
  spanB: true,
};

class IchimokuPaneRenderer implements IPrimitivePaneRenderer {
  constructor(
    private _data: IchimokuResult,
    private _chart: IChartApi | null,
    private _series: ISeriesApi<SeriesType> | null,
    private _visible: boolean,
    private _lines: IchimokuLineVisibility
  ) {}

  draw(target: CanvasRenderingTarget2D): void {
    if (!this._visible || !this._chart || !this._series) return;
    const { dates, points } = this._data;
    if (dates.length < 2 || points.length === 0) return;

    const timeScale = this._chart.timeScale();
    const series = this._series;

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      // Compute X coordinates for existing bars + extrapolate stepPx for +26 future cloud bars
      const n = dates.length;
      const xs: (number | null)[] = new Array(points.length).fill(null);

      let lastValidIdx = -1;
      let lastValidX = 0;
      let prevValidIdx = -1;
      let prevValidX = 0;

      for (let i = 0; i < n; i++) {
        const x = timeScale.timeToCoordinate(dates[i] as unknown as Time);
        if (x !== null && Number.isFinite(x)) {
          xs[i] = x;
          prevValidIdx = lastValidIdx;
          prevValidX = lastValidX;
          lastValidIdx = i;
          lastValidX = x;
        }
      }

      if (lastValidIdx < 0) return;
      const stepPx =
        prevValidIdx >= 0 && lastValidIdx > prevValidIdx
          ? (lastValidX - prevValidX) / (lastValidIdx - prevValidIdx)
          : 6;

      for (let i = n; i < points.length; i++) {
        xs[i] = lastValidX + (i - lastValidIdx) * stepPx;
      }

      ctx.save();

      // 1. Fill Cloud (Span A >= Span B -> Red, Span A < Span B -> Blue)
      if (this._lines.spanA && this._lines.spanB) {
        let segBull: boolean | null = null;
        let segPts: { x: number; ya: number; yb: number }[] = [];

        const flushCloud = () => {
          if (segPts.length >= 2 && segBull !== null) {
            ctx.beginPath();
            ctx.moveTo(segPts[0].x, segPts[0].ya);
            for (let k = 1; k < segPts.length; k++) {
              ctx.lineTo(segPts[k].x, segPts[k].ya);
            }
            for (let k = segPts.length - 1; k >= 0; k--) {
              ctx.lineTo(segPts[k].x, segPts[k].yb);
            }
            ctx.closePath();
            ctx.fillStyle = segBull
              ? "rgba(239, 68, 68, 0.22)" // 양운: 빨강 음영
              : "rgba(59, 130, 246, 0.22)"; // 음운: 파랑 음영
            ctx.fill();
          }
          segPts = [];
        };

        for (let i = 0; i < points.length; i++) {
          const x = xs[i];
          const a = points[i].spanA;
          const b = points[i].spanB;
          if (x === null || a === null || b === null) {
            flushCloud();
            segBull = null;
            continue;
          }
          const ya = series.priceToCoordinate(a);
          const yb = series.priceToCoordinate(b);
          if (ya === null || yb === null) {
            flushCloud();
            segBull = null;
            continue;
          }

          const isBull = a >= b;
          if (segBull === null) {
            segBull = isBull;
            segPts.push({ x, ya, yb });
          } else if (segBull === isBull) {
            segPts.push({ x, ya, yb });
          } else {
            // Interpolate crossing point so red/blue clouds meet seamlessly
            const prev = segPts[segPts.length - 1];
            const d1 = prev.ya - prev.yb;
            const d2 = ya - yb;
            const denom = d1 - d2;
            const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, d1 / denom)) : 0.5;
            const cx = prev.x + (x - prev.x) * t;
            const cy = prev.ya + (ya - prev.ya) * t;
            segPts.push({ x: cx, ya: cy, yb: cy });
            flushCloud();
            segBull = isBull;
            segPts.push({ x: cx, ya: cy, yb: cy });
            segPts.push({ x, ya, yb });
          }
        }
        flushCloud();
      }

      // 2. Helper to draw thin Ichimoku lines
      const drawLine = (
        pick: (p: (typeof points)[number]) => number | null,
        color: string,
        width: number
      ) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        let started = false;
        for (let i = 0; i < points.length; i++) {
          const x = xs[i];
          const v = pick(points[i]);
          if (x === null || v === null) {
            started = false;
            continue;
          }
          const y = series.priceToCoordinate(v);
          if (y === null) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };

      if (this._lines.spanA) drawLine((p) => p.spanA, "rgba(239, 68, 68, 0.65)", 1);
      if (this._lines.spanB) drawLine((p) => p.spanB, "rgba(59, 130, 246, 0.65)", 1);
      if (this._lines.tenkan) drawLine((p) => p.tenkan, "rgba(245, 158, 11, 0.85)", 1.2);
      if (this._lines.kijun) drawLine((p) => p.kijun, "rgba(139, 92, 246, 0.85)", 1.2);
      if (this._lines.chikou) drawLine((p) => p.chikou, "rgba(16, 185, 129, 0.55)", 1);

      ctx.restore();
    });
  }
}

class IchimokuPaneView implements IPrimitivePaneView {
  constructor(private _source: IchimokuCloudPrimitive) {}
  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }
  renderer(): IPrimitivePaneRenderer {
    return new IchimokuPaneRenderer(
      this._source.data,
      this._source.chart,
      this._source.series,
      this._source.visible,
      this._source.lines
    );
  }
}

export class IchimokuCloudPrimitive implements ISeriesPrimitive<Time> {
  data: IchimokuResult = { dates: [], points: [] };
  visible: boolean = false;
  lines: IchimokuLineVisibility = { ...DEFAULT_ICHIMOKU_VISIBILITY };
  chart: IChartApi | null = null;
  series: ISeriesApi<SeriesType> | null = null;
  private _requestUpdate?: () => void;
  private _paneView = new IchimokuPaneView(this);

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.series = param.series;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this._requestUpdate = undefined;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this._paneView];
  }

  updateAllViews(): void {}

  setState(data: IchimokuResult, visible: boolean, lines: IchimokuLineVisibility): void {
    this.data = data;
    this.visible = visible;
    this.lines = lines;
    this._requestUpdate?.();
  }
}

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
import type { ChartDrawingPoint, ChartDrawingResponse, ChartDrawingType } from "@/lib/api";

interface CanvasRenderingTarget2D {
  useMediaCoordinateSpace(
    cb: (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => void
  ): void;
}

const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIB_EXTENSION_LEVELS = [1.272, 1.618, 2, 2.618, 3.618, 4.236];
const FIB_EXTENSION_COLOR = "#f472b6";

/**
 * Resolve a YYYY-MM-DD date to its index in sortedDates, snapping to the nearest
 * prior bar when the exact date is absent (e.g. 1D drawing viewed on 1W/1M).
 */
export function resolveDateIndex(dateStr: string, sortedDates: string[]): number {
  if (sortedDates.length === 0) return -1;
  if (dateStr <= sortedDates[0]) return 0;
  if (dateStr >= sortedDates[sortedDates.length - 1]) return sortedDates.length - 1;
  let lo = 0;
  let hi = sortedDates.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const d = sortedDates[mid];
    if (d === dateStr) return mid;
    if (d < dateStr) lo = mid + 1;
    else hi = mid - 1;
  }
  return Math.max(0, hi);
}

/**
 * Resolve a YYYY-MM-DD date to an X coordinate, snapping to the nearest bar
 * when the exact date is absent (e.g. drawing created on 1D viewed on 1W/1M).
 */
export function resolveDateForTimeScale(dateStr: string, sortedDates: string[]): string {
  const idx = resolveDateIndex(dateStr, sortedDates);
  return idx >= 0 ? sortedDates[idx] : dateStr;
}

function toXY(
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  pt: { time: string; price: number },
  sortedDates: string[]
): { x: number; y: number } | null {
  const mappedDate = resolveDateForTimeScale(pt.time, sortedDates);
  const x = chart.timeScale().timeToCoordinate(mappedDate as unknown as Time);
  const y = series.priceToCoordinate(pt.price);
  if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export interface DrawingHitResult {
  drawingId: string;
  /** Control-point index (0, 1, 2) if a handle was hit, or null for the drawing body */
  handleIndex: number | null;
}

export interface DragPointSnapshot {
  time: string;
  price: number;
  logicalIndex: number;
  y: number;
}

function getExtendedEnd(
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  extendRight: boolean | undefined,
  paneWidth: number
): { endX: number; endY: number } {
  if (extendRight && p2.x !== p1.x) {
    const slope = (p2.y - p1.y) / (p2.x - p1.x);
    const targetX = p2.x > p1.x ? paneWidth : 0;
    return { endX: targetX, endY: p1.y + slope * (targetX - p1.x) };
  }
  return { endX: p2.x, endY: p2.y };
}

export function hitTestDrawingDetail(
  px: number,
  py: number,
  drawings: ChartDrawingResponse[],
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  sortedDates: string[],
  selectedId: string | null = null,
  threshold: number = 8
): DrawingHitResult | null {
  const paneWidth = typeof chart.timeScale().width === "function" ? chart.timeScale().width() : 10000;
  const handleRadius = Math.max(threshold, 10);

  // Pass 1: Control-point handles (selected drawing first, then topmost)
  const orderedForHandles = selectedId
    ? [
        ...drawings.filter((d) => d.id === selectedId),
        ...drawings.filter((d) => d.id !== selectedId).reverse(),
      ]
    : [...drawings].reverse();

  for (const d of orderedForHandles) {
    if (d.drawing_type === "note" || d.drawing_type === "hline") continue;
    const handleCount =
      d.drawing_type === "channel"
        ? Math.min(d.points.length, 3)
        : Math.min(d.points.length, 2);
    for (let idx = 0; idx < handleCount; idx++) {
      const pt = toXY(chart, series, d.points[idx], sortedDates);
      if (pt && Math.hypot(px - pt.x, py - pt.y) <= handleRadius) {
        return { drawingId: d.id, handleIndex: idx };
      }
    }
  }

  // Pass 2: Drawing bodies (topmost first)
  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];
    if (d.drawing_type === "note") continue;
    if (d.drawing_type === "hline" && d.points.length >= 1) {
      if (px >= 0 && px <= paneWidth) {
        const y = series.priceToCoordinate(d.points[0].price);
        if (y !== null && Math.abs(py - y) <= threshold) {
          return { drawingId: d.id, handleIndex: null };
        }
      }
    } else if (d.drawing_type === "trendline" && d.points.length >= 2) {
      const p1 = toXY(chart, series, d.points[0], sortedDates);
      const p2 = toXY(chart, series, d.points[1], sortedDates);
      if (p1 && p2) {
        const { endX, endY } = getExtendedEnd(p1, p2, d.extend_right, paneWidth);
        if (distToSegment(px, py, p1.x, p1.y, endX, endY) <= threshold) {
          return { drawingId: d.id, handleIndex: null };
        }
      }
    } else if (d.drawing_type === "fib" && d.points.length >= 2) {
      const p1 = toXY(chart, series, d.points[0], sortedDates);
      const p2 = toXY(chart, series, d.points[1], sortedDates);
      if (p1 && p2) {
        const left = Math.min(p1.x, p2.x);
        const right = d.extend_right ? paneWidth : Math.max(p1.x, p2.x);
        if (px >= left - threshold && px <= right + threshold) {
          const price1 = d.points[0].price;
          const price2 = d.points[1].price;
          for (const lvl of FIB_LEVELS) {
            const ly = series.priceToCoordinate(price2 + (price1 - price2) * lvl);
            if (ly !== null && Math.abs(py - ly) <= threshold) {
              return { drawingId: d.id, handleIndex: null };
            }
          }
          const lowPrice = Math.min(price1, price2);
          const range = Math.abs(price1 - price2);
          if (range > 0) {
            for (const ext of FIB_EXTENSION_LEVELS) {
              const ly = series.priceToCoordinate(lowPrice + range * ext);
              if (ly !== null && Math.abs(py - ly) <= threshold) {
                return { drawingId: d.id, handleIndex: null };
              }
            }
          }
        }
      }
    } else if (d.drawing_type === "channel" && d.points.length >= 3) {
      const p1 = toXY(chart, series, d.points[0], sortedDates);
      const p2 = toXY(chart, series, d.points[1], sortedDates);
      const p3 = toXY(chart, series, d.points[2], sortedDates);
      if (p1 && p2 && p3) {
        const { endX, endY } = getExtendedEnd(p1, p2, d.extend_right, paneWidth);
        if (distToSegment(px, py, p1.x, p1.y, endX, endY) <= threshold) {
          return { drawingId: d.id, handleIndex: null };
        }
        const dx = p2.x - p1.x;
        const t = dx !== 0 ? (p3.x - p1.x) / dx : 0;
        const dy = p3.y - (p1.y + t * (p2.y - p1.y));
        if (distToSegment(px, py, p1.x, p1.y + dy, endX, endY + dy) <= threshold) {
          return { drawingId: d.id, handleIndex: null };
        }
        if (distToSegment(px, py, p1.x, p1.y + dy / 2, endX, endY + dy / 2) <= threshold) {
          return { drawingId: d.id, handleIndex: null };
        }
      }
    }
  }
  return null;
}

export function hitTestDrawing(
  px: number,
  py: number,
  drawings: ChartDrawingResponse[],
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  sortedDates: string[],
  threshold: number = 8
): string | null {
  return hitTestDrawingDetail(px, py, drawings, chart, series, sortedDates, null, threshold)?.drawingId ?? null;
}

/**
 * Compute updated drawing points while dragging either a single control-point handle
 * or the entire drawing body. Uses pixel Y delta + coordToPrice so both Normal and
 * Logarithmic price scales preserve visual shape.
 */
export function computeDraggedPoints(
  drawingType: ChartDrawingType,
  origPoints: DragPointSnapshot[],
  handleIndex: number | null,
  startLogical: number,
  startY: number,
  curLogical: number,
  curY: number,
  sortedDates: string[],
  coordToPrice: (y: number) => number | null
): ChartDrawingPoint[] | null {
  if (origPoints.length === 0 || sortedDates.length === 0) return null;
  const maxIdx = sortedDates.length - 1;
  const deltaY = curY - startY;

  if (drawingType === "hline") {
    const newPrice = coordToPrice(origPoints[0].y + deltaY);
    if (newPrice === null || !Number.isFinite(newPrice)) return null;
    return [{ time: origPoints[0].time, price: Math.round(newPrice) }];
  }

  if (handleIndex !== null && handleIndex >= 0 && handleIndex < origPoints.length) {
    const newPrice = coordToPrice(curY);
    if (newPrice === null || !Number.isFinite(newPrice)) return null;
    const clampedIdx = Math.max(0, Math.min(maxIdx, Math.round(curLogical)));
    return origPoints.map((p, i) =>
      i === handleIndex
        ? { time: sortedDates[clampedIdx], price: newPrice }
        : { time: p.time, price: p.price }
    );
  }

  // Whole-body translation: clamp logical delta once so bar span is preserved
  const rawDeltaIdx = Math.round(curLogical) - Math.round(startLogical);
  let minOrig = Infinity;
  let maxOrig = -Infinity;
  for (const p of origPoints) {
    if (p.logicalIndex < minOrig) minOrig = p.logicalIndex;
    if (p.logicalIndex > maxOrig) maxOrig = p.logicalIndex;
  }
  const clampedDelta = Math.max(-minOrig, Math.min(maxIdx - maxOrig, rawDeltaIdx));

  const next: ChartDrawingPoint[] = [];
  for (const p of origPoints) {
    const newPrice = coordToPrice(p.y + deltaY);
    if (newPrice === null || !Number.isFinite(newPrice)) return null;
    const nextIdx = Math.max(0, Math.min(maxIdx, p.logicalIndex + clampedDelta));
    next.push({ time: sortedDates[nextIdx], price: newPrice });
  }
  return next;
}

class DrawingPaneRenderer implements IPrimitivePaneRenderer {
  constructor(
    private _drawings: ChartDrawingResponse[],
    private _preview: ChartDrawingResponse | null,
    private _selectedId: string | null,
    private _chart: IChartApi | null,
    private _series: ISeriesApi<SeriesType> | null,
    private _sortedDates: string[]
  ) {}

  draw(target: CanvasRenderingTarget2D): void {
    if (!this._chart || !this._series) return;
    const all = this._preview ? [...this._drawings, this._preview] : this._drawings;
    if (all.length === 0) return;

    const chart = this._chart;
    const series = this._series;
    const sortedDates = this._sortedDates;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      for (const d of all) {
        if (d.drawing_type === "note") continue;
        const isSel = d.id === this._selectedId;
        const isPreview = this._preview?.id === d.id;
        ctx.strokeStyle = d.color || "#38bdf8";
        ctx.fillStyle = d.color || "#38bdf8";
        ctx.lineWidth = (d.line_width || 2) + (isSel ? 1 : 0);
        ctx.setLineDash(isPreview ? [4, 4] : []);

        if (d.drawing_type === "hline" && d.points.length >= 1) {
          const y = series.priceToCoordinate(d.points[0].price);
          if (y === null) continue;
          const ay = Math.round(y) + 0.5;
          ctx.beginPath();
          ctx.moveTo(0, ay);
          ctx.lineTo(mediaSize.width, ay);
          ctx.stroke();

          ctx.font = "bold 10px sans-serif";
          ctx.fillText(Math.round(d.points[0].price).toLocaleString(undefined, { maximumFractionDigits: 0 }), 8, ay - 4);
          this._drawHandles(ctx, [{ x: mediaSize.width / 2, y: ay }], isSel);
        } else if (d.drawing_type === "trendline" && d.points.length >= 2) {
          const p1 = toXY(chart, series, d.points[0], sortedDates);
          const p2 = toXY(chart, series, d.points[1], sortedDates);
          if (!p1 || !p2) continue;

          const { endX, endY } = getExtendedEnd(p1, p2, d.extend_right, mediaSize.width);

          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(endX, endY);
          ctx.stroke();
          this._drawHandles(ctx, [p1, p2], isSel || isPreview);
        } else if (d.drawing_type === "fib" && d.points.length >= 2) {
          const p1 = toXY(chart, series, d.points[0], sortedDates);
          const p2 = toXY(chart, series, d.points[1], sortedDates);
          if (!p1 || !p2) continue;

          const leftX = Math.min(p1.x, p2.x);
          const rightX = d.extend_right ? mediaSize.width : Math.max(p1.x, p2.x);
          const price1 = d.points[0].price;
          const price2 = d.points[1].price;

          ctx.save();
          ctx.globalAlpha = 0.08;
          ctx.fillRect(leftX, Math.min(p1.y, p2.y), rightX - leftX, Math.abs(p2.y - p1.y));
          ctx.restore();

          ctx.font = "10px monospace";
          for (const lvl of FIB_LEVELS) {
            const p = price2 + (price1 - price2) * lvl;
            const ly = series.priceToCoordinate(p);
            if (ly === null) continue;
            const ay = Math.round(ly) + 0.5;
            ctx.beginPath();
            ctx.setLineDash(lvl === 0 || lvl === 1 ? [] : [3, 3]);
            ctx.moveTo(leftX, ay);
            ctx.lineTo(rightX, ay);
            ctx.stroke();
            ctx.fillText(
              `${(lvl * 100).toFixed(1)}% (${p.toLocaleString(undefined, { maximumFractionDigits: 1 })})`,
              leftX + 4,
              ay - 3
            );
          }

          // Upside Fibonacci extension multiples above the top in pink
          const lowPrice = Math.min(price1, price2);
          const range = Math.abs(price1 - price2);
          if (range > 0) {
            ctx.save();
            ctx.strokeStyle = FIB_EXTENSION_COLOR;
            ctx.fillStyle = FIB_EXTENSION_COLOR;
            ctx.setLineDash([4, 3]);
            for (const ext of FIB_EXTENSION_LEVELS) {
              const p = lowPrice + range * ext;
              const ly = series.priceToCoordinate(p);
              if (ly === null || ly < -20 || ly > mediaSize.height + 20) continue;
              const ay = Math.round(ly) + 0.5;
              ctx.beginPath();
              ctx.moveTo(leftX, ay);
              ctx.lineTo(rightX, ay);
              ctx.stroke();
              ctx.fillText(
                `${(ext * 100).toFixed(1)}% (${p.toLocaleString(undefined, { maximumFractionDigits: 1 })})`,
                leftX + 4,
                ay - 3
              );
            }
            ctx.restore();
          }

          this._drawHandles(ctx, [p1, p2], isSel || isPreview);
        } else if (d.drawing_type === "channel" && d.points.length >= 2) {
          const p1 = toXY(chart, series, d.points[0], sortedDates);
          const p2 = toXY(chart, series, d.points[1], sortedDates);
          if (!p1 || !p2) continue;

          const { endX, endY } = getExtendedEnd(p1, p2, d.extend_right, mediaSize.width);

          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(endX, endY);
          ctx.stroke();

          if (d.points.length >= 3) {
            const p3 = toXY(chart, series, d.points[2], sortedDates);
            if (p3) {
              const dx = p2.x - p1.x;
              const t = dx !== 0 ? (p3.x - p1.x) / dx : 0;
              const dy = p3.y - (p1.y + t * (p2.y - p1.y));

              ctx.save();
              ctx.globalAlpha = 0.1;
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(endX, endY);
              ctx.lineTo(endX, endY + dy);
              ctx.lineTo(p1.x, p1.y + dy);
              ctx.closePath();
              ctx.fill();
              ctx.restore();

              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y + dy);
              ctx.lineTo(endX, endY + dy);
              ctx.stroke();

              ctx.beginPath();
              ctx.setLineDash([2, 3]);
              ctx.moveTo(p1.x, p1.y + dy / 2);
              ctx.lineTo(endX, endY + dy / 2);
              ctx.stroke();
              ctx.setLineDash([]);

              this._drawHandles(ctx, [p1, p2, p3], isSel || isPreview);
              continue;
            }
          }
          this._drawHandles(ctx, [p1, p2], isSel || isPreview);
        }
      }
      ctx.restore();
    });
  }

  private _drawHandles(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], show: boolean) {
    if (!show) return;
    ctx.save();
    ctx.setLineDash([]);
    ctx.fillStyle = "#ffffff";
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
}

class DrawingPaneView implements IPrimitivePaneView {
  constructor(private _source: ChartDrawingPrimitive) {}
  zOrder(): PrimitivePaneViewZOrder {
    return "top";
  }
  renderer(): IPrimitivePaneRenderer {
    return new DrawingPaneRenderer(
      this._source.drawings,
      this._source.preview,
      this._source.selectedId,
      this._source.chart,
      this._source.series,
      this._source.sortedDates
    );
  }
}

export class ChartDrawingPrimitive implements ISeriesPrimitive<Time> {
  drawings: ChartDrawingResponse[] = [];
  preview: ChartDrawingResponse | null = null;
  selectedId: string | null = null;
  sortedDates: string[] = [];
  chart: IChartApi | null = null;
  series: ISeriesApi<SeriesType> | null = null;
  private _requestUpdate?: () => void;
  private _paneView = new DrawingPaneView(this);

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

  setState(
    drawings: ChartDrawingResponse[],
    preview: ChartDrawingResponse | null,
    selectedId: string | null,
    sortedDates: string[]
  ): void {
    this.drawings = drawings;
    this.preview = preview;
    this.selectedId = selectedId;
    this.sortedDates = sortedDates;
    this._requestUpdate?.();
  }
}

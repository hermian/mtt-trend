import {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  Logical,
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
export const MAX_FUTURE_BARS = 120;

function formatUtcDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

function inferStepDays(sortedDates: string[]): number {
  const n = sortedDates.length;
  if (n < 2) return 1;
  const diffs: number[] = [];
  for (let i = Math.max(1, n - 5); i < n; i++) {
    const prev = parseUtcDateMs(sortedDates[i - 1]);
    const cur = parseUtcDateMs(sortedDates[i]);
    if (prev !== null && cur !== null && cur > prev) {
      diffs.push((cur - prev) / 86_400_000);
    }
  }
  if (diffs.length === 0) return 1;
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

function addFutureBars(lastDateStr: string, offset: number, sortedDates: string[]): string {
  if (offset <= 0) return lastDateStr;
  const lastMs = parseUtcDateMs(lastDateStr);
  if (lastMs === null) return lastDateStr;
  const stepDays = inferStepDays(sortedDates);
  if (stepDays <= 3) {
    let cur = lastMs;
    let rem = offset;
    while (rem > 0) {
      cur += 86_400_000;
      const dow = new Date(cur).getUTCDay();
      if (dow !== 0 && dow !== 6) rem--;
    }
    return formatUtcDate(cur);
  }
  return formatUtcDate(lastMs + Math.round(stepDays) * offset * 86_400_000);
}

function countFutureBars(lastDateStr: string, targetDateStr: string, sortedDates: string[]): number {
  const lastMs = parseUtcDateMs(lastDateStr);
  const targetMs = parseUtcDateMs(targetDateStr);
  if (lastMs === null || targetMs === null || targetMs <= lastMs) return 0;
  const stepDays = inferStepDays(sortedDates);
  if (stepDays <= 3) {
    let cur = lastMs;
    let count = 0;
    while (cur < targetMs && count < MAX_FUTURE_BARS) {
      cur += 86_400_000;
      const dow = new Date(cur).getUTCDay();
      if (dow !== 0 && dow !== 6) count++;
    }
    return count;
  }
  const unitMs = Math.max(1, Math.round(stepDays)) * 86_400_000;
  return Math.min(MAX_FUTURE_BARS, Math.max(1, Math.round((targetMs - lastMs) / unitMs)));
}

/**
 * Resolve a YYYY-MM-DD date to its logical index, supporting future dates
 * beyond the last bar (returning indices > sortedDates.length - 1).
 */
export function resolveLogicalIndex(dateStr: string, sortedDates: string[]): number {
  if (sortedDates.length === 0) return -1;
  const lastIdx = sortedDates.length - 1;
  if (dateStr > sortedDates[lastIdx]) {
    return lastIdx + countFutureBars(sortedDates[lastIdx], dateStr, sortedDates);
  }
  return resolveDateIndex(dateStr, sortedDates);
}

/**
 * Convert a logical index (including future indices past the last bar) to YYYY-MM-DD.
 */
export function logicalIndexToDate(index: number, sortedDates: string[]): string {
  if (sortedDates.length === 0) return "";
  const clamped = Math.max(0, Math.round(index));
  const lastIdx = sortedDates.length - 1;
  if (clamped <= lastIdx) return sortedDates[clamped];
  return addFutureBars(sortedDates[lastIdx], Math.min(MAX_FUTURE_BARS, clamped - lastIdx), sortedDates);
}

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
  const idx = resolveLogicalIndex(pt.time, sortedDates);
  if (idx < 0) return null;
  let x: number | null = null;
  if (idx < sortedDates.length) {
    x = chart.timeScale().timeToCoordinate(sortedDates[idx] as unknown as Time);
  } else if (typeof chart.timeScale().logicalToCoordinate === "function") {
    x = chart.timeScale().logicalToCoordinate(idx as unknown as Logical);
  }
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

export interface MeasureMetrics {
  priceDiff: number;
  pctChange: number;
  isUp: boolean;
  bars: number;
  calendarDays: number;
}

function parseUtcDateMs(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function computeMeasureMetrics(
  p1: ChartDrawingPoint,
  p2: ChartDrawingPoint,
  sortedDates: string[]
): MeasureMetrics {
  const priceDiff = p2.price - p1.price;
  const pctChange = p1.price !== 0 ? (priceDiff / p1.price) * 100 : 0;
  const idx1 = resolveDateIndex(p1.time, sortedDates);
  const idx2 = resolveDateIndex(p2.time, sortedDates);
  const bars = idx1 >= 0 && idx2 >= 0 ? Math.abs(idx2 - idx1) : 0;
  const ms1 = parseUtcDateMs(p1.time);
  const ms2 = parseUtcDateMs(p2.time);
  const calendarDays =
    ms1 !== null && ms2 !== null ? Math.round(Math.abs(ms2 - ms1) / 86_400_000) : 0;
  return { priceDiff, pctChange, isUp: priceDiff >= 0, bars, calendarDays };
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

function getLongPosGeometry(
  d: ChartDrawingResponse,
  chart: IChartApi,
  series: ISeriesApi<SeriesType>,
  sortedDates: string[],
  paneWidth: number
) {
  if (d.points.length < 3) return null;
  const pEntry = toXY(chart, series, d.points[0], sortedDates);
  const pStop = toXY(chart, series, d.points[1], sortedDates);
  const pTarget = toXY(chart, series, d.points[2], sortedDates);
  if (!pEntry || !pStop || !pTarget) return null;

  const leftX = Math.min(pEntry.x, pStop.x);
  const rawRightX = Math.max(pEntry.x, pStop.x);
  const rightX = d.extend_right ? paneWidth : Math.max(rawRightX, leftX + 70);
  const midX = (leftX + rightX) / 2;
  return {
    leftX,
    rightX,
    midX,
    entryY: pEntry.y,
    stopY: pStop.y,
    targetY: pTarget.y,
    handles: [
      { x: rightX, y: pEntry.y }, // 0: box width
      { x: midX, y: pStop.y },    // 1: stop price (+ auto 3R)
      { x: midX, y: pTarget.y },  // 2: target price (manual)
    ],
  };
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
    if (d.drawing_type === "long_pos") {
      const geo = getLongPosGeometry(d, chart, series, sortedDates, paneWidth);
      if (!geo) continue;
      // Check circular handles first
      for (let idx = 0; idx < geo.handles.length; idx++) {
        if (Math.hypot(px - geo.handles[idx].x, py - geo.handles[idx].y) <= handleRadius) {
          return { drawingId: d.id, handleIndex: idx };
        }
      }
      // Allow dragging anywhere along the stop border (1) or target border (2)
      if (px >= geo.leftX - threshold && px <= geo.rightX + threshold) {
        if (Math.abs(py - geo.stopY) <= threshold) return { drawingId: d.id, handleIndex: 1 };
        if (Math.abs(py - geo.targetY) <= threshold) return { drawingId: d.id, handleIndex: 2 };
      }
      continue;
    }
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
    } else if (d.drawing_type === "measure" && d.points.length >= 2) {
      const p1 = toXY(chart, series, d.points[0], sortedDates);
      const p2 = toXY(chart, series, d.points[1], sortedDates);
      if (p1 && p2) {
        const leftX = Math.min(p1.x, p2.x);
        const rightX = Math.max(p1.x, p2.x);
        const topY = Math.min(p1.y, p2.y);
        const botY = Math.max(p1.y, p2.y);
        if (
          px >= leftX - threshold &&
          px <= rightX + threshold &&
          py >= topY - threshold &&
          py <= botY + threshold
        ) {
          return { drawingId: d.id, handleIndex: null };
        }
      }
    } else if (d.drawing_type === "long_pos" && d.points.length >= 3) {
      const geo = getLongPosGeometry(d, chart, series, sortedDates, paneWidth);
      if (geo) {
        const topY = Math.min(geo.targetY, geo.entryY, geo.stopY);
        const botY = Math.max(geo.targetY, geo.entryY, geo.stopY);
        if (
          px >= geo.leftX - threshold &&
          px <= geo.rightX + threshold &&
          py >= topY - threshold &&
          py <= botY + threshold
        ) {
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

  if (drawingType === "long_pos" && origPoints.length >= 3) {
    const entry = origPoints[0].price;
    const stop = origPoints[1].price;
    const target = origPoints[2].price;
    const maxFutureIdx = maxIdx + MAX_FUTURE_BARS;
    if (handleIndex === 0) {
      // Stretch box width horizontally (allowed into future whitespace past last bar)
      const clampedIdx = Math.max(
        origPoints[0].logicalIndex + 1,
        Math.min(maxFutureIdx, Math.round(curLogical))
      );
      const endTime = logicalIndexToDate(clampedIdx, sortedDates);
      return [
        { time: origPoints[0].time, price: entry },
        { time: endTime, price: stop },
        { time: endTime, price: target },
      ];
    }
    if (handleIndex === 1) {
      // Drag stop price -> auto-recalculate 3R target
      const rawStop = coordToPrice(curY);
      if (rawStop === null || !Number.isFinite(rawStop)) return null;
      const newStop = Math.max(1, Math.min(Math.round(entry) - 1, Math.round(rawStop)));
      const newTarget = Math.round(entry + 3 * (entry - newStop));
      return [
        { time: origPoints[0].time, price: Math.round(entry) },
        { time: origPoints[1].time, price: newStop },
        { time: origPoints[2].time, price: newTarget },
      ];
    }
    if (handleIndex === 2) {
      // Drag target price manually
      const rawTarget = coordToPrice(curY);
      if (rawTarget === null || !Number.isFinite(rawTarget)) return null;
      const newTarget = Math.max(Math.round(entry) + 1, Math.round(rawTarget));
      return [
        { time: origPoints[0].time, price: Math.round(entry) },
        { time: origPoints[1].time, price: Math.round(stop) },
        { time: origPoints[2].time, price: newTarget },
      ];
    }
    // Whole-position drag (allowed into future whitespace past last bar)
    const rawDeltaIdx = Math.round(curLogical) - Math.round(startLogical);
    let minOrig = Infinity;
    let maxOrig = -Infinity;
    for (const p of origPoints) {
      if (p.logicalIndex < minOrig) minOrig = p.logicalIndex;
      if (p.logicalIndex > maxOrig) maxOrig = p.logicalIndex;
    }
    const clampedDelta = Math.max(-minOrig, Math.min(maxFutureIdx - maxOrig, rawDeltaIdx));
    const next: ChartDrawingPoint[] = [];
    for (const p of origPoints) {
      const newPrice = coordToPrice(p.y + deltaY);
      if (newPrice === null || !Number.isFinite(newPrice)) return null;
      const nextIdx = Math.max(0, Math.min(maxFutureIdx, p.logicalIndex + clampedDelta));
      next.push({
        time: logicalIndexToDate(nextIdx, sortedDates),
        price: Math.max(1, Math.round(newPrice)),
      });
    }
    return next;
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
        } else if (d.drawing_type === "long_pos" && d.points.length >= 3) {
          const geo = getLongPosGeometry(d, chart, series, sortedDates, mediaSize.width);
          if (!geo) continue;

          const entryPrice = Math.round(d.points[0].price);
          const stopPrice = Math.round(d.points[1].price);
          const targetPrice = Math.round(d.points[2].price);
          const risk = entryPrice - stopPrice;
          const reward = targetPrice - entryPrice;
          const rMult = risk > 0 ? reward / risk : 0;
          const stopPct = entryPrice > 0 ? ((stopPrice - entryPrice) / entryPrice) * 100 : 0;
          const targetPct = entryPrice > 0 ? ((targetPrice - entryPrice) / entryPrice) * 100 : 0;
          const boxW = geo.rightX - geo.leftX;

          // Upper profit box (Entry <-> Target) in red
          const topY = Math.min(geo.targetY, geo.entryY);
          const topH = Math.abs(geo.entryY - geo.targetY);
          ctx.save();
          ctx.fillStyle = "rgba(239, 68, 68, 0.16)";
          ctx.fillRect(geo.leftX, topY, boxW, topH);
          ctx.strokeStyle = "#ef4444";
          ctx.lineWidth = isSel ? 2 : 1.5;
          ctx.setLineDash([]);
          ctx.strokeRect(geo.leftX, topY, boxW, topH);

          // Lower risk box (Entry <-> Stop) in sky blue
          const botY = Math.min(geo.entryY, geo.stopY);
          const botH = Math.abs(geo.stopY - geo.entryY);
          ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
          ctx.fillRect(geo.leftX, botY, boxW, botH);
          ctx.strokeStyle = "#38bdf8";
          ctx.strokeRect(geo.leftX, botY, boxW, botH);

          // Entry divider line
          const ey = Math.round(geo.entryY) + 0.5;
          ctx.strokeStyle = isSel ? "#fbbf24" : "#f8fafc";
          ctx.lineWidth = isSel ? 2 : 1.5;
          ctx.beginPath();
          ctx.moveTo(geo.leftX, ey);
          ctx.lineTo(geo.rightX, ey);
          ctx.stroke();

          // Labels (integer prices, %, R multiple)
          ctx.font = "bold 10px monospace";
          ctx.fillStyle = "#fca5a5";
          ctx.fillText(
            `익절 ${targetPrice.toLocaleString()} (+${targetPct.toFixed(1)}% · ${rMult.toFixed(1)}R)`,
            geo.leftX + 5,
            Math.min(geo.targetY, geo.entryY) + 12
          );
          ctx.fillStyle = isSel ? "#fde68a" : "#f8fafc";
          ctx.fillText(
            `진입 ${entryPrice.toLocaleString()}  R:R 1:${rMult.toFixed(1)}`,
            geo.leftX + 5,
            ey - 4
          );
          ctx.fillStyle = "#7dd3fc";
          ctx.fillText(
            `손절 ${stopPrice.toLocaleString()} (${stopPct.toFixed(1)}% · -1R)`,
            geo.leftX + 5,
            Math.max(geo.stopY, geo.entryY) - 4
          );
          ctx.restore();

          ctx.strokeStyle = "#fbbf24";
          this._drawHandles(ctx, geo.handles, isSel || isPreview);
        } else if (d.drawing_type === "measure" && d.points.length >= 2) {
          const p1 = toXY(chart, series, d.points[0], sortedDates);
          const p2 = toXY(chart, series, d.points[1], sortedDates);
          if (!p1 || !p2) continue;

          const m = computeMeasureMetrics(d.points[0], d.points[1], sortedDates);
          const strokeColor = m.isUp ? "#ef4444" : "#3b82f6";
          const fillColor = m.isUp ? "rgba(239, 68, 68, 0.16)" : "rgba(59, 130, 246, 0.16)";
          const badgeBg = m.isUp ? "rgba(127, 29, 29, 0.92)" : "rgba(30, 58, 138, 0.92)";
          const subTextColor = m.isUp ? "#fecaca" : "#bfdbfe";

          const leftX = Math.min(p1.x, p2.x);
          const rightX = Math.max(p1.x, p2.x);
          const topY = Math.min(p1.y, p2.y);
          const botY = Math.max(p1.y, p2.y);
          const boxW = rightX - leftX;
          const boxH = botY - topY;
          const midX = (leftX + rightX) / 2;
          const midY = (topY + botY) / 2;

          ctx.save();
          ctx.fillStyle = fillColor;
          ctx.fillRect(leftX, topY, boxW, boxH);
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = isSel ? 2 : 1.5;
          ctx.setLineDash(isPreview ? [4, 4] : []);
          ctx.strokeRect(leftX, topY, boxW, boxH);

          // Directional cross-arrows inside the box
          ctx.setLineDash([]);
          ctx.lineWidth = 1.25;
          if (boxW >= 12) {
            ctx.beginPath();
            ctx.moveTo(p1.x, midY);
            ctx.lineTo(p2.x, midY);
            const hDir = p2.x >= p1.x ? 1 : -1;
            ctx.moveTo(p2.x - hDir * 5, midY - 3.5);
            ctx.lineTo(p2.x, midY);
            ctx.lineTo(p2.x - hDir * 5, midY + 3.5);
            ctx.stroke();
          }
          if (boxH >= 12) {
            ctx.beginPath();
            ctx.moveTo(midX, p1.y);
            ctx.lineTo(midX, p2.y);
            const vDir = p2.y >= p1.y ? 1 : -1;
            ctx.moveTo(midX - 3.5, p2.y - vDir * 5);
            ctx.lineTo(midX, p2.y);
            ctx.lineTo(midX + 3.5, p2.y - vDir * 5);
            ctx.stroke();
          }

          // Floating summary badge
          const sign = m.priceDiff >= 0 ? "+" : "";
          const maxFrac = Math.abs(d.points[0].price) >= 10000 ? 0 : 2;
          const diffStr = m.priceDiff.toLocaleString(undefined, { maximumFractionDigits: maxFrac });
          const line1 = `${sign}${diffStr} (${sign}${m.pctChange.toFixed(2)}%)`;
          const line2 = `${m.bars}봉 · ${m.calendarDays}일`;

          ctx.font = "bold 11px monospace";
          const w1 = ctx.measureText(line1).width;
          ctx.font = "10px monospace";
          const w2 = ctx.measureText(line2).width;
          const padX = 8;
          const badgeW = Math.max(w1, w2) + padX * 2;
          const badgeH = 34;
          const rawBadgeX = midX - badgeW / 2;
          const rawBadgeY = m.isUp ? topY - badgeH - 6 : botY + 6;
          const badgeX = Math.max(4, Math.min(mediaSize.width - badgeW - 4, rawBadgeX));
          const badgeY = Math.max(4, Math.min(mediaSize.height - badgeH - 4, rawBadgeY));

          ctx.fillStyle = badgeBg;
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (typeof ctx.roundRect === "function") {
            ctx.roundRect(badgeX, badgeY, badgeW, badgeH, 5);
          } else {
            ctx.rect(badgeX, badgeY, badgeW, badgeH);
          }
          ctx.fill();
          ctx.stroke();

          ctx.textAlign = "center";
          ctx.textBaseline = "top";
          ctx.font = "bold 11px monospace";
          ctx.fillStyle = "#ffffff";
          ctx.fillText(line1, badgeX + badgeW / 2, badgeY + 5);
          ctx.font = "10px monospace";
          ctx.fillStyle = subTextColor;
          ctx.fillText(line2, badgeX + badgeW / 2, badgeY + 19);
          ctx.restore();

          ctx.strokeStyle = strokeColor;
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

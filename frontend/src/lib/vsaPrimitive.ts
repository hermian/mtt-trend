import {
  ISeriesPrimitive,
  SeriesAttachedParameter,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  PrimitivePaneViewZOrder,
  Time,
  IChartApi,
  ISeriesApi,
  SeriesType,
} from "lightweight-charts";
import type { VsaSegment } from "./vsa";
import type { CanvasRenderingTarget2D } from "./hlcBarPrimitive";

class VsaPaneRenderer implements IPrimitivePaneRenderer {
  private _segments: VsaSegment[];
  private _chart: IChartApi | null;
  private _series: ISeriesApi<SeriesType, Time> | null;
  private _visible: boolean;
  private _isLight: boolean;

  constructor(
    segments: VsaSegment[],
    chart: IChartApi | null,
    series: ISeriesApi<SeriesType, Time> | null,
    visible: boolean,
    isLight: boolean
  ) {
    this._segments = segments;
    this._chart = chart;
    this._series = series;
    this._visible = visible;
    this._isLight = isLight;
  }

  draw(target: CanvasRenderingTarget2D): void {
    if (!this._visible || !this._chart || !this._series || this._segments.length === 0) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const timeScale = this._chart!.timeScale();
      const series = this._series!;

      ctx.save();
      for (const seg of this._segments) {
        const y = series.priceToCoordinate(seg.price);
        if (y === null || !Number.isFinite(y) || y < -20 || y > mediaSize.height + 20) continue;

        const x1Raw = timeScale.timeToCoordinate(seg.startTime as Time);
        const x2Raw = timeScale.timeToCoordinate(seg.endTime as Time);
        if (x1Raw === null && x2Raw === null) continue;

        const x1 = x1Raw !== null ? x1Raw : 0;
        let x2 = x2Raw !== null ? x2Raw : mediaSize.width;
        if (seg.active && x2Raw !== null) {
          x2 = Math.min(mediaSize.width - 4, x2Raw + 28);
        }
        if (x2 < 0 || x1 > mediaSize.width) continue;

        const drawX1 = Math.max(0, x1);
        const drawX2 = Math.min(mediaSize.width, Math.max(drawX1 + 6, x2));

        let color: string;
        let dash: number[];
        if (seg.kind === "confirm_long") {
          color = this._isLight ? "#ea580c" : "#fb923c";
          dash = [4, 3];
        } else if (seg.kind === "stop_long") {
          color = this._isLight ? "#dc2626" : "#f43f5e";
          dash = [2, 3];
        } else if (seg.kind === "confirm_short") {
          color = this._isLight ? "#7e22ce" : "#c084fc";
          dash = [4, 3];
        } else {
          color = this._isLight ? "#b45309" : "#fbbf24";
          dash = [2, 3];
        }

        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.globalAlpha = seg.active ? 0.95 : 0.6;
        ctx.lineWidth = seg.active ? 1.75 : 1.15;
        ctx.setLineDash(dash);
        ctx.moveTo(drawX1, Math.round(y) + 0.5);
        ctx.lineTo(drawX2, Math.round(y) + 0.5);
        ctx.stroke();

        // Small endpoint dot on active line for quick visual anchor
        if (seg.active) {
          ctx.setLineDash([]);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(drawX2, Math.round(y) + 0.5, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    });
  }
}

class VsaPaneView implements IPrimitivePaneView {
  private _source: VsaPrimitive;

  constructor(source: VsaPrimitive) {
    this._source = source;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return "normal";
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new VsaPaneRenderer(
      this._source.segments,
      this._source.chart,
      this._source.series,
      this._source.visible,
      this._source.isLight
    );
  }
}

export class VsaPrimitive implements ISeriesPrimitive<Time> {
  public segments: VsaSegment[] = [];
  public visible = false;
  public isLight = false;
  public chart: IChartApi | null = null;
  public series: ISeriesApi<SeriesType, Time> | null = null;
  private _requestUpdate?: () => void;
  private _paneViews: VsaPaneView[];

  constructor() {
    this._paneViews = [new VsaPaneView(this)];
  }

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
    return this._paneViews;
  }

  setData(segments: VsaSegment[], visible: boolean, isLight: boolean): void {
    this.segments = segments;
    this.visible = visible;
    this.isLight = isLight;
    this._requestUpdate?.();
  }
}

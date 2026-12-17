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

export interface CanvasRenderingTarget2D {
  useMediaCoordinateSpace(
    cb: (scope: {
      context: CanvasRenderingContext2D;
      mediaSize: { width: number; height: number };
    }) => void
  ): void;
  useBitmapCoordinateSpace?(
    cb: (scope: {
      context: CanvasRenderingContext2D;
      bitmapSize: { width: number; height: number };
    }) => void
  ): void;
}

export interface EmaBandItem {
  time: string;
  ema20: number;
  ema40: number;
}

const BULL_FILL = "rgba(244, 114, 182, 0.28)"; // Pink (20 EMA >= 40 EMA)
const BEAR_FILL = "rgba(56, 189, 248, 0.28)"; // Sky-blue (20 EMA < 40 EMA)

class EmaBandPaneRenderer implements IPrimitivePaneRenderer {
  private _data: EmaBandItem[];
  private _chart: IChartApi | null;
  private _series: ISeriesApi<SeriesType, Time> | null;
  private _visible: boolean;

  constructor(
    data: EmaBandItem[],
    chart: IChartApi | null,
    series: ISeriesApi<SeriesType, Time> | null,
    visible: boolean
  ) {
    this._data = data;
    this._chart = chart;
    this._series = series;
    this._visible = visible;
  }

  draw(target: CanvasRenderingTarget2D): void {
    if (!this._visible || !this._chart || !this._series || this._data.length < 2) {
      return;
    }

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const timeScale = this._chart!.timeScale();
      const series = this._series!;

      let currentBull: boolean | null = null;
      let segment: { x: number; y20: number; y40: number }[] = [];
      let prevPt: { x: number; y20: number; y40: number; diff: number } | null = null;

      const flushSegment = () => {
        if (segment.length < 2 || currentBull === null) {
          segment = [];
          return;
        }
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(segment[0].x, segment[0].y20);
        for (let i = 1; i < segment.length; i++) {
          ctx.lineTo(segment[i].x, segment[i].y20);
        }
        for (let i = segment.length - 1; i >= 0; i--) {
          ctx.lineTo(segment[i].x, segment[i].y40);
        }
        ctx.closePath();
        ctx.fillStyle = currentBull ? BULL_FILL : BEAR_FILL;
        ctx.fill();
        ctx.restore();
        segment = [];
      };

      for (let i = 0; i < this._data.length; i++) {
        const item = this._data[i];
        const x = timeScale.timeToCoordinate(item.time as unknown as Time);
        const y20 = x !== null ? series.priceToCoordinate(item.ema20) : null;
        const y40 = x !== null ? series.priceToCoordinate(item.ema40) : null;

        if (x === null || y20 === null || y40 === null) {
          flushSegment();
          currentBull = null;
          prevPt = null;
          continue;
        }

        const diff = item.ema20 - item.ema40;
        const isBull = diff >= 0;

        if (currentBull !== null && currentBull !== isBull && prevPt !== null) {
          const denom = prevPt.diff - diff;
          const t = denom !== 0 ? Math.max(0, Math.min(1, prevPt.diff / denom)) : 0.5;
          const crossX = prevPt.x + (x - prevPt.x) * t;
          const crossY = prevPt.y20 + (y20 - prevPt.y20) * t;
          segment.push({ x: crossX, y20: crossY, y40: crossY });
          flushSegment();
          currentBull = isBull;
          segment.push({ x: crossX, y20: crossY, y40: crossY });
        } else if (currentBull === null) {
          currentBull = isBull;
        }

        segment.push({ x, y20, y40 });
        prevPt = { x, y20, y40, diff };
      }

      flushSegment();
    });
  }
}

class EmaBandPaneView implements IPrimitivePaneView {
  private _source: EmaBandPrimitive;

  constructor(source: EmaBandPrimitive) {
    this._source = source;
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new EmaBandPaneRenderer(
      this._source.data,
      this._source.chart,
      this._source.series,
      this._source.visible
    );
  }

  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }
}

/**
 * Lightweight-charts primitive filling the band between 20 EMA and 40 EMA.
 * Pink when 20 EMA >= 40 EMA, sky-blue when 20 EMA < 40 EMA.
 */
export class EmaBandPrimitive implements ISeriesPrimitive<Time> {
  private _data: EmaBandItem[] = [];
  private _visible = true;
  private _chart: IChartApi | null = null;
  private _series: ISeriesApi<SeriesType, Time> | null = null;
  private _requestUpdate?: () => void;
  private _paneView: EmaBandPaneView;

  constructor() {
    this._paneView = new EmaBandPaneView(this);
  }

  get data(): EmaBandItem[] {
    return this._data;
  }

  get chart(): IChartApi | null {
    return this._chart;
  }

  get series(): ISeriesApi<SeriesType, Time> | null {
    return this._series;
  }

  get visible(): boolean {
    return this._visible;
  }

  setData(data: EmaBandItem[]): void {
    this._data = data;
    this._requestUpdate?.();
  }

  setVisible(visible: boolean): void {
    this._visible = visible;
    this._requestUpdate?.();
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this._chart = param.chart;
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this._chart = null;
    this._series = null;
    this._requestUpdate = undefined;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return [this._paneView];
  }

  updateAllViews(): void {}
}

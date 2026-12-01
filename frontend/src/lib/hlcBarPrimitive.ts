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
    cb: (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => void
  ): void;
  useBitmapCoordinateSpace?(
    cb: (scope: { context: CanvasRenderingContext2D; bitmapSize: { width: number; height: number } }) => void
  ): void;
}

export interface HlcBarItem {
  time: string;
  high: number;
  low: number;
  close: number;
  open?: number;
  color: string;
}

class HlcBarPaneRenderer implements IPrimitivePaneRenderer {
  private _data: HlcBarItem[];
  private _chart: IChartApi | null;
  private _series: ISeriesApi<SeriesType, Time> | null;
  private _visible: boolean;

  constructor(
    data: HlcBarItem[],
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
    if (!this._visible || !this._chart || !this._series || this._data.length === 0) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const timeScale = this._chart!.timeScale();
      const series = this._series!;

      const visibleBars: {
        x: number;
        yHigh: number;
        yLow: number;
        yOpen: number;
        yClose: number;
        color: string;
      }[] = [];

      for (let i = 0; i < this._data.length; i++) {
        const item = this._data[i];
        const x = timeScale.timeToCoordinate(item.time as unknown as Time);
        if (x === null) continue;
        if (x < -30 || x > mediaSize.width + 30) continue;

        const yHigh = series.priceToCoordinate(item.high);
        const yLow = series.priceToCoordinate(item.low);
        const yClose = series.priceToCoordinate(item.close);
        const openVal = item.open !== undefined ? item.open : item.close;
        const yOpen = series.priceToCoordinate(openVal);

        if (yHigh === null || yLow === null || yClose === null || yOpen === null) continue;

        visibleBars.push({ x, yHigh, yLow, yOpen, yClose, color: item.color });
      }

      if (visibleBars.length === 0) return;

      // Estimate bar spacing between adjacent visible bars
      let barSpacing = 8;
      for (let i = 0; i < visibleBars.length - 1; i++) {
        const diff = Math.abs(visibleBars[i + 1].x - visibleBars[i].x);
        if (diff > 0.5) {
          barSpacing = diff;
          break;
        }
      }

      // IBD / William O'Neil style: crisp vertical bar & proportional ticks with clear gap between adjacent bars
      const barWidth = Math.max(1, Math.min(3.5, Math.round(barSpacing * 0.22 * 2) / 2));
      const maxSafeTick = Math.max(1, (barSpacing - barWidth) * 0.38);
      const tickLength = Math.max(1, Math.min(7, maxSafeTick, barSpacing * 0.32));

      ctx.save();
      ctx.lineCap = "butt";

      // Group by color for optimal batch canvas rendering
      const colorGroups = new Map<string, typeof visibleBars>();
      for (const bar of visibleBars) {
        let group = colorGroups.get(bar.color);
        if (!group) {
          group = [];
          colorGroups.set(bar.color, group);
        }
        group.push(bar);
      }

      colorGroups.forEach((bars, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = barWidth;
        ctx.beginPath();

        for (let i = 0; i < bars.length; i++) {
          const bar = bars[i];
          // Vertical bar (High to Low)
          ctx.moveTo(bar.x, bar.yHigh);
          ctx.lineTo(bar.x, bar.yLow);

          // Left tick (Open / Close level)
          ctx.moveTo(bar.x - tickLength, bar.yOpen);
          ctx.lineTo(bar.x, bar.yOpen);

          // Right tick (Close level)
          ctx.moveTo(bar.x, bar.yClose);
          ctx.lineTo(bar.x + tickLength, bar.yClose);
        }

        ctx.stroke();
      });

      ctx.restore();
    });
  }
}

class HlcBarPaneView implements IPrimitivePaneView {
  private _source: HlcBarPrimitive;

  constructor(source: HlcBarPrimitive) {
    this._source = source;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return "normal";
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new HlcBarPaneRenderer(
      this._source.data,
      this._source.chart,
      this._source.series,
      this._source.visible
    );
  }
}

export class HlcBarPrimitive implements ISeriesPrimitive<Time> {
  private _data: HlcBarItem[] = [];
  private _visible: boolean = false;
  private _chart: IChartApi | null = null;
  private _series: ISeriesApi<SeriesType, Time> | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _paneViews: HlcBarPaneView[];

  constructor() {
    this._paneViews = [new HlcBarPaneView(this)];
  }

  get data(): HlcBarItem[] {
    return this._data;
  }

  get visible(): boolean {
    return this._visible;
  }

  get chart(): IChartApi | null {
    return this._chart;
  }

  get series(): ISeriesApi<SeriesType, Time> | null {
    return this._series;
  }

  setData(data: HlcBarItem[]): void {
    this._data = data;
    this.requestUpdate();
  }

  setVisible(visible: boolean): void {
    this._visible = visible;
    this.requestUpdate();
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this._chart = param.chart;
    this._series = param.series;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this._chart = null;
    this._series = null;
    this._requestUpdate = null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }

  updateAllViews(): void {
    // Views are drawn dynamically on draw()
  }

  private requestUpdate(): void {
    if (this._requestUpdate) {
      this._requestUpdate();
    }
  }
}

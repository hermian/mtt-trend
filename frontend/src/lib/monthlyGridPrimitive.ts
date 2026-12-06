import {
  ISeriesPrimitive,
  SeriesAttachedParameter,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  PrimitivePaneViewZOrder,
  Time,
  IChartApi,
} from "lightweight-charts";

export interface CanvasRenderingTarget2D {
  useMediaCoordinateSpace(
    cb: (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => void
  ): void;
}

export interface MonthlyGridItem {
  time: string;
  isYearStart?: boolean;
}

class MonthlyGridPaneRenderer implements IPrimitivePaneRenderer {
  private _data: MonthlyGridItem[];
  private _chart: IChartApi | null;
  private _visible: boolean;
  private _isLight: boolean;
  private _prominent: boolean;

  constructor(
    data: MonthlyGridItem[],
    chart: IChartApi | null,
    visible: boolean,
    isLight: boolean,
    prominent: boolean
  ) {
    this._data = data;
    this._chart = chart;
    this._visible = visible;
    this._isLight = isLight;
    this._prominent = prominent;
  }

  draw(target: CanvasRenderingTarget2D): void {
    if (!this._visible || !this._chart || this._data.length === 0) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const timeScale = this._chart!.timeScale();

      const monthXs: number[] = [];
      const yearXs: number[] = [];

      for (let i = 0; i < this._data.length; i++) {
        const item = this._data[i];
        const x = timeScale.timeToCoordinate(item.time as unknown as Time);
        if (x === null || x < -2 || x > mediaSize.width + 2) continue;
        const alignedX = Math.round(x) + 0.5;
        if (item.isYearStart) {
          yearXs.push(alignedX);
        } else {
          monthXs.push(alignedX);
        }
      }

      if (monthXs.length === 0 && yearXs.length === 0) return;

      ctx.save();
      ctx.lineWidth = 1;

      if (monthXs.length > 0) {
        ctx.strokeStyle = this._prominent
          ? this._isLight
            ? "rgba(71, 85, 105, 0.40)"
            : "rgba(148, 163, 184, 0.38)"
          : this._isLight
            ? "rgba(100, 116, 139, 0.28)"
            : "rgba(148, 163, 184, 0.24)";
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        for (let i = 0; i < monthXs.length; i++) {
          ctx.moveTo(monthXs[i], 0);
          ctx.lineTo(monthXs[i], mediaSize.height);
        }
        ctx.stroke();
      }

      if (yearXs.length > 0) {
        ctx.strokeStyle = this._prominent
          ? this._isLight
            ? "rgba(30, 41, 59, 0.55)"
            : "rgba(203, 213, 225, 0.58)"
          : this._isLight
            ? "rgba(71, 85, 105, 0.42)"
            : "rgba(148, 163, 184, 0.42)";
        ctx.setLineDash([]);
        ctx.beginPath();
        for (let i = 0; i < yearXs.length; i++) {
          ctx.moveTo(yearXs[i], 0);
          ctx.lineTo(yearXs[i], mediaSize.height);
        }
        ctx.stroke();
      }

      ctx.restore();
    });
  }
}

class MonthlyGridPaneView implements IPrimitivePaneView {
  private _source: MonthlyGridPrimitive;

  constructor(source: MonthlyGridPrimitive) {
    this._source = source;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }

  renderer(): IPrimitivePaneRenderer | null {
    return new MonthlyGridPaneRenderer(
      this._source.data,
      this._source.chart,
      this._source.visible,
      this._source.isLight,
      this._source.prominent
    );
  }
}

export class MonthlyGridPrimitive implements ISeriesPrimitive<Time> {
  private _data: MonthlyGridItem[] = [];
  private _visible: boolean = false;
  private _isLight: boolean = false;
  private _prominent: boolean = false;
  private _chart: IChartApi | null = null;
  private _requestUpdate: (() => void) | null = null;
  private _paneViews: MonthlyGridPaneView[];

  constructor() {
    this._paneViews = [new MonthlyGridPaneView(this)];
  }

  get data(): MonthlyGridItem[] {
    return this._data;
  }

  get visible(): boolean {
    return this._visible;
  }

  get isLight(): boolean {
    return this._isLight;
  }

  get prominent(): boolean {
    return this._prominent;
  }

  get chart(): IChartApi | null {
    return this._chart;
  }

  setData(data: MonthlyGridItem[]): void {
    this._data = data;
    this.requestUpdate();
  }

  setVisible(visible: boolean): void {
    this._visible = visible;
    this.requestUpdate();
  }

  setLightTheme(isLight: boolean): void {
    this._isLight = isLight;
    this.requestUpdate();
  }

  setProminent(prominent: boolean): void {
    this._prominent = prominent;
    this.requestUpdate();
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this._chart = param.chart;
    this._requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this._chart = null;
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

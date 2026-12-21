"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createChart,
  IChartApi,
  ISeriesApi,
  ColorType,
  CandlestickSeries,
  BarSeries,
  LineSeries,
  BaselineSeries,
  HistogramSeries,
  LineStyle,
  PriceScaleMode,
} from "lightweight-charts";
import type {
  AvwapPoint,
  ChartDrawingPoint,
  ChartDrawingResponse,
  ChartDrawingType,
} from "@/lib/api";
import {
  ChartDrawingPrimitive,
  MAX_FUTURE_BARS,
  computeDraggedPoints,
  hitTestDrawing,
  hitTestDrawingDetail,
  logicalIndexToDate,
  resolveDateForTimeScale,
  resolveDateIndex,
  resolveLogicalIndex,
  type DragPointSnapshot,
} from "@/lib/drawingPrimitive";
import { calculateEma } from "@/lib/ema";
import { EmaBandPrimitive, type EmaBandItem } from "@/lib/emaBandPrimitive";
import { HlcBarPrimitive, type HlcBarItem } from "@/lib/hlcBarPrimitive";
import { calculateMacd } from "@/lib/macd";
import { AvwapNoteOverlays, type NoteScreenPos } from "./AvwapNoteOverlays";
import { toChartTime, toFiniteNumber } from "./_lib/chartTime";

export interface KojiroChartProps {
  points: AvwapPoint[];
  chartType: "candle" | "hlc";
  priceScaleMode: "log" | "linear";
  symbolLabel: string;
  interval: string;
  showAmount?: boolean;
  amountUnit?: string;
  isEokUnit?: boolean;
  isMobile?: boolean;
  drawings?: ChartDrawingResponse[];
  activeDrawingTool?: ChartDrawingType | null;
  drawingColor?: string;
  selectedDrawingId?: string | null;
  draftDrawingPoints?: ChartDrawingPoint[];
  editingNoteId?: string | null;
  latestAtr10?: number | null;
  currentTarget?: string;
  onSetActiveDrawingTool?: (tool: ChartDrawingType | null) => void;
  onSetDraftDrawingPoints?: (pts: ChartDrawingPoint[]) => void;
  onSelectDrawing?: (id: string | null) => void;
  onCreateDrawing?: (tool: ChartDrawingType, points: ChartDrawingPoint[]) => void;
  onUpdateDrawingPoints?: (drawingId: string, points: ChartDrawingPoint[]) => void;
  onSetEditingNoteId?: (id: string | null) => void;
  onToggleNoteCollapse?: (note: ChartDrawingResponse) => void;
  onSaveNoteText?: (note: ChartDrawingResponse, text: string) => void;
  onDeleteDrawing?: (id: string) => void;
}

type PanelId = "mdd" | "main" | "volume" | "amount" | "macd0" | "macd1" | "macd2";

interface PanelSpec {
  id: PanelId;
  label: string;
  height: number;
}

const BASE_PANELS_BEFORE_AMOUNT: PanelSpec[] = [
  { id: "mdd", label: "MDD (52주)", height: 90 },
  { id: "main", label: "고지로 대순환 (EMA 5 · 20 · 40)", height: 360 },
  { id: "volume", label: "거래량 (V)", height: 90 },
];

const BASE_PANELS_AFTER_AMOUNT: PanelSpec[] = [
  { id: "macd0", label: "MACD0 (5, 20, 9)", height: 110 },
  { id: "macd1", label: "MACD1 (5, 40, 9)", height: 110 },
  { id: "macd2", label: "MACD2 (20, 40, 9)", height: 110 },
];

const EMA_COLORS = {
  ema5: "#facc15",  // 단기선 (Yellow)
  ema20: "#ec4899", // 중기선 (Pink)
  ema40: "#38bdf8", // 장기선 (Sky-blue)
};

interface HoveredInfo {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  changePct: number | null;
  volume: number;
  volMa50: number | null;
  amount: number | null;
  amountSma50: number | null;
  mdd: number | null;
  ema5: number | null;
  ema20: number | null;
  ema40: number | null;
  macd0: { macd: number; signal: number; histogram: number; color: string } | null;
  macd1: { macd: number; signal: number; histogram: number; color: string } | null;
  macd2: { macd: number; signal: number; histogram: number; color: string } | null;
}

function buildHoverInfo(
  time: string,
  pt: AvwapPoint,
  volMa50Map: Map<string, number>,
  ema5Map: Map<string, number>,
  ema20Map: Map<string, number>,
  ema40Map: Map<string, number>,
  macd0Map: Map<string, { macd: number; signal: number; histogram: number; color: string }>,
  macd1Map: Map<string, { macd: number; signal: number; histogram: number; color: string }>,
  macd2Map: Map<string, { macd: number; signal: number; histogram: number; color: string }>
): HoveredInfo {
  return {
    time,
    open: pt.open,
    high: pt.high,
    low: pt.low,
    close: pt.close,
    changePct: pt.change_pct ?? null,
    volume: pt.volume,
    volMa50: volMa50Map.get(time) ?? null,
    amount: pt.amount ?? null,
    amountSma50: pt.amount_sma50 ?? null,
    mdd: pt.mdd ?? null,
    ema5: ema5Map.get(time) ?? null,
    ema20: ema20Map.get(time) ?? null,
    ema40: ema40Map.get(time) ?? null,
    macd0: macd0Map.get(time) ?? null,
    macd1: macd1Map.get(time) ?? null,
    macd2: macd2Map.get(time) ?? null,
  };
}

/**
 * Standalone Kojiro (고지로 실전추세 매매법 / 대순환분석) chart:
 * MDD -> OHLC (Candle or HLC O'Neil + EMA 5/20/40 + 20/40 band) -> Volume -> MACD0 -> MACD1 -> MACD2.
 */
export function KojiroChart({
  points,
  chartType,
  priceScaleMode,
  symbolLabel,
  interval,
  showAmount = false,
  amountUnit = "조원",
  isEokUnit = false,
  isMobile = false,
  drawings = [],
  activeDrawingTool = null,
  drawingColor = "#38bdf8",
  selectedDrawingId = null,
  draftDrawingPoints = [],
  editingNoteId = null,
  latestAtr10 = null,
  currentTarget = "",
  onSetActiveDrawingTool,
  onSetDraftDrawingPoints,
  onSelectDrawing,
  onCreateDrawing,
  onUpdateDrawingPoints,
  onSetEditingNoteId,
  onToggleNoteCollapse,
  onSaveNoteText,
  onDeleteDrawing,
}: KojiroChartProps) {
  const isLight = chartType === "hlc";
  const panels = useMemo<PanelSpec[]>(
    () => [
      ...BASE_PANELS_BEFORE_AMOUNT,
      ...(showAmount
        ? [{ id: "amount" as const, label: `거래대금 (${amountUnit}) & SMA50`, height: 110 }]
        : []),
      ...BASE_PANELS_AFTER_AMOUNT,
    ],
    [showAmount, amountUnit]
  );
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const verticalGuideRef = useRef<HTMLDivElement>(null);
  const panelContainersRef = useRef<Map<PanelId, HTMLDivElement>>(new Map());
  const chartsRef = useRef<Map<PanelId, IChartApi>>(new Map());
  const isSyncingRangeRef = useRef(false);
  const isSyncingCrosshairRef = useRef(false);

  const drawingPrimitiveRef = useRef<ChartDrawingPrimitive | null>(null);
  const mainPriceSeriesRef = useRef<ISeriesApi<any> | null>(null);
  const sortedDatesRef = useRef<string[]>([]);
  const drawingsRef = useRef<ChartDrawingResponse[]>(drawings);
  const activeDrawingToolRef = useRef<ChartDrawingType | null>(activeDrawingTool);
  const drawingColorRef = useRef<string>(drawingColor);
  const selectedDrawingIdRef = useRef<string | null>(selectedDrawingId);
  const draftDrawingPointsRef = useRef<ChartDrawingPoint[]>(draftDrawingPoints);
  const latestAtr10Ref = useRef<number | null>(latestAtr10);
  const currentTargetRef = useRef<string>(currentTarget);
  const callbacksRef = useRef({
    onSetActiveDrawingTool,
    onSetDraftDrawingPoints,
    onSelectDrawing,
    onCreateDrawing,
    onUpdateDrawingPoints,
  });

  drawingsRef.current = drawings;
  activeDrawingToolRef.current = activeDrawingTool;
  drawingColorRef.current = drawingColor;
  selectedDrawingIdRef.current = selectedDrawingId;
  draftDrawingPointsRef.current = draftDrawingPoints;
  latestAtr10Ref.current = latestAtr10;
  currentTargetRef.current = currentTarget;
  callbacksRef.current = {
    onSetActiveDrawingTool,
    onSetDraftDrawingPoints,
    onSelectDrawing,
    onCreateDrawing,
    onUpdateDrawingPoints,
  };

  const [hovered, setHovered] = useState<HoveredInfo | null>(null);
  const [notePositions, setNotePositions] = useState<Record<string, NoteScreenPos>>({});

  const syncNotePositions = useCallback(() => {
    const mainChart = chartsRef.current.get("main");
    const priceSeries = mainPriceSeriesRef.current;
    const notes = drawingsRef.current.filter((d) => d.drawing_type === "note" && d.points.length > 0);
    if (!mainChart || !priceSeries || notes.length === 0) {
      setNotePositions((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      return;
    }
    const next: Record<string, NoteScreenPos> = {};
    const timeScale = mainChart.timeScale();
    const dates = sortedDatesRef.current;
    for (const note of notes) {
      const pt = note.points[0];
      const mapped = resolveDateForTimeScale(pt.time, dates);
      const x = timeScale.timeToCoordinate(mapped as any);
      const y = priceSeries.priceToCoordinate(pt.price);
      if (x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y)) {
        next[note.id] = { x, y };
      }
    }
    setNotePositions(next);
  }, []);

  const prepared = useMemo(() => {
    const dedup = new Map<string, AvwapPoint>();
    for (const pt of points) {
      const t = toChartTime(pt.date);
      if (!t) continue;
      if (toFiniteNumber(pt.close) === null) continue;
      dedup.set(t, pt);
    }
    const sorted = Array.from(dedup.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([time, pt]) => ({ time, pt }));

    const closeInputs = sorted.map(({ time, pt }) => ({ time, close: pt.close }));
    const ema5 = calculateEma(closeInputs, 5);
    const ema20 = calculateEma(closeInputs, 20);
    const ema40 = calculateEma(closeInputs, 40);

    const ema5Map = new Map(ema5.map((p) => [p.time, p.value]));
    const ema20Map = new Map(ema20.map((p) => [p.time, p.value]));
    const ema40Map = new Map(ema40.map((p) => [p.time, p.value]));

    // Volume 50MA (SMA 50)
    const volMa50: { time: string; value: number }[] = [];
    const volMa50Map = new Map<string, number>();
    let volSum = 0;
    for (let i = 0; i < sorted.length; i++) {
      volSum += sorted[i].pt.volume;
      if (i >= 50) volSum -= sorted[i - 50].pt.volume;
      const denom = Math.min(i + 1, 50);
      const maVal = volSum / denom;
      volMa50.push({ time: sorted[i].time, value: maVal });
      volMa50Map.set(sorted[i].time, maVal);
    }

    const bandData: EmaBandItem[] = sorted.map(({ time }) => ({
      time,
      ema20: ema20Map.get(time) ?? 0,
      ema40: ema40Map.get(time) ?? 0,
    }));

    const macd0 = calculateMacd(closeInputs, { fastPeriod: 5, slowPeriod: 20, signalPeriod: 9 });
    const macd1 = calculateMacd(closeInputs, { fastPeriod: 5, slowPeriod: 40, signalPeriod: 9 });
    const macd2 = calculateMacd(closeInputs, { fastPeriod: 20, slowPeriod: 40, signalPeriod: 9 });

    const macd0Map = new Map(macd0.points.map((p) => [p.time, p]));
    const macd1Map = new Map(macd1.points.map((p) => [p.time, p]));
    const macd2Map = new Map(macd2.points.map((p) => [p.time, p]));
    const pointByTime = new Map(sorted.map(({ time, pt }) => [time, pt]));

    const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
    const latestInfo = latest
      ? buildHoverInfo(
          latest.time,
          latest.pt,
          volMa50Map,
          ema5Map,
          ema20Map,
          ema40Map,
          macd0Map,
          macd1Map,
          macd2Map
        )
      : null;

    return {
      sorted,
      ema5,
      ema20,
      ema40,
      volMa50,
      volMa50Map,
      bandData,
      macd0,
      macd1,
      macd2,
      ema5Map,
      ema20Map,
      ema40Map,
      macd0Map,
      macd1Map,
      macd2Map,
      pointByTime,
      latestInfo,
    };
  }, [points]);

  useEffect(() => {
    const scrollArea = scrollAreaRef.current;
    if (!scrollArea || prepared.sorted.length === 0) return;

    const chartBg = isLight ? "#ffffff" : "#0b0f19";
    const textColor = isLight ? "#374151" : "#9ca3af";
    const gridColor = isLight ? "rgba(229, 231, 235, 0.8)" : "rgba(31, 41, 55, 0.55)";
    const borderColor = isLight ? "#d1d5db" : "#1f2937";
    const crosshairColor = isLight ? "#6b7280" : "#4b5563";

    const createdCharts = new Map<PanelId, IChartApi>();
    const mainSeriesByPanel = new Map<PanelId, ISeriesApi<any>>();
    let cleanupDrawingDrag: (() => void) | null = null;

    const syncRightWidths = () => {
      let maxWidth = isMobile ? 56 : 72;
      createdCharts.forEach((c) => {
        try {
          const w = c.priceScale("right").width();
          if (w > maxWidth) maxWidth = w;
        } catch {}
      });
      createdCharts.forEach((c) => {
        try {
          c.priceScale("right").applyOptions({ minimumWidth: maxWidth });
        } catch {}
      });
    };

    const addMacdPanelSeries = (
      chart: IChartApi,
      macdResult: ReturnType<typeof calculateMacd>
    ) => {
      const macdFormat = {
        type: "custom" as const,
        formatter: (price: number) => price.toFixed(2),
        minMove: 0.01,
      };
      const histSeries = chart.addSeries(HistogramSeries, {
        priceFormat: macdFormat,
        priceLineVisible: false,
        lastValueVisible: false,
        base: 0,
      });
      histSeries.createPriceLine({
        price: 0,
        color: "rgba(100, 116, 139, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        lineVisible: true,
        axisLabelVisible: false,
        title: "",
      });
      histSeries.setData(macdResult.histogramSeries as any);

      const macdLine = chart.addSeries(LineSeries, {
        color: isLight ? "#111827" : "#3b82f6",
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        priceFormat: macdFormat,
        priceLineVisible: false,
        lastValueVisible: true,
      });
      macdLine.setData(macdResult.macdSeries as any);

      const sigLine = chart.addSeries(LineSeries, {
        color: "#f97316",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        priceFormat: macdFormat,
        priceLineVisible: false,
        lastValueVisible: true,
      });
      sigLine.setData(macdResult.signalSeries as any);
      return histSeries;
    };

    panels.forEach((panel, idx) => {
      const container = panelContainersRef.current.get(panel.id);
      if (!container) return;

      const isLast = idx === panels.length - 1;
      const chart = createChart(container, {
        width: container.clientWidth || 800,
        height: panel.height,
        layout: {
          background: { type: ColorType.Solid, color: chartBg },
          textColor,
          fontSize: isMobile ? 10 : 11,
        },
        grid: {
          vertLines: { color: gridColor },
          horzLines: { color: gridColor },
        },
        crosshair: {
          mode: 0,
          vertLine: {
            color: crosshairColor,
            width: 1,
            style: LineStyle.Dashed,
            labelVisible: isLast,
          },
          horzLine: {
            color: crosshairColor,
            width: 1,
            style: LineStyle.Dashed,
            labelVisible: true,
          },
        },
        leftPriceScale: { visible: false },
        rightPriceScale: {
          visible: true,
          borderColor,
          minimumWidth: isMobile ? 56 : 72,
          mode:
            panel.id === "main" && priceScaleMode === "log"
              ? PriceScaleMode.Logarithmic
              : PriceScaleMode.Normal,
        },
        timeScale: {
          visible: isLast,
          borderColor,
          timeVisible: false,
          rightOffset: 25,
          barSpacing: isMobile ? 5 : 7,
        },
      });

      createdCharts.set(panel.id, chart);

      if (panel.id === "mdd") {
        const mddSeries = chart.addSeries(BaselineSeries, {
          baseValue: { type: "price", price: 0 },
          topLineColor: "#38bdf8",
          bottomLineColor: "#38bdf8",
          topFillColor1: "rgba(56, 189, 248, 0)",
          topFillColor2: "rgba(56, 189, 248, 0)",
          bottomFillColor1: "rgba(56, 189, 248, 0.35)",
          bottomFillColor2: "rgba(56, 189, 248, 0.08)",
          lineWidth: 2,
          priceFormat: {
            type: "custom",
            formatter: (price: number) => `${price.toFixed(1)}%`,
            minMove: 0.1,
          },
          priceLineVisible: false,
          lastValueVisible: true,
        });
        mddSeries.createPriceLine({
          price: 0,
          color: "rgba(148, 163, 184, 0.6)",
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: false,
          title: "",
        });
        mddSeries.setData(
          prepared.sorted
            .filter(({ pt }) => pt.mdd != null && Number.isFinite(pt.mdd))
            .map(({ time, pt }) => ({ time: time as any, value: pt.mdd as number }))
        );
        mainSeriesByPanel.set("mdd", mddSeries);
      } else if (panel.id === "main") {
        const isHlc = chartType === "hlc";
        const priceSeries = isHlc
          ? chart.addSeries(BarSeries, {
              upColor: "transparent",
              downColor: "transparent",
              openVisible: false,
              thinBars: true,
              priceLineVisible: false,
              lastValueVisible: true,
            })
          : chart.addSeries(CandlestickSeries, {
              upColor: "#ef4444",
              downColor: "#3b82f6",
              borderUpColor: "#ef4444",
              borderDownColor: "#3b82f6",
              wickUpColor: "#ef4444",
              wickDownColor: "#3b82f6",
              priceLineVisible: false,
              lastValueVisible: true,
            });

        priceSeries.setData(
          prepared.sorted.map(({ time, pt }) => ({
            time: time as any,
            open: pt.open,
            high: pt.high,
            low: pt.low,
            close: pt.close,
          }))
        );

        const emaBand = new EmaBandPrimitive();
        priceSeries.attachPrimitive(emaBand);
        emaBand.setData(prepared.bandData);
        emaBand.setVisible(true);

        if (isHlc) {
          const hlcBar = new HlcBarPrimitive();
          priceSeries.attachPrimitive(hlcBar);
          const hlcItems: HlcBarItem[] = prepared.sorted.map(({ time, pt }, i) => {
            const prevClose = i > 0 ? prepared.sorted[i - 1].pt.close : pt.open;
            const isUp = pt.close >= prevClose;
            return {
              time,
              open: pt.open,
              high: pt.high,
              low: pt.low,
              close: pt.close,
              color: isUp ? "#111827" : "#dc2626",
            };
          });
          hlcBar.setData(hlcItems);
          hlcBar.setVisible(true);
        }

        const ema5Series = chart.addSeries(LineSeries, {
          color: isLight ? "#d97706" : EMA_COLORS.ema5,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        ema5Series.setData(prepared.ema5 as any);

        const ema20Series = chart.addSeries(LineSeries, {
          color: EMA_COLORS.ema20,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        ema20Series.setData(prepared.ema20 as any);

        const ema40Series = chart.addSeries(LineSeries, {
          color: EMA_COLORS.ema40,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        ema40Series.setData(prepared.ema40 as any);

        mainSeriesByPanel.set("main", priceSeries);
        mainPriceSeriesRef.current = priceSeries;
        sortedDatesRef.current = prepared.sorted.map((item) => item.time);

        const drawingPrim = new ChartDrawingPrimitive();
        priceSeries.attachPrimitive(drawingPrim);
        drawingPrimitiveRef.current = drawingPrim;
        drawingPrim.setState(
          drawingsRef.current,
          null,
          selectedDrawingIdRef.current,
          sortedDatesRef.current
        );

        // Drag-to-edit existing drawings (control-point handles & whole-body move)
        let isDraggingDrawing = false;
        let cancelActiveDrag: (() => void) | null = null;

        const handleDrawingHoverMove = (e: MouseEvent) => {
          if (isDraggingDrawing) return;
          if (activeDrawingToolRef.current || drawingsRef.current.length === 0) {
            if (container.style.cursor === "grab" || container.style.cursor === "move") {
              container.style.cursor = "";
            }
            return;
          }
          const rect = container.getBoundingClientRect();
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          const hit = hitTestDrawingDetail(
            px,
            py,
            drawingsRef.current,
            chart,
            priceSeries,
            sortedDatesRef.current,
            selectedDrawingIdRef.current
          );
          container.style.cursor = hit ? (hit.handleIndex !== null ? "grab" : "move") : "";
        };

        const handleDrawingMouseDown = (e: MouseEvent) => {
          if (e.button !== 0 || e.shiftKey || activeDrawingToolRef.current) return;
          if (drawingsRef.current.length === 0) return;
          const rect = container.getBoundingClientRect();
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          const paneWidth =
            typeof chart.timeScale().width === "function" ? chart.timeScale().width() : rect.width;
          if (px < 0 || px > paneWidth) return;

          const hit = hitTestDrawingDetail(
            px,
            py,
            drawingsRef.current,
            chart,
            priceSeries,
            sortedDatesRef.current,
            selectedDrawingIdRef.current
          );
          if (!hit) return;

          const targetDrawing = drawingsRef.current.find((d) => d.id === hit.drawingId);
          if (!targetDrawing) return;
          if (
            typeof chart.timeScale().coordinateToLogical !== "function" ||
            typeof (priceSeries as any).coordinateToPrice !== "function"
          ) {
            return;
          }
          const startLogical = chart.timeScale().coordinateToLogical(px);
          if (startLogical === null || !Number.isFinite(startLogical)) return;

          const dates = sortedDatesRef.current;
          const origPoints: DragPointSnapshot[] = [];
          for (const pt of targetDrawing.points) {
            const logicalIndex = resolveLogicalIndex(pt.time, dates);
            const y = priceSeries.priceToCoordinate(pt.price);
            if (logicalIndex < 0 || y === null || !Number.isFinite(y)) return;
            origPoints.push({ time: pt.time, price: pt.price, logicalIndex, y });
          }

          e.stopPropagation();
          e.preventDefault();

          callbacksRef.current.onSelectDrawing?.(targetDrawing.id);
          drawingPrim.setState(drawingsRef.current, null, targetDrawing.id, dates);

          isDraggingDrawing = true;
          container.style.cursor = "grabbing";

          const startClientX = e.clientX;
          const startClientY = e.clientY;
          const startY = py;
          let hasMoved = false;
          let latestPoints: ChartDrawingPoint[] | null = null;

          const onWindowMouseMove = (ev: MouseEvent) => {
            if (!hasMoved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < 3) {
              return;
            }
            const curRect = container.getBoundingClientRect();
            const curX = ev.clientX - curRect.left;
            const curY = ev.clientY - curRect.top;
            const curLogical = chart.timeScale().coordinateToLogical(curX);
            if (curLogical === null || !Number.isFinite(curLogical)) return;

            const nextPoints = computeDraggedPoints(
              targetDrawing.drawing_type,
              origPoints,
              hit.handleIndex,
              startLogical,
              startY,
              curLogical,
              curY,
              sortedDatesRef.current,
              (y) => (priceSeries as any).coordinateToPrice(y)
            );
            if (!nextPoints) return;

            hasMoved = true;
            latestPoints = nextPoints;
            const optimistic = drawingsRef.current.map((d) =>
              d.id === targetDrawing.id ? { ...d, points: nextPoints } : d
            );
            drawingPrim.setState(optimistic, null, targetDrawing.id, sortedDatesRef.current);
          };

          const finishDrag = (commit: boolean) => {
            window.removeEventListener("mousemove", onWindowMouseMove);
            window.removeEventListener("mouseup", onWindowMouseUp);
            window.removeEventListener("keydown", onWindowKeyDown, true);
            cancelActiveDrag = null;
            isDraggingDrawing = false;
            container.style.cursor = "";

            if (commit && hasMoved && latestPoints) {
              const committedPoints = latestPoints;
              const updatedList = drawingsRef.current.map((d) =>
                d.id === targetDrawing.id ? { ...d, points: committedPoints } : d
              );
              drawingsRef.current = updatedList;
              drawingPrim.setState(updatedList, null, targetDrawing.id, sortedDatesRef.current);
              callbacksRef.current.onUpdateDrawingPoints?.(targetDrawing.id, committedPoints);
            } else if (!commit) {
              drawingPrim.setState(
                drawingsRef.current,
                null,
                selectedDrawingIdRef.current,
                sortedDatesRef.current
              );
            }
          };

          const onWindowMouseUp = () => finishDrag(true);
          const onWindowKeyDown = (ev: KeyboardEvent) => {
            if (ev.key === "Escape") {
              ev.stopPropagation();
              finishDrag(false);
            }
          };

          cancelActiveDrag = () => finishDrag(false);
          window.addEventListener("mousemove", onWindowMouseMove);
          window.addEventListener("mouseup", onWindowMouseUp);
          window.addEventListener("keydown", onWindowKeyDown, true);
        };

        container.addEventListener("mousedown", handleDrawingMouseDown, true);
        container.addEventListener("mousemove", handleDrawingHoverMove);
        cleanupDrawingDrag = () => {
          cancelActiveDrag?.();
          container.removeEventListener("mousedown", handleDrawingMouseDown, true);
          container.removeEventListener("mousemove", handleDrawingHoverMove);
          container.style.cursor = "";
        };

        if (typeof chart.timeScale().subscribeVisibleTimeRangeChange === "function") {
          chart.timeScale().subscribeVisibleTimeRangeChange(() => {
            syncNotePositions();
          });
        }

        if (typeof (chart as any).subscribeClick === "function") {
          chart.subscribeClick((param) => {
            const dates = sortedDatesRef.current;
            let clickedDate: string | null =
              typeof param.time === "string"
                ? param.time
                : param.time && typeof param.time === "object" && "year" in param.time
                ? `${(param.time as any).year}-${String((param.time as any).month).padStart(2, "0")}-${String(
                    (param.time as any).day
                  ).padStart(2, "0")}`
                : null;

            const tool = activeDrawingToolRef.current;
            if (
              !clickedDate &&
              tool === "long_pos" &&
              param.point &&
              dates.length > 0 &&
              typeof chart.timeScale().coordinateToLogical === "function"
            ) {
              const logical = chart.timeScale().coordinateToLogical(param.point.x);
              if (logical !== null && Number.isFinite(logical)) {
                const targetIdx = Math.max(0, Math.min(dates.length - 1 + MAX_FUTURE_BARS, Math.round(logical)));
                clickedDate = logicalIndexToDate(targetIdx, dates);
              }
            }

            if (tool && clickedDate && param.point && typeof (priceSeries as any).coordinateToPrice === "function") {
              const price = (priceSeries as any).coordinateToPrice(param.point.y);
              if (price !== null && Number.isFinite(price)) {
                let nextPts: ChartDrawingPoint[];
                const needed =
                  tool === "hline" || tool === "note" || tool === "long_pos"
                    ? 1
                    : tool === "channel"
                    ? 3
                    : 2;
                if (tool === "long_pos") {
                  const entryPrice = Math.max(1, Math.round(price));
                  const atr = latestAtr10Ref.current ?? Math.max(1, entryPrice * 0.03);
                  const stopPrice = Math.max(1, Math.min(entryPrice - 1, Math.round(entryPrice - 3 * atr)));
                  const targetPrice = Math.round(entryPrice + 3 * (entryPrice - stopPrice));
                  const startIdx = resolveLogicalIndex(clickedDate, dates);
                  const endIdx = Math.min(dates.length - 1 + MAX_FUTURE_BARS, Math.max(startIdx + 1, startIdx + 15));
                  const endDate = logicalIndexToDate(endIdx, dates) || clickedDate;
                  nextPts = [
                    { time: clickedDate, price: entryPrice },
                    { time: endDate, price: stopPrice },
                    { time: endDate, price: targetPrice },
                  ];
                } else {
                  const finalPrice = tool === "hline" ? Math.round(price) : price;
                  nextPts = [...draftDrawingPointsRef.current, { time: clickedDate, price: finalPrice }];
                }

                if (tool !== "long_pos" && nextPts.length < needed) {
                  draftDrawingPointsRef.current = nextPts;
                  callbacksRef.current.onSetDraftDrawingPoints?.(nextPts);
                } else {
                  draftDrawingPointsRef.current = [];
                  callbacksRef.current.onSetDraftDrawingPoints?.([]);
                  callbacksRef.current.onSetActiveDrawingTool?.(null);
                  drawingPrim.setState(
                    drawingsRef.current,
                    null,
                    selectedDrawingIdRef.current,
                    sortedDatesRef.current
                  );
                  callbacksRef.current.onCreateDrawing?.(tool, nextPts);
                }
              }
              return;
            }

            if (param.point) {
              const hitId = hitTestDrawing(
                param.point.x,
                param.point.y,
                drawingsRef.current,
                chart,
                priceSeries,
                sortedDatesRef.current
              );
              if (hitId) {
                callbacksRef.current.onSelectDrawing?.(
                  selectedDrawingIdRef.current === hitId ? null : hitId
                );
                return;
              }
              if (selectedDrawingIdRef.current) {
                callbacksRef.current.onSelectDrawing?.(null);
              }
            }
          });
        }
      } else if (panel.id === "volume") {
        const volSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const volUpColor = isLight ? "rgba(0, 0, 0, 0.75)" : "rgba(239, 68, 68, 0.6)";
        const volDnColor = isLight ? "rgba(239, 68, 68, 0.75)" : "rgba(59, 130, 246, 0.6)";
        volSeries.setData(
          prepared.sorted.map(({ time, pt }, i) => {
            const prev = i > 0 ? prepared.sorted[i - 1].pt : null;
            const isUp = isLight
              ? pt.change_pct != null
                ? pt.change_pct >= 0
                : prev
                  ? pt.close >= prev.close
                  : pt.close >= pt.open
              : pt.close >= pt.open;
            return {
              time: time as any,
              value: pt.volume,
              color: isUp ? volUpColor : volDnColor,
            };
          })
        );
        const volMaSeries = chart.addSeries(LineSeries, {
          color: isLight ? "#2563eb" : "#60a5fa",
          lineWidth: 1,
          priceFormat: { type: "volume" },
          priceLineVisible: false,
          lastValueVisible: false,
        });
        volMaSeries.setData(prepared.volMa50 as any);
        mainSeriesByPanel.set("volume", volSeries);
      } else if (panel.id === "amount") {
        const amtFormat = {
          type: "custom" as const,
          formatter: (price: number) => {
            if (isEokUnit || amountUnit === "억원") {
              return price >= 10000
                ? `${(price / 10000).toFixed(1)}조`
                : `${Math.round(price).toLocaleString()}억`;
            }
            return `${price.toFixed(1)}조`;
          },
          minMove: isEokUnit ? 1 : 0.1,
        };
        const amtSeries = chart.addSeries(HistogramSeries, {
          priceFormat: amtFormat,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const amtUpColor = isLight ? "rgba(0, 0, 0, 0.75)" : "rgba(239, 68, 68, 0.6)";
        const amtDnColor = isLight ? "rgba(239, 68, 68, 0.75)" : "rgba(59, 130, 246, 0.6)";
        amtSeries.setData(
          prepared.sorted
            .filter(({ pt }) => pt.amount != null && Number.isFinite(pt.amount))
            .map(({ time, pt }, i) => {
              const prev = i > 0 ? prepared.sorted[i - 1].pt : null;
              const isUp = isLight
                ? pt.change_pct != null
                  ? pt.change_pct >= 0
                  : prev
                    ? pt.close >= prev.close
                    : pt.close >= pt.open
                : pt.close >= pt.open;
              return {
                time: time as any,
                value: pt.amount as number,
                color: isUp ? amtUpColor : amtDnColor,
              };
            })
        );
        const amtSmaSeries = chart.addSeries(LineSeries, {
          color: isLight ? "#d97706" : "#f59e0b",
          lineWidth: 2,
          priceFormat: amtFormat,
          priceLineVisible: false,
          lastValueVisible: true,
        });
        amtSmaSeries.setData(
          prepared.sorted
            .filter(({ pt }) => pt.amount_sma50 != null && Number.isFinite(pt.amount_sma50))
            .map(({ time, pt }) => ({ time: time as any, value: pt.amount_sma50 as number }))
        );
        mainSeriesByPanel.set("amount", amtSeries);
      } else if (panel.id === "macd0") {
        mainSeriesByPanel.set("macd0", addMacdPanelSeries(chart, prepared.macd0));
      } else if (panel.id === "macd1") {
        mainSeriesByPanel.set("macd1", addMacdPanelSeries(chart, prepared.macd1));
      } else if (panel.id === "macd2") {
        mainSeriesByPanel.set("macd2", addMacdPanelSeries(chart, prepared.macd2));
      }
    });

    chartsRef.current = createdCharts;

    // Default visible range: last 180 bars
    const totalBars = prepared.sorted.length;
    const fromIdx = Math.max(0, totalBars - 180);
    const toIdx = Math.max(0, totalBars - 1) + 4;
    isSyncingRangeRef.current = true;
    createdCharts.forEach((chart) => {
      try {
        chart.timeScale().setVisibleLogicalRange({ from: fromIdx, to: toIdx });
      } catch {}
    });
    isSyncingRangeRef.current = false;
    syncRightWidths();
    syncNotePositions();

    // Sync timeScale and crosshair across all 6 panels
    createdCharts.forEach((chart, panelId) => {
      chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (!range || isSyncingRangeRef.current) return;
        isSyncingRangeRef.current = true;
        createdCharts.forEach((other, otherId) => {
          if (otherId !== panelId) {
            try {
              other.timeScale().setVisibleLogicalRange(range);
            } catch {}
          }
        });
        syncRightWidths();
        syncNotePositions();
        isSyncingRangeRef.current = false;
      });

      chart.subscribeCrosshairMove((param) => {
        if (isSyncingCrosshairRef.current) return;
        const container = panelContainersRef.current.get(panelId);

        if (!param.point || !param.time || param.point.x < 0 || !container) {
          if (verticalGuideRef.current) {
            verticalGuideRef.current.style.display = "none";
          }
          setHovered(null);
          return;
        }

        if (verticalGuideRef.current) {
          const chartRect = container.getBoundingClientRect();
          const areaRect = scrollArea.getBoundingClientRect();
          verticalGuideRef.current.style.display = "block";
          verticalGuideRef.current.style.left = `${param.point.x + (chartRect.left - areaRect.left)}px`;
        }

        const timeStr = typeof param.time === "string" ? param.time : "";
        if (
          panelId === "main" &&
          activeDrawingToolRef.current &&
          draftDrawingPointsRef.current.length > 0 &&
          timeStr &&
          param.point &&
          mainPriceSeriesRef.current &&
          typeof (mainPriceSeriesRef.current as any).coordinateToPrice === "function"
        ) {
          const hoverPrice = (mainPriceSeriesRef.current as any).coordinateToPrice(param.point.y);
          if (hoverPrice !== null && Number.isFinite(hoverPrice)) {
            drawingPrimitiveRef.current?.setState(
              drawingsRef.current,
              {
                id: "__preview__",
                market_or_symbol: currentTargetRef.current,
                drawing_type: activeDrawingToolRef.current,
                points: [...draftDrawingPointsRef.current, { time: timeStr, price: hoverPrice }],
                collapsed: false,
                color: drawingColorRef.current,
                line_width: 2,
                extend_right: false,
                interval_mask: "ALL",
              },
              selectedDrawingIdRef.current,
              sortedDatesRef.current
            );
          }
        }
        const pt = timeStr ? prepared.pointByTime.get(timeStr) : undefined;
        if (pt) {
          setHovered(
            buildHoverInfo(
              timeStr,
              pt,
              prepared.volMa50Map,
              prepared.ema5Map,
              prepared.ema20Map,
              prepared.ema40Map,
              prepared.macd0Map,
              prepared.macd1Map,
              prepared.macd2Map
            )
          );
        }

        isSyncingCrosshairRef.current = true;
        try {
          createdCharts.forEach((other, otherId) => {
            if (otherId !== panelId) {
              const s = mainSeriesByPanel.get(otherId);
              if (s && typeof other.setCrosshairPosition === "function") {
                try {
                  other.setCrosshairPosition(0, param.time as any, s);
                } catch {}
              }
            }
          });
        } finally {
          isSyncingCrosshairRef.current = false;
        }
      });
    });

    const handleResize = () => {
      createdCharts.forEach((chart, panelId) => {
        const container = panelContainersRef.current.get(panelId);
        if (container && container.clientWidth > 0) {
          chart.applyOptions({ width: container.clientWidth });
        }
      });
      syncRightWidths();
      syncNotePositions();
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      cleanupDrawingDrag?.();
      drawingPrimitiveRef.current = null;
      mainPriceSeriesRef.current = null;
      createdCharts.forEach((chart) => {
        try {
          chart.remove();
        } catch {}
      });
      chartsRef.current.clear();
    };
  }, [prepared, panels, chartType, priceScaleMode, isLight, isMobile, isEokUnit, amountUnit, syncNotePositions]);

  useEffect(() => {
    sortedDatesRef.current = prepared.sorted.map((item) => item.time);
    drawingPrimitiveRef.current?.setState(
      drawings,
      null,
      selectedDrawingId,
      sortedDatesRef.current
    );
    syncNotePositions();
  }, [drawings, selectedDrawingId, activeDrawingTool, prepared.sorted, syncNotePositions]);

  const active = hovered ?? prepared.latestInfo;

  if (prepared.sorted.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-sm text-gray-400">
        차트 데이터가 없습니다.
      </div>
    );
  }

  return (
    <div
      ref={scrollAreaRef}
      data-testid="kojiro-chart"
      className={`relative w-full rounded-xl overflow-hidden border ${
        isLight ? "bg-white border-gray-300 text-gray-900" : "bg-[#0b0f19] border-gray-800 text-gray-100"
      }`}
    >
      {/* Crosshair vertical guide */}
      <div
        ref={verticalGuideRef}
        className="pointer-events-none absolute top-0 bottom-0 w-px bg-gray-500/40 z-10 hidden"
      />

      {panels.map((panel) => (
        <div
          key={panel.id}
          className={`relative border-b last:border-b-0 ${
            isLight ? "border-gray-200" : "border-gray-800/80"
          }`}
        >
          {/* Panel HUD header */}
          <div
            className={`px-3 py-1 text-[11px] flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b ${
              isLight
                ? "bg-gray-50/90 border-gray-200 text-gray-700"
                : "bg-gray-900/70 border-gray-800/60 text-gray-300"
            }`}
          >
            <span className="font-bold">{panel.label}</span>

            {panel.id === "mdd" && active && (
              <span className="text-sky-400 font-semibold">
                {active.mdd != null ? `${active.mdd.toFixed(2)}%` : "-"}
              </span>
            )}

            {panel.id === "main" && active && (
              <>
                <span className="text-xs font-semibold text-gray-400">
                  {symbolLabel} ({interval}) · {active.time}
                </span>
                <span>
                  O:{active.open.toLocaleString()} H:{active.high.toLocaleString()} L:
                  {active.low.toLocaleString()} C:
                  <strong
                    className={
                      (active.changePct ?? 0) >= 0 ? "text-red-500 ml-0.5" : "text-blue-500 ml-0.5"
                    }
                  >
                    {active.close.toLocaleString()}
                  </strong>
                  {active.changePct != null && (
                    <span
                      className={
                        active.changePct >= 0 ? "text-red-500 ml-1" : "text-blue-500 ml-1"
                      }
                    >
                      ({active.changePct >= 0 ? `+${active.changePct}` : active.changePct}%)
                    </span>
                  )}
                </span>
                <span className={isLight ? "text-amber-600 font-semibold" : "text-yellow-400 font-semibold"}>
                  EMA5: {active.ema5 != null ? active.ema5.toFixed(1) : "-"}
                </span>
                <span className="text-pink-500 font-semibold">
                  EMA20: {active.ema20 != null ? active.ema20.toFixed(1) : "-"}
                </span>
                <span className="text-sky-400 font-semibold">
                  EMA40: {active.ema40 != null ? active.ema40.toFixed(1) : "-"}
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-pink-500/15 text-pink-400 border border-pink-500/30">
                  20&gt;40 상승대(분홍)
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30">
                  20&lt;40 하락대(하늘)
                </span>
              </>
            )}

            {panel.id === "volume" && active && (
              <>
                <span className="font-semibold">
                  {(active.volume / 1e4).toFixed(0)}만
                </span>
                <span className={isLight ? "text-blue-600 font-semibold" : "text-blue-400 font-semibold"}>
                  50MA: {active.volMa50 != null ? `${(active.volMa50 / 1e4).toFixed(0)}만` : "-"}
                </span>
              </>
            )}

            {panel.id === "amount" && active && (
              <>
                <span className="font-semibold">
                  {active.amount != null
                    ? isEokUnit || amountUnit === "억원"
                      ? `${Math.round(active.amount).toLocaleString()}억`
                      : `${active.amount.toFixed(2)}조`
                    : "-"}
                </span>
                <span className={isLight ? "text-amber-600 font-semibold" : "text-amber-400 font-semibold"}>
                  SMA50:{" "}
                  {active.amountSma50 != null
                    ? isEokUnit || amountUnit === "억원"
                      ? `${Math.round(active.amountSma50).toLocaleString()}억`
                      : `${active.amountSma50.toFixed(2)}조`
                    : "-"}
                </span>
              </>
            )}

            {(panel.id === "macd0" || panel.id === "macd1" || panel.id === "macd2") && active && (() => {
              const m = active[panel.id];
              if (!m) return null;
              return (
                <>
                  <span className={isLight ? "text-gray-900 font-semibold" : "text-blue-400 font-semibold"}>
                    MACD: {m.macd.toFixed(2)}
                  </span>
                  <span className="text-orange-400 font-semibold">
                    Sig: {m.signal.toFixed(2)}
                  </span>
                  <span style={{ color: m.color }} className="font-semibold">
                    Hist: {m.histogram >= 0 ? `+${m.histogram.toFixed(2)}` : m.histogram.toFixed(2)}
                  </span>
                </>
              );
            })()}
          </div>

          {panel.id === "main" ? (
            <div className="relative w-full">
              {activeDrawingTool && (
                <div className="absolute top-2 right-4 z-20 flex items-center gap-2 bg-sky-950/90 text-sky-200 border border-sky-500/80 px-3 py-1 rounded-lg text-xs font-bold shadow-lg animate-pulse backdrop-blur-md">
                  <span>
                    ✏️{" "}
                    {activeDrawingTool === "hline"
                      ? "수평선: 차트 위치를 클릭하세요"
                      : activeDrawingTool === "long_pos"
                      ? "매수 포지션: 진입 가격 위치를 클릭하세요 (3×ATR10 손절 · 3R 익절 자동)"
                      : activeDrawingTool === "note"
                      ? "메모: 차트 위치를 클릭하세요"
                      : activeDrawingTool === "channel"
                      ? `채널: ${draftDrawingPoints.length + 1}/3 지점을 클릭하세요`
                      : `${
                          activeDrawingTool === "fib"
                            ? "피보나치"
                            : activeDrawingTool === "measure"
                            ? "상승률/하락률 측정"
                            : "추세선"
                        }: ${
                          draftDrawingPoints.length === 0 ? "시작점" : "끝점"
                        }을 클릭하세요`}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSetActiveDrawingTool?.(null)}
                    className="ml-1 text-sky-300 hover:text-white px-1.5 py-0.5 rounded bg-sky-900/60 text-[10px]"
                  >
                    ESC 취소
                  </button>
                </div>
              )}

              {onSetEditingNoteId && onToggleNoteCollapse && onSaveNoteText && onDeleteDrawing && (
                <AvwapNoteOverlays
                  notes={drawings.filter((d) => d.drawing_type === "note")}
                  positions={notePositions}
                  editingNoteId={editingNoteId}
                  onSetEditingNoteId={onSetEditingNoteId}
                  onToggleCollapse={onToggleNoteCollapse}
                  onSaveText={onSaveNoteText}
                  onDelete={onDeleteDrawing}
                />
              )}

              <div
                ref={(el) => {
                  if (el) panelContainersRef.current.set(panel.id, el);
                  else panelContainersRef.current.delete(panel.id);
                }}
                data-chart-id={`kojiro-${panel.id}`}
                className={`w-full ${activeDrawingTool ? "cursor-crosshair" : ""}`}
              />
            </div>
          ) : (
            <div
              ref={(el) => {
                if (el) panelContainersRef.current.set(panel.id, el);
                else panelContainersRef.current.delete(panel.id);
              }}
              data-chart-id={`kojiro-${panel.id}`}
              className="w-full"
            />
          )}
        </div>
      ))}
    </div>
  );
}

export default KojiroChart;

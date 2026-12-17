"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
import type { AvwapPoint } from "@/lib/api";
import { calculateEma } from "@/lib/ema";
import { EmaBandPrimitive, type EmaBandItem } from "@/lib/emaBandPrimitive";
import { HlcBarPrimitive, type HlcBarItem } from "@/lib/hlcBarPrimitive";
import { calculateMacd } from "@/lib/macd";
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

  const [hovered, setHovered] = useState<HoveredInfo | null>(null);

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
          rightOffset: 6,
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
    };
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
      createdCharts.forEach((chart) => {
        try {
          chart.remove();
        } catch {}
      });
      chartsRef.current.clear();
    };
  }, [prepared, panels, chartType, priceScaleMode, isLight, isMobile, isEokUnit, amountUnit]);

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

          <div
            ref={(el) => {
              if (el) panelContainersRef.current.set(panel.id, el);
              else panelContainersRef.current.delete(panel.id);
            }}
            data-chart-id={`kojiro-${panel.id}`}
            className="w-full"
          />
        </div>
      ))}
    </div>
  );
}

export default KojiroChart;

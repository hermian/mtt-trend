"use client";

import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createChart,
  IChartApi,
  ISeriesApi,
  IPriceLine,
  ColorType,
  CandlestickSeries,
  BarSeries,
  LineSeries,
  AreaSeries,
  BaselineSeries,
  HistogramSeries,
  LineStyle,
  PriceScaleMode,
  createSeriesMarkers,
} from "lightweight-charts";
import { useAvwapChart, useAvwapDrawings, useStockSearch } from "@/hooks/useAvwapChart";
import { useMacroData } from "@/hooks/useMacroData";
import { INDICATORS as MACRO_INDICATORS, type IndicatorDef as MacroIndicatorDef } from "./MacroChart";
import { alignMacroSeries, formatMacroAxisValue, type MacroTimePoint } from "./_lib/macroOverlay";
import { useDebounce, useDebouncedCallback } from "@/hooks/useDebounce";
import {
  api,
  type AvwapPoint,
  type AvwapWatchItem,
  type ChartDrawingPoint,
  type ChartDrawingResponse,
  type ChartDrawingType,
  type KrPriceSource,
  type StockSearchResult,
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
import { AvwapNoteOverlays, type NoteScreenPos } from "./AvwapNoteOverlays";
import { toChartTime, toFiniteNumber } from "./_lib/chartTime";
import { AvwapQuickAnchorPopover } from "./AvwapQuickAnchorPopover";
import { AvwapAnchorManagerModal, type UnifiedAnchorItem } from "./AvwapAnchorManagerModal";
import {
  addLocalCustomAnchor,
  removeLocalCustomAnchor,
  setLocalCustomAnchors,
} from "./_lib/avwapCalc";
import { hpFilterSeries, getHpLambdaForInterval } from "@/lib/hpFilter";
import { calculateMacd, type MacdResult } from "@/lib/macd";
import { calculateMansfieldRs, type MansfieldResult } from "@/lib/mansfieldRs";
import { calculateRsi, type RsiResult } from "@/lib/rsi";
import { calculateMultiStochasticSlow, type MultiStochResult } from "@/lib/stochastic";
import {
  calculateAtrMultiple,
  type AtrMultipleResult,
  type AtrMultiplePoint,
} from "@/lib/atrMultiple";
import { calculateAdx, type AdxResult, type AdxPoint } from "@/lib/adx";
import { calculateIchimoku } from "@/lib/ichimoku";
import {
  DEFAULT_ICHIMOKU_VISIBILITY,
  IchimokuCloudPrimitive,
  type IchimokuLineVisibility,
} from "@/lib/ichimokuPrimitive";
import {
  calculateSupertrend,
  DEFAULT_SUPERTREND_CONFIG,
  type SupertrendConfig,
} from "@/lib/supertrend";
import { SupertrendBandPrimitive, type SupertrendBandItem } from "@/lib/supertrendBandPrimitive";
import { HlcBarPrimitive, type HlcBarItem } from "@/lib/hlcBarPrimitive";
import { computeVsaSignals, DEFAULT_VSA_CONFIG, type VsaConfig } from "@/lib/vsa";
import { VsaPrimitive } from "@/lib/vsaPrimitive";
import { KojiroChart } from "./KojiroChart";
import { MonthlyGridPrimitive, type MonthlyGridItem } from "@/lib/monthlyGridPrimitive";
import { SupertrendSettingsPopover } from "./SupertrendSettingsPopover";
import { RsiSettingsPopover } from "./RsiSettingsPopover";
import { AvwapStartDatePopover } from "./AvwapStartDatePopover";
import { StockNameLink } from "@/components/StockNameLink";
import { syncTrendStockUrl } from "@/app/_lib/trendTabHref";

// 드롭다운 행·시장 버튼 hover 프리페치 지연(ms).
// AVWAP 응답은 최대 ~3MB 라 즉시 요청하면 마우스를 훑는 것만으로 대량 전송이 발생한다.
// 200ms 면 "의도적으로 머무른" 대상만 걸러내고 체감 지연은 남지 않는다.
const HOVER_PREFETCH_DELAY_MS = 200;

const MA_COLORS: Record<string, string> = {
  EMA_5: "#a855f7", // Violet / Purple (점선)
  EMA_10: "#c084fc", // Purple
  EMA_21: "#f97316", // Orange
  SMA_50: "#ef4444", // Red
  SMA_150: "#3b82f6", // Blue
  SMA_200: "#10b981", // Green
  SMA_756: "#eab308", // Yellow (3Y)
  SMA_156: "#eab308", // Yellow (3Y)
  SMA_36: "#eab308", // Yellow (3Y)
  SMA_10: "#ef4444",
  SMA_20: "#f97316",
  SMA_30: "#3b82f6",
  SMA_40: "#10b981",
  SMA_6: "#ef4444",
  SMA_12: "#3b82f6",
  SMA_24: "#10b981",
  SMA_4: "#ef4444",
  SMA_8: "#f97316",
  SMA_3: "#ef4444",
  SMA_5: "#3b82f6",
};

export type AvwapMarket = "kospi" | "kosdaq" | "sp500" | "nasdaq100" | "dow" | "sox" | "usdkrw";

export const MARKET_BUTTONS: { id: AvwapMarket; label: string }[] = [
  { id: "kospi", label: "KOSPI" },
  { id: "kosdaq", label: "KOSDAQ" },
  { id: "sp500", label: "S&P500" },
  { id: "nasdaq100", label: "NDX" },
  { id: "dow", label: "DOW" },
  { id: "sox", label: "SOX" },
  { id: "usdkrw", label: "USDKRW" },
];

type KrMansfieldBenchmark = "kospi" | "kosdaq" | "sp500" | "nasdaq100" | "sox";
const KR_BENCHMARK_OPTIONS: { id: KrMansfieldBenchmark; label: string }[] = [
  { id: "kospi", label: "KOSPI" },
  { id: "kosdaq", label: "KOSDAQ" },
  { id: "sp500", label: "S&P500" },
  { id: "nasdaq100", label: "NDX" },
  { id: "sox", label: "SOX" },
];

function formatBenchmarkLabel(bm: string): string {
  if (bm === "sp500") return "S&P500";
  if (bm === "nasdaq100") return "NDX";
  return bm.toUpperCase();
}

function toDimColor(hexOrRgb: string, alpha: number = 0.5): string {
  if (!hexOrRgb) return `rgba(148, 163, 184, ${alpha})`;
  if (hexOrRgb.startsWith("#")) {
    let hex = hexOrRgb.slice(1);
    if (hex.length === 3) {
      hex = hex.split("").map((c) => c + c).join("");
    }
    const r = parseInt(hex.slice(0, 2), 16) || 148;
    const g = parseInt(hex.slice(2, 4), 16) || 163;
    const b = parseInt(hex.slice(4, 6), 16) || 184;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (hexOrRgb.startsWith("rgb")) {
    return hexOrRgb.replace("rgb(", "rgba(").replace(")", `, ${alpha})`);
  }
  return `rgba(148, 163, 184, ${alpha})`;
}

const EMPTY_DRAWINGS: ChartDrawingResponse[] = [];

export type AvwapSplitLayout = "horizontal" | "vertical" | "none";

export function getAvwapSplitLayout(viewportWidth: number): AvwapSplitLayout {
  if (viewportWidth >= 800) return "horizontal";
  if (viewportWidth >= 500) return "vertical";
  return "none";
}

interface AvwapSplitSyncState {
  market: AvwapMarket;
  interval: "1W";
  symbol: string | null;
  searchCountry: "kr" | "us";
  searchType: "stock" | "etf";
  priceSource: KrPriceSource;
  priceScaleMode: "log" | "linear";
  chartType: "candle" | "hlc";
  isKojiroMode: boolean;
  ddPeriod: "52w" | "3y" | "all";
  krBenchmarkChoice: KrMansfieldBenchmark;
  chartStartDate: string;
  chartEndDate: string;
  showMdd: boolean;
  showMansfield: boolean;
  showVolume: boolean;
  volRatioMode: boolean;
  amtRatioMode: boolean;
  showVixFix: boolean;
  showAmount: boolean;
  showRsi: boolean;
  rsiPeriod: number;
  showMacd: boolean;
  showStoc: boolean;
  showAtrM: boolean;
  showAdx: boolean;
  showT2108: boolean;
  t2108RawByMarket: Partial<Record<"us" | "all", { date: string; value: number }[]>>;
  selectedMacroIds: string[];
  showVwap: boolean;
  showHvwap: boolean;
  showLvwap: boolean;
  showBbUpper: boolean;
  showHp: boolean;
  showKhkLine: boolean;
  showIchimoku: boolean;
  ichimokuLines: IchimokuLineVisibility;
  showSupertrend: boolean;
  supertrendConfig: SupertrendConfig;
  showDdFtd: boolean;
  showVsa: boolean;
  vsaConfig: VsaConfig;
  enabledAnchors: Set<string>;
  activeDrawingTool: ChartDrawingType | null;
  drawingColor: string;
  isPickerMode: boolean;
  splitLayout: "horizontal" | "vertical";
}

export interface AvwapChartProps {
  secondarySync?: AvwapSplitSyncState;
}

export function AvwapChart({ secondarySync }: AvwapChartProps = {}) {
  const isSecondaryPane = Boolean(secondarySync);
  const searchParams = useSearchParams();
  const router = useRouter();
  const paramSymbol = searchParams?.get("symbol") || null;
  const paramName = searchParams?.get("name") || null;
  const paramType = searchParams?.get("type") || null;
  const paramCountry = searchParams?.get("country") || null;
  const paramMarket = searchParams?.get("market") || null;
  const paramFrom = searchParams?.get("from") || null;
  const paramTo = searchParams?.get("to") || null;

  const [market, setMarket] = useState<AvwapMarket>(secondarySync?.market ?? "kospi");
  const [selectedInterval, setSelectedInterval] = useState<"1D" | "1W" | "1M" | "1Q" | "1Y">("1D");
  const [isSplitMode, setIsSplitMode] = useState<boolean>(() => {
    if (isSecondaryPane) return false;
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("mtt_avwap_split_wd") === "true";
      } catch {}
    }
    return false;
  });
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1280
  );
  const availableSplitLayout = getAvwapSplitLayout(viewportWidth);
  const splitLayout: AvwapSplitLayout =
    isSecondaryPane || !isSplitMode ? "none" : availableSplitLayout;
  const isSplitActive = splitLayout !== "none";
  const isHorizontalSplit =
    splitLayout === "horizontal" || secondarySync?.splitLayout === "horizontal";
  const interval: "1D" | "1W" | "1M" | "1Q" | "1Y" = secondarySync
    ? secondarySync.interval
    : isSplitActive
      ? "1D"
      : selectedInterval;
  const toggleSplitMode = useCallback(() => {
    setIsSplitMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mtt_avwap_split_wd", String(next));
      } catch {}
      return next;
    });
  }, []);

  const [symbol, setSymbol] = useState<string | null>(
    secondarySync ? secondarySync.symbol : paramSymbol || null
  );
  const [priceScaleMode, setPriceScaleMode] = useState<"log" | "linear">(
    secondarySync?.priceScaleMode ?? "log"
  );
  const [chartType, setChartType] = useState<"candle" | "hlc">(() => {
    if (secondarySync) return secondarySync.chartType;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_chart_type");
        if (saved === "candle" || saved === "hlc") return saved;
      } catch {}
    }
    return "candle";
  });
  const isLight = chartType === "hlc";
  const [isKojiroMode, setIsKojiroMode] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.isKojiroMode;
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("mtt_kojiro_mode") === "true";
      } catch {}
    }
    return false;
  });
  const [ddPeriod, setDdPeriod] = useState<"52w" | "3y" | "all">(
    secondarySync?.ddPeriod ?? "52w"
  );

  // Stock Search state
  const [searchCountry, setSearchCountry] = useState<"kr" | "us">(
    secondarySync?.searchCountry ??
      (paramCountry === "us" || paramMarket === "us_etf" || paramMarket === "us" ? "us" : "kr")
  );
  const [searchType, setSearchType] = useState<"stock" | "etf">(
    secondarySync?.searchType ??
      (paramType === "etf" || paramMarket === "etf" || paramMarket === "us_etf" ? "etf" : "stock")
  );
  const [searchQuery, setSearchQuery] = useState(
    !isSecondaryPane && paramSymbol
      ? paramName
        ? `${paramName} (${paramSymbol})`
        : paramSymbol
      : ""
  );

  useEffect(() => {
    if (isSecondaryPane) return;
    if (paramSymbol) {
      setSymbol(paramSymbol);
      if (paramType === "etf" || paramMarket === "etf" || paramMarket === "us_etf") {
        setSearchType("etf");
      } else if (paramType === "stock") {
        setSearchType("stock");
      }
      if (paramCountry === "us" || paramMarket === "us_etf" || paramMarket === "us") {
        setSearchCountry("us");
      } else if (paramCountry === "kr") {
        setSearchCountry("kr");
      }
      setSearchQuery(paramName ? `${paramName} (${paramSymbol})` : paramSymbol);
    }
    if (paramFrom) {
      setChartStartDate(paramFrom);
    }
    if (paramTo) {
      setChartEndDate(paramTo);
    }
  }, [isSecondaryPane, paramSymbol, paramName, paramType, paramCountry, paramMarket, paramFrom, paramTo]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const isSelectingRef = useRef(false);

  const debouncedSearchQuery = useDebounce(searchQuery, 150);
  const { data: searchResults, isLoading: isSearching } = useStockSearch(
    isSecondaryPane ? "" : debouncedSearchQuery,
    searchType,
    searchCountry
  );
  const chartMarket = symbol
    ? searchType === "etf"
      ? searchCountry === "us"
        ? "us_etf"
        : "etf"
      : market
    : market;
  const [showMansfield, setShowMansfield] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showMansfield;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_mansfield_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [krBenchmarkChoice, setKrBenchmarkChoice] = useState<KrMansfieldBenchmark>(
    secondarySync?.krBenchmarkChoice ?? "kospi"
  );
  const [priceSource, setPriceSource] = useState<KrPriceSource>(() => {
    if (secondarySync) return secondarySync.priceSource;
    if (typeof window !== "undefined") {
      try {
        if (localStorage.getItem("mtt_avwap_kr_source") === "marcap") return "marcap";
      } catch {}
    }
    return "stock_price";
  });
  const changePriceSource = (s: KrPriceSource) => {
    setPriceSource(s);
    try {
      localStorage.setItem("mtt_avwap_kr_source", s);
    } catch {}
  };
  const isKrStockSymbol = !!symbol && searchCountry === "kr" && searchType === "stock";
  const effectiveKrSource = isKrStockSymbol && priceSource !== "stock_price" ? priceSource : undefined;
  const { data: chartData, isLoading, error } = effectiveKrSource
    ? useAvwapChart(chartMarket, interval, symbol, true, effectiveKrSource)
    : useAvwapChart(chartMarket, interval, symbol);
  const queryClient = useQueryClient();

  const isAssetSymbol = !!chartData?.symbol;
  const t2108SourceMarket: "us" | "all" | null = isAssetSymbol
    ? null
    : market === "sp500" || market === "nasdaq100" || market === "dow" || market === "sox"
      ? "us"
      : market === "kospi" || market === "kosdaq"
        ? "all"
        : null;
  const hasT2108 = t2108SourceMarket !== null;
  const [showT2108, setShowT2108] = useState(secondarySync?.showT2108 ?? true);
  const [t2108RawByMarket, setT2108RawByMarket] = useState<
    Partial<Record<"us" | "all", { date: string; value: number }[]>>
  >(() => secondarySync?.t2108RawByMarket ?? {});

  useEffect(() => {
    if (isSecondaryPane || !t2108SourceMarket || !showT2108 || t2108RawByMarket[t2108SourceMarket]?.length) return;
    let cancelled = false;
    api
      .getStockbeeMm({ market: t2108SourceMarket, all: true })
      .then((res) => {
        if (cancelled) return;
        const pts = (res.data ?? [])
          .filter((r) => r.t2108 != null && Number.isFinite(r.t2108))
          .map((r) => ({ date: r.date.slice(0, 10), value: Number(r.t2108) }))
          .sort((a, b) => (a.date > b.date ? 1 : -1));
        setT2108RawByMarket((prev) => ({ ...prev, [t2108SourceMarket]: pts }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isSecondaryPane, t2108SourceMarket, showT2108, t2108RawByMarket]);
  const rawAssetMarket = (chartData?.market || "").toUpperCase();
  const isUsAsset = ["NASDAQ", "NYSE", "AMEX", "US", "US_ETF", "ETF_US"].includes(rawAssetMarket);
  const effectiveBenchmark: KrMansfieldBenchmark = isUsAsset
    ? "sp500"
    : krBenchmarkChoice;
  const effectiveBenchmarkLabel = formatBenchmarkLabel(effectiveBenchmark);
  const { data: benchmarkChartData } = useAvwapChart(
    effectiveBenchmark,
    interval,
    null,
    isAssetSymbol && showMansfield
  );

  // Hover 및 검색 자동완성 시 백그라운드 사전 페칭 (체감 지연 0ms화)
  const prefetchTarget = useCallback(
    (targetMarket: string, targetSymbol?: string | null) => {
      const intervalsToPrefetch = isSplitActive ? (["1D", "1W"] as const) : ([interval] as const);
      for (const intv of intervalsToPrefetch) {
        queryClient.prefetchQuery({
          queryKey: ["avwapChart", targetMarket, intv, targetSymbol || "", priceSource],
          queryFn: () => api.getAvwapChartData(targetMarket, intv, targetSymbol, priceSource),
          staleTime: 60 * 1000,
        });
      }
    },
    [queryClient, interval, isSplitActive, priceSource]
  );

  // 마우스가 드롭다운 행 위를 스치기만 해도 요청이 나가면, 30행을 훑는 것만으로
  // 행당 ~3MB × 30 = ~90MB 를 전송하게 된다(백엔드 캐시도 함께 압박).
  // 잠깐 머무른 대상만 프리페치하고, 벗어나면 취소한다.
  const { run: prefetchSoon, cancel: cancelPrefetch } = useDebouncedCallback(
    (targetMarket: string, targetSymbol?: string | null) =>
      prefetchTarget(targetMarket, targetSymbol),
    HOVER_PREFETCH_DELAY_MS
  );

  // 검색 드롭다운 결과 표시 시 1위 항목 자동 백그라운드 프리페치
  useEffect(() => {
    if (searchResults && searchResults.length > 0 && showDropdown) {
      const top = searchResults[0];
      const targetM = top.market?.toLowerCase().includes("us") ? "nasdaq100" : "kospi";
      prefetchTarget(targetM, top.code);
    }
  }, [searchResults, showDropdown, prefetchTarget]);


  const containerRef = useRef<HTMLDivElement>(null);
  const verticalGuideRef = useRef<HTMLDivElement>(null);
  const chartsRef = useRef<Map<string, IChartApi>>(new Map());
  const seriesRef = useRef<Map<string, ISeriesApi<any>[]>>(new Map());
  const anchorSeriesMapRef = useRef<Map<string, ISeriesApi<any>>>(new Map());
  const crosshairPriceLinesRef = useRef<Map<string, IPriceLine>>(new Map());
  const isSyncingRef = useRef(false);
  const isSyncingCrosshairRef = useRef(false);
  const [isMobile, setIsMobile] = useState<boolean>(false);

  useEffect(() => {
    const checkMobile = () => {
      const width = window.innerWidth;
      setViewportWidth(width);
      const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      const isMobileWidth = width < 768;
      setIsMobile(isMobileUA || isMobileWidth);
    };
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  // Toggle state for base vwap, hvwap, lvwap, bb_upper, hp, supertrend, and individual anchor dates
  const [showVwap, setShowVwap] = useState(secondarySync?.showVwap ?? true);
  const [showHvwap, setShowHvwap] = useState(secondarySync?.showHvwap ?? false);
  const [showLvwap, setShowLvwap] = useState(secondarySync?.showLvwap ?? true);
  const [showBbUpper, setShowBbUpper] = useState(secondarySync?.showBbUpper ?? false);
  const [showHp, setShowHp] = useState(secondarySync?.showHp ?? false);
  const [showAmount, setShowAmount] = useState(secondarySync?.showAmount ?? false);
  const [showRsi, setShowRsi] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showRsi;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_rsi_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [rsiPeriod, setRsiPeriod] = useState<number>(() => {
    if (secondarySync) return secondarySync.rsiPeriod;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_rsi_period");
        if (saved !== null) {
          const parsed = JSON.parse(saved);
          if (typeof parsed === "number" && parsed >= 1 && parsed <= 100) return parsed;
        }
      } catch {}
    }
    return 4;
  });
  const [showRsiPopover, setShowRsiPopover] = useState(false);
  const [chartStartDate, setChartStartDate] = useState<string>(
    secondarySync?.chartStartDate ?? (paramFrom || "")
  );
  const chartStartDateRef = useRef<string>(secondarySync?.chartStartDate ?? (paramFrom || ""));
  chartStartDateRef.current = chartStartDate;
  const [chartEndDate, setChartEndDate] = useState<string>(
    secondarySync?.chartEndDate ?? (paramTo || "")
  );
  const chartEndDateRef = useRef<string>(secondarySync?.chartEndDate ?? (paramTo || ""));
  chartEndDateRef.current = chartEndDate;
  const [showStartDatePopover, setShowStartDatePopover] = useState(false);
  const [showMacd, setShowMacd] = useState(secondarySync?.showMacd ?? true);
  const [showStoc, setShowStoc] = useState(secondarySync?.showStoc ?? true);
  const [showMdd, setShowMdd] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showMdd;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_mdd_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [showVolume, setShowVolume] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showVolume;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_volume_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [volRatioMode, setVolRatioMode] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.volRatioMode;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_vol_ratio_mode");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [amtRatioMode, setAmtRatioMode] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.amtRatioMode;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_amt_ratio_mode");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const toggleVolRatioMode = useCallback(() => {
    setVolRatioMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mtt_vol_ratio_mode", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  const toggleAmtRatioMode = useCallback(() => {
    setAmtRatioMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mtt_amt_ratio_mode", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  const [showVixFix, setShowVixFix] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showVixFix;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_vix_fix_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [showAtrM, setShowAtrM] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showAtrM;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_atr_m_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [showAdx, setShowAdx] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showAdx;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_adx_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [selectedMacroIds, setSelectedMacroIds] = useState<string[]>(() => {
    if (secondarySync) return secondarySync.selectedMacroIds;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_avwap_macro_ids");
        if (saved !== null) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
        }
      } catch {}
    }
    return [];
  });
  const [isMacroMenuOpen, setIsMacroMenuOpen] = useState(false);
  const toggleMacroId = useCallback((id: string) => {
    setSelectedMacroIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem("mtt_avwap_macro_ids", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  const selectedMacroDefs = useMemo<MacroIndicatorDef[]>(
    () =>
      selectedMacroIds
        .map((id) => MACRO_INDICATORS.find((ind) => ind.id === id))
        .filter((x): x is MacroIndicatorDef => x !== undefined),
    [selectedMacroIds],
  );
  const showMacro = selectedMacroDefs.length > 0;
  const isKospi = market === "kospi" && !symbol;
  const [showKhkLine, setShowKhkLine] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showKhkLine;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_khk_line_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [showIchimoku, setShowIchimoku] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showIchimoku;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_ichimoku_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return false;
  });
  const [ichimokuLines, setIchimokuLines] = useState<IchimokuLineVisibility>(() => {
    if (secondarySync) return secondarySync.ichimokuLines;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_ichimoku_lines");
        if (saved) return { ...DEFAULT_ICHIMOKU_VISIBILITY, ...JSON.parse(saved) };
      } catch {}
    }
    return { ...DEFAULT_ICHIMOKU_VISIBILITY };
  });
  const [showIchimokuPopover, setShowIchimokuPopover] = useState(false);
  // 패널 좌상단 배지 접기/펼치기 (기본 모두 접힘 -> 클릭 시 확장)
  const [expandedPanels, setExpandedPanels] = useState<Record<string, boolean>>({});
  const togglePanelBadge = useCallback((panelId: string) => {
    setExpandedPanels((prev) => ({ ...prev, [panelId]: !prev[panelId] }));
  }, []);
  const toggleIchimokuLine = useCallback((key: keyof IchimokuLineVisibility) => {
    setIchimokuLines((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem("mtt_ichimoku_lines", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  const [showSupertrend, setShowSupertrend] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showSupertrend;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_supertrend_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return false;
  });
  const [supertrendConfig, setSupertrendConfig] = useState<SupertrendConfig>(() => {
    if (secondarySync) return secondarySync.supertrendConfig;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_supertrend_config");
        if (saved) return { ...DEFAULT_SUPERTREND_CONFIG, ...JSON.parse(saved) };
      } catch {}
    }
    return DEFAULT_SUPERTREND_CONFIG;
  });
  const [showSupertrendPopover, setShowSupertrendPopover] = useState(false);
  const [showDdFtd, setShowDdFtd] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showDdFtd;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_dd_ftd_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [showVsa, setShowVsa] = useState<boolean>(() => {
    if (secondarySync) return secondarySync.showVsa;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_vsa_enabled");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return true;
  });
  const [vsaConfig, setVsaConfig] = useState<VsaConfig>(() => {
    if (secondarySync) return secondarySync.vsaConfig;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_vsa_config");
        if (saved) return { ...DEFAULT_VSA_CONFIG, ...JSON.parse(saved) };
      } catch {}
    }
    return DEFAULT_VSA_CONFIG;
  });
  const [showVsaPopover, setShowVsaPopover] = useState(false);

  // Legend/HUD Header 접힘/늘임 상태 (기본값: false = 1줄로 접힘)
  const [isLegendExpanded, setIsLegendExpanded] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_avwap_legend_expanded");
        if (saved !== null) return JSON.parse(saved);
      } catch {}
    }
    return false;
  });

  const toggleLegendExpanded = useCallback(() => {
    setIsLegendExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mtt_avwap_legend_expanded", JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // Hidden moving averages state for interactive toggling from legend
  const [hiddenMaKeys, setHiddenMaKeys] = useState<Set<string>>(new Set());

  // 3단계 토글: 표시(보통) -> 강조 -> 숨김 -> 표시
  const toggleMa = useCallback(
    (maName: string) => {
      if (hiddenMaKeys.has(maName)) {
        setHiddenMaKeys((prev) => {
          const next = new Set(prev);
          next.delete(maName);
          return next;
        });
      } else if (selectedLineIdRef.current === maName) {
        setSelectedLineId(null);
        setHiddenMaKeys((prev) => {
          const next = new Set(prev);
          next.add(maName);
          return next;
        });
      } else {
        setSelectedLineId(maName);
      }
    },
    [hiddenMaKeys]
  );

  const [enabledAnchors, setEnabledAnchors] = useState<Set<string>>(
    () => new Set(secondarySync?.enabledAnchors ?? [])
  );
  const enabledAnchorsRef = useRef<Set<string>>(new Set());
  const showLinesRef = useRef({
    vwap: showVwap,
    hvwap: showHvwap,
    lvwap: showLvwap,
    bb: showBbUpper,
    hp: showHp,
    khk: showKhkLine,
    supertrend: showSupertrend,
    hiddenMas: hiddenMaKeys,
    mdd: showMdd,
    volume: showVolume,
    vixFix: showVixFix,
    volRatio: volRatioMode,
    amtRatio: amtRatioMode,
  });

  useEffect(() => {
    enabledAnchorsRef.current = enabledAnchors;
  }, [enabledAnchors]);

  useEffect(() => {
    showLinesRef.current = {
      vwap: showVwap,
      hvwap: showHvwap,
      lvwap: showLvwap,
      bb: showBbUpper,
      hp: showHp,
      khk: showKhkLine,
      supertrend: showSupertrend,
      hiddenMas: hiddenMaKeys,
      mdd: showMdd,
      volume: showVolume,
      vixFix: showVixFix,
      volRatio: volRatioMode,
      amtRatio: amtRatioMode,
    };
  }, [showVwap, showHvwap, showLvwap, showBbUpper, showHp, showKhkLine, showSupertrend, hiddenMaKeys, showMdd, showVolume, showVixFix, volRatioMode, amtRatioMode]);

  // Click-to-Highlight Line Selection (default EMA_21 on 1D, SMA_10 on 1W)
  const [selectedLineId, setSelectedLineId] = useState<string | null>("EMA_21");
  const selectedLineIdRef = useRef<string | null>("EMA_21");
  const mainLinesMapRef = useRef<Map<string, { id: string; name: string; series: ISeriesApi<any>; color: string; defaultWidth: number; defaultLineStyle?: LineStyle }>>(new Map());
  const supertrendBandPrimitiveRef = useRef<SupertrendBandPrimitive | null>(null);
  const ichimokuPrimitiveRef = useRef<IchimokuCloudPrimitive | null>(null);
  const hlcBarPrimitiveRef = useRef<HlcBarPrimitive | null>(null);
  const vsaPrimitiveRef = useRef<VsaPrimitive | null>(null);
  const monthlyGridPrimitivesRef = useRef<MonthlyGridPrimitive[]>([]);
  const supertrendUpMarkersRef = useRef<any>(null);
  const supertrendDnMarkersRef = useRef<any>(null);
  const candleMarkersRef = useRef<any>(null);

  // Click-to-Anchor Picker Mode
  const [isPickerMode, setIsPickerMode] = useState(secondarySync?.isPickerMode ?? false);
  const [pickerDate, setPickerDate] = useState<string | null>(null);
  const isPickerModeRef = useRef(secondarySync?.isPickerMode ?? false);

  // Chart Drawings & Collapsible Text Notes state
  const [activeDrawingTool, setActiveDrawingTool] = useState<ChartDrawingType | null>(
    secondarySync?.activeDrawingTool ?? null
  );
  const activeDrawingToolRef = useRef<ChartDrawingType | null>(
    secondarySync?.activeDrawingTool ?? null
  );
  const [drawingColor, setDrawingColor] = useState<string>(
    secondarySync?.drawingColor ?? "#38bdf8"
  );
  const drawingColorRef = useRef<string>(secondarySync?.drawingColor ?? "#38bdf8");
  const [draftDrawingPoints, setDraftDrawingPoints] = useState<ChartDrawingPoint[]>([]);
  const draftDrawingPointsRef = useRef<ChartDrawingPoint[]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const selectedDrawingIdRef = useRef<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [notePositions, setNotePositions] = useState<Record<string, NoteScreenPos>>({});
  const drawingPrimitiveRef = useRef<ChartDrawingPrimitive | null>(null);
  const mainCandleSeriesRef = useRef<any>(null);
  const sortedDatesRef = useRef<string[]>([]);
  const drawingsRef = useRef<ChartDrawingResponse[]>([]);

  useEffect(() => {
    activeDrawingToolRef.current = activeDrawingTool;
    if (!activeDrawingTool) {
      draftDrawingPointsRef.current = [];
      setDraftDrawingPoints([]);
    }
  }, [activeDrawingTool]);

  useEffect(() => {
    drawingColorRef.current = drawingColor;
  }, [drawingColor]);

  useEffect(() => {
    selectedDrawingIdRef.current = selectedDrawingId;
  }, [selectedDrawingId]);

  useEffect(() => {
    isPickerModeRef.current = isPickerMode;
  }, [isPickerMode]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isPickerMode) setIsPickerMode(false);
        if (selectedLineId) setSelectedLineId(null);
        if (activeDrawingToolRef.current) setActiveDrawingTool(null);
        if (selectedDrawingIdRef.current) setSelectedDrawingId(null);
        if (editingNoteId) setEditingNoteId(null);
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedDrawingIdRef.current &&
        !editingNoteId &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        const delId = selectedDrawingIdRef.current;
        setSelectedDrawingId(null);
        api
          .deleteAvwapDrawing(delId)
          .then(() => queryClient.invalidateQueries({ queryKey: ["avwapDrawings"] }))
          .catch((err) => console.error("Failed to delete drawing:", err));
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isPickerMode, selectedLineId, editingNoteId, queryClient]);



  // Close search dropdown on click outside
  useEffect(() => {
    if (isSecondaryPane) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node) &&
        searchInputRef.current &&
        !searchInputRef.current.contains(e.target as Node)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isSecondaryPane]);

  // Initialize enabled anchors when market/symbol/interval changes (default disabled)
  useEffect(() => {
    if (isSecondaryPane) return;
    setEnabledAnchors(new Set());
  }, [isSecondaryPane, chartData?.market, chartData?.symbol, chartData?.interval]);

  // Ensure newly added custom anchors are automatically enabled
  useEffect(() => {
    if (isSecondaryPane) return;
    if (chartData?.anchors) {
      setEnabledAnchors((prev) => {
        const customAnchors = chartData.anchors.filter(
          (a) => a.id.startsWith("anc_") || (!a.id.startsWith("anchor_") && !a.id.startsWith("anchor_atl_"))
        );
        if (customAnchors.length === 0) return prev;
        const next = new Set(prev);
        let changed = false;
        customAnchors.forEach((a) => {
          if (!next.has(a.id)) {
            next.add(a.id);
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }
  }, [chartData?.anchors]);

  // Synchronize line styles when selectedLineId changes (highlighting selected line, dimming others)
  useEffect(() => {
    selectedLineIdRef.current = selectedLineId;
    const linesMap = mainLinesMapRef.current;
    if (!linesMap || linesMap.size === 0) return;

    const hasSelection = selectedLineId !== null;

    linesMap.forEach((info, id) => {
      if (!info.series || typeof info.series.applyOptions !== "function") return;
      const isSelected = id === selectedLineId;

      try {
        if (!hasSelection) {
          info.series.applyOptions({
            lineWidth: info.defaultWidth as any,
            color: info.color,
            lineStyle: info.defaultLineStyle ?? LineStyle.Solid,
          });
        } else if (isSelected) {
          info.series.applyOptions({
            lineWidth: 4,
            color: info.color,
            lineStyle: LineStyle.Solid,
          });
        } else {
          info.series.applyOptions({
            lineWidth: 1,
            color: toDimColor(info.color, 0.5),
            lineStyle: info.defaultLineStyle ?? LineStyle.Solid,
          });
        }
      } catch (err) {
        console.warn("Failed to apply highlight to line series:", err);
      }
    });
  }, [selectedLineId]);

  // Reset highlight on target or interval change (default EMA_21 on 1D, SMA_10 on 1W, disable supertrend on 1Y)
  useEffect(() => {
    const defaultHighlight =
      interval === "1D" ? "EMA_21" : interval === "1W" ? "SMA_10" : null;
    selectedLineIdRef.current = defaultHighlight;
    setSelectedLineId(defaultHighlight);
    if (interval === "1Y") {
      setShowSupertrend(false);
    }
  }, [market, symbol, interval]);

  // HP Filter calculation for the current chart points & interval
  const hpResult = useMemo(() => {
    if (!chartData?.points || chartData.points.length < 4) return null;
    const rawPts: { time: string; value: number }[] = [];
    const seen = new Set<string>();
    for (const p of chartData.points) {
      const time = toChartTime(p.date);
      if (!time || seen.has(time) || p.close == null || !Number.isFinite(p.close)) continue;
      seen.add(time);
      rawPts.push({ time, value: p.close });
    }
    rawPts.sort((a, b) => (a.time < b.time ? -1 : 1));
    const lambda = getHpLambdaForInterval(interval);
    return hpFilterSeries(rawPts, lambda);
  }, [chartData?.points, interval]);

  const hpMap = useMemo(() => {
    const map = new Map<string, { trend: number; deviation: number }>();
    if (!hpResult) return map;
    for (let i = 0; i < hpResult.trend.length; i++) {
      const t = hpResult.trend[i];
      const d = hpResult.deviation[i];
      map.set(t.time, { trend: t.value, deviation: d.value });
    }
    return map;
  }, [hpResult]);

  const ichimokuResult = useMemo(() => {
    if (!showIchimoku || !chartData?.points?.length) return { dates: [], points: [] };
    return calculateIchimoku(chartData.points);
  }, [showIchimoku, chartData?.points]);

  const vsaResult = useMemo(() => {
    if (!showVsa || interval !== "1D" || !chartData?.points?.length) return null;
    const bars = chartData.points
      .map((pt) => {
        const time = toChartTime(pt.date);
        if (!time) return null;
        return {
          time,
          open: pt.open,
          high: pt.high,
          low: pt.low,
          close: pt.close,
          volume: pt.volume ?? 0,
        };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);
    return computeVsaSignals(bars, vsaConfig);
  }, [showVsa, interval, chartData?.points, vsaConfig]);

  const buildCombinedCandleMarkers = useCallback(() => {
    const markers: any[] = [];
    if (interval !== "1D" || !chartData?.points) return markers;

    if (showDdFtd) {
      for (const pt of chartData.points) {
        const time = toChartTime(pt.date);
        if (!time) continue;
        if (pt.is_dd) {
          markers.push({
            time,
            position: "aboveBar",
            color: pt.dd_level === "danger" ? "#f43f5e" : "#ef4444",
            shape: "arrowDown",
            text: "",
          });
        }
        if (pt.is_ftd) {
          markers.push({
            time,
            position: "belowBar",
            color: pt.ftd_status === "failed" ? "#94a3b8" : "#10b981",
            shape: "arrowUp",
            text: pt.ftd_status === "failed" ? "FTD(실패)" : "FTD",
          });
        }
      }
    }

    if (showVsa && vsaResult) {
      for (const sig of vsaResult.signals) {
        if (sig.kind === "strength_candidate") {
          markers.push({
            time: sig.time,
            position: "belowBar",
            color: isLight ? "#ea580c" : "#fb923c",
            shape: "circle",
            text: "",
          });
        } else if (sig.kind === "buy_confirm") {
          markers.push({
            time: sig.time,
            position: "belowBar",
            color: isLight ? "#059669" : "#34d399",
            shape: "arrowUp",
            text: "B",
          });
        } else if (sig.kind === "buying_climax") {
          markers.push({
            time: sig.time,
            position: "aboveBar",
            color: isLight ? "#dc2626" : "#fb7185",
            shape: "arrowDown",
            text: "BC",
          });
        } else if (sig.kind === "long_stop" || sig.kind === "long_exit") {
          markers.push({
            time: sig.time,
            position: "aboveBar",
            color: isLight ? "#64748b" : "#94a3b8",
            shape: "arrowDown",
            text: sig.kind === "long_stop" ? "SL" : "EX",
          });
        } else if (sig.kind === "supply_candidate") {
          markers.push({
            time: sig.time,
            position: "aboveBar",
            color: isLight ? "#7e22ce" : "#c084fc",
            shape: "circle",
            text: "",
          });
        } else if (sig.kind === "sell_confirm") {
          markers.push({
            time: sig.time,
            position: "aboveBar",
            color: isLight ? "#9333ea" : "#d8b4fe",
            shape: "arrowDown",
            text: "S",
          });
        } else if (sig.kind === "stopping_volume") {
          markers.push({
            time: sig.time,
            position: "belowBar",
            color: isLight ? "#0284c7" : "#38bdf8",
            shape: "arrowUp",
            text: "SV",
          });
        }
      }
    }

    markers.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    return markers;
  }, [interval, chartData?.points, showDdFtd, showVsa, vsaResult, isLight]);

  // Supertrend calculation for the current chart points & config
  const supertrendSeries = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const res = calculateSupertrend(chartData.points, supertrendConfig);

    const upLineData: { time: string; value?: number }[] = [];
    const dnLineData: { time: string; value?: number }[] = [];
    const bandData: SupertrendBandItem[] = [];
    const buyMarkers: any[] = [];
    const sellMarkers: any[] = [];

    res.points.forEach((pt, idx) => {
      const time = toChartTime(pt.time);
      if (!time) return;
      if (pt.trend === 1) {
        upLineData.push({ time, value: pt.value });
        dnLineData.push({ time });
      } else {
        dnLineData.push({ time, value: pt.value });
        upLineData.push({ time });
      }

      const rawPt = chartData.points[idx];
      const price = rawPt
        ? (rawPt.open + rawPt.high + rawPt.low + rawPt.close) / 4
        : pt.value;
      bandData.push({
        time,
        price,
        supertrend: pt.value,
        trend: pt.trend,
      });

      if (pt.buySignal) {
        buyMarkers.push({
          time,
          position: "belowBar",
          color: "#22c55e",
          shape: "arrowUp",
          text: "BUY",
          size: 2,
        });
      } else if (pt.sellSignal) {
        sellMarkers.push({
          time,
          position: "aboveBar",
          color: "#f43f5e",
          shape: "arrowDown",
          text: "SELL",
          size: 2,
        });
      }
    });

    return {
      raw: res,
      upLineData,
      dnLineData,
      bandData,
      buyMarkers,
      sellMarkers,
    };
  }, [chartData?.points, supertrendConfig]);

  const supertrendMap = useMemo(() => {
    const map = new Map<string, { value: number; trend: 1 | -1 }>();
    if (!supertrendSeries?.raw?.points) return map;
    for (let i = 0; i < supertrendSeries.raw.points.length; i++) {
      const pt = supertrendSeries.raw.points[i];
      const chartTime = toChartTime(pt.time) || pt.time;
      map.set(chartTime, { value: pt.value, trend: pt.trend });
    }
    return map;
  }, [supertrendSeries]);

  const latestSupertrendInfo = useMemo(() => {
    if (!supertrendSeries?.raw?.points || supertrendSeries.raw.points.length === 0) return null;
    const lastPt = supertrendSeries.raw.points[supertrendSeries.raw.points.length - 1];
    return lastPt ? { value: lastPt.value, trend: lastPt.trend } : null;
  }, [supertrendSeries]);

  // 강환국선: 2025-04-07 기점 분기 20% 복리 성장 추세선 (KOSPI 전용)
  const khkLineData = useMemo(() => {
    if (!isKospi || !chartData?.points) return [];
    const START_DATE = "2025-04-07";
    const V_START = 2325.68;
    const DAILY_RATE = 1.0020194255856663;
    const startMs = new Date("2025-04-07T00:00:00Z").getTime();
    const ONE_DAY_MS = 86400000;

    return chartData.points
      .filter((p) => p.date >= START_DATE)
      .map((p) => {
        const curMs = new Date(`${p.date}T00:00:00Z`).getTime();
        const diffDays = Math.round((curMs - startMs) / ONE_DAY_MS);
        const val = Math.round(V_START * Math.pow(DAILY_RATE, diffDays) * 10) / 10;
        return {
          time: (toChartTime(p.date) || p.date) as any,
          value: val,
        };
      });
  }, [isKospi, chartData?.points]);

  const khkMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < khkLineData.length; i++) {
      map.set(khkLineData[i].time as string, khkLineData[i].value);
    }
    return map;
  }, [khkLineData]);

  const latestKhkInfo = useMemo(() => {
    if (!khkLineData || khkLineData.length === 0) return null;
    return khkLineData[khkLineData.length - 1]?.value ?? null;
  }, [khkLineData]);

  // RSI calculation for current chart points & period
  const rsiResult = useMemo<RsiResult | null>(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const rawPts = chartData.points
      .map((p) => {
        const time = toChartTime(p.date);
        if (!time || p.close == null || !Number.isFinite(p.close)) return null;
        return { time, close: p.close };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    return calculateRsi(rawPts, { period: rsiPeriod });
  }, [chartData?.points, rsiPeriod]);

  const rsiMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!rsiResult) return map;
    for (const p of rsiResult.points) {
      map.set(p.time, p.rsi);
    }
    return map;
  }, [rsiResult]);

  const latestRsiInfo = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const lastPt = chartData.points[chartData.points.length - 1];
    const time = toChartTime(lastPt.date) || lastPt.date;
    return rsiMap.get(time) ?? lastPt.rsi ?? null;
  }, [chartData?.points, rsiMap]);

  // MACD calculation for current chart points
  const macdResult = useMemo<MacdResult | null>(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const rawPts = chartData.points
      .map((p) => {
        const time = toChartTime(p.date);
        if (!time || p.close == null || !Number.isFinite(p.close)) return null;
        return { time, close: p.close };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    return calculateMacd(rawPts, { fastPeriod: 12, slowPeriod: 26, signalPeriod: 9 });
  }, [chartData?.points]);

  const macdMap = useMemo(() => {
    const map = new Map<string, { macd: number; signal: number; histogram: number; color: string }>();
    if (!macdResult) return map;
    for (const p of macdResult.points) {
      map.set(p.time, { macd: p.macd, signal: p.signal, histogram: p.histogram, color: p.color });
    }
    return map;
  }, [macdResult]);

  const latestMacdInfo = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const lastPt = chartData.points[chartData.points.length - 1];
    const time = toChartTime(lastPt.date) || lastPt.date;
    return macdMap.get(time) ?? null;
  }, [chartData?.points, macdMap]);

  // Stochastic Slow calculation (5,3,3 / 10,6,6 / 20,12,12)
  const stochResult = useMemo<MultiStochResult | null>(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const bars = chartData.points
      .map((p) => {
        const time = toChartTime(p.date);
        const close = toFiniteNumber(p.close);
        if (!time || close == null) return null;
        const high = toFiniteNumber(p.high) ?? close;
        const low = toFiniteNumber(p.low) ?? close;
        return { time, high, low, close };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);
    return calculateMultiStochasticSlow(bars);
  }, [chartData?.points]);

  const stochMap = useMemo(() => {
    const map = new Map<string, { short: number; mid: number; long: number }>();
    if (!stochResult) return map;
    const len = stochResult.short.length;
    for (let i = 0; i < len; i++) {
      const time = stochResult.short[i].time;
      map.set(time, {
        short: stochResult.short[i].k,
        mid: stochResult.mid[i]?.k ?? 50,
        long: stochResult.long[i]?.k ?? 50,
      });
    }
    return map;
  }, [stochResult]);

  const latestStochInfo = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const lastPt = chartData.points[chartData.points.length - 1];
    const time = toChartTime(lastPt.date) || lastPt.date;
    return stochMap.get(time) ?? null;
  }, [chartData?.points, stochMap]);

  // ATR% Multiple from 50MA calculation (ATR_M)
  const atrMResult = useMemo<AtrMultipleResult | null>(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const bars = chartData.points
      .map((p) => {
        const time = toChartTime(p.date);
        const close = toFiniteNumber(p.close);
        if (!time || close == null) return null;
        const high = toFiniteNumber(p.high) ?? close;
        const low = toFiniteNumber(p.low) ?? close;
        return { time, high, low, close };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);
    return calculateAtrMultiple(bars, { smaPeriod: 50, atrPeriod: 14 });
  }, [chartData?.points]);

  const atrMMap = useMemo(() => {
    const map = new Map<string, AtrMultiplePoint>();
    if (!atrMResult) return map;
    for (const p of atrMResult.points) {
      map.set(p.time, p);
    }
    return map;
  }, [atrMResult]);

  const latestAtrMInfo = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const lastPt = chartData.points[chartData.points.length - 1];
    const time = toChartTime(lastPt.date) || lastPt.date;
    return atrMMap.get(time) ?? null;
  }, [chartData?.points, atrMMap]);

  // ATR10 (Wilder's RMA 10 of True Range) for Long Position 3×ATR10 default stop
  const latestAtr10 = useMemo(() => {
    const pts = chartData?.points;
    if (!pts || pts.length < 2) return null;
    const trs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const h = toFiniteNumber(pts[i].high) ?? toFiniteNumber(pts[i].close);
      const l = toFiniteNumber(pts[i].low) ?? toFiniteNumber(pts[i].close);
      const prevC = i > 0 ? toFiniteNumber(pts[i - 1].close) : null;
      if (h == null || l == null) continue;
      const tr = prevC != null
        ? Math.max(h - l, Math.abs(h - prevC), Math.abs(l - prevC))
        : h - l;
      trs.push(tr);
    }
    const period = 10;
    if (trs.length < period) return null;
    let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
    for (let i = period; i < trs.length; i++) {
      atr = (atr * (period - 1) + trs[i]) / period;
    }
    return Number.isFinite(atr) && atr > 0 ? atr : null;
  }, [chartData?.points]);
  const latestAtr10Ref = useRef<number | null>(null);
  latestAtr10Ref.current = latestAtr10 ?? latestAtrMInfo?.atr14 ?? null;

  const macroStartDate = useMemo(() => {
    const first = chartData?.points?.[0]?.date;
    return first ? (toChartTime(first) || first) : undefined;
  }, [chartData?.points]);
  const { data: macroData } = useMacroData(macroStartDate, undefined, showMacro);
  const macroAlignedMap = useMemo(() => {
    const map = new Map<string, MacroTimePoint[]>();
    if (!showMacro || !chartData?.points?.length || !macroData?.data?.length) return map;
    const avwapDates = chartData.points
      .map((p) => toChartTime(p.date))
      .filter((d): d is string => d !== null);
    const sortedMacro = [...macroData.data].sort((a, b) => (a.date > b.date ? 1 : -1));
    selectedMacroDefs.forEach((ind) => {
      map.set(ind.id, alignMacroSeries(avwapDates, sortedMacro, ind.id));
    });
    return map;
  }, [showMacro, chartData?.points, macroData?.data, selectedMacroDefs]);

  const { t2108Series, t2108Map, latestT2108 } = useMemo(() => {
    const series: ({ time: string; value: number } | { time: string })[] = [];
    const map = new Map<string, number>();
    const raw = t2108SourceMarket ? t2108RawByMarket[t2108SourceMarket] : undefined;
    if (!t2108SourceMarket || !showT2108 || !chartData?.points?.length || !raw?.length) {
      return { t2108Series: series, t2108Map: map, latestT2108: null as number | null };
    }
    const barDates = chartData.points
      .map((p) => toChartTime(p.date))
      .filter((d): d is string => d !== null);
    let j = 0;
    let lastVal: number | null = null;
    for (let i = 0; i < barDates.length; i++) {
      const d = barDates[i];
      const nextD = i + 1 < barDates.length ? barDates[i + 1] : undefined;
      while (j < raw.length) {
        if (nextD !== undefined && raw[j].date >= nextD) break;
        lastVal = raw[j].value;
        j++;
      }
      if (lastVal !== null) {
        series.push({ time: d, value: lastVal });
        map.set(d, lastVal);
      } else {
        // Whitespace point keeps logical bar indices 1:1 with main chart for setVisibleLogicalRange sync
        series.push({ time: d });
      }
    }
    return { t2108Series: series, t2108Map: map, latestT2108: lastVal };
  }, [t2108SourceMarket, showT2108, chartData?.points, t2108RawByMarket]);

  // ADX (14) & PDI / MDI calculation
  const adxResult = useMemo<AdxResult | null>(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const bars = chartData.points
      .map((p) => {
        const time = toChartTime(p.date);
        const close = toFiniteNumber(p.close);
        if (!time || close == null) return null;
        const high = toFiniteNumber(p.high) ?? close;
        const low = toFiniteNumber(p.low) ?? close;
        return { time, high, low, close };
      })
      .filter((b): b is NonNullable<typeof b> => b !== null);
    return calculateAdx(bars, { period: 14 });
  }, [chartData?.points]);

  const adxMap = useMemo(() => {
    const map = new Map<string, AdxPoint>();
    if (!adxResult) return map;
    for (const p of adxResult.points) {
      map.set(p.time, p);
    }
    return map;
  }, [adxResult]);

  const latestAdxInfo = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const lastPt = chartData.points[chartData.points.length - 1];
    const time = toChartTime(lastPt.date) || lastPt.date;
    return adxMap.get(time) ?? null;
  }, [chartData?.points, adxMap]);

  // Reset KOSDAQ benchmark toggle to KOSPI default on symbol change
  useEffect(() => {
    setKrBenchmarkChoice("kospi");
  }, [symbol]);

  // Mansfield RS vs benchmark index close calculation (stocks / ETFs only)
  const mansfieldResult = useMemo<MansfieldResult | null>(() => {
    if (!isAssetSymbol || !chartData?.points || chartData.points.length === 0 || !benchmarkChartData?.points) {
      return null;
    }
    const stockPts = chartData.points
      .map((p) => {
        const time = toChartTime(p.date);
        const close = toFiniteNumber(p.close);
        if (!time || close == null) return null;
        return { time, close };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    const benchPts = benchmarkChartData.points
      .map((p) => {
        const time = toChartTime(p.date);
        const close = toFiniteNumber(p.close);
        if (!time || close == null) return null;
        return { time, close };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    return calculateMansfieldRs(stockPts, benchPts, interval);
  }, [isAssetSymbol, chartData?.points, benchmarkChartData?.points, interval]);

  const mansfieldMap = useMemo(() => {
    const map = new Map<string, { rs: number | null; benchmarkClose: number | null }>();
    if (!mansfieldResult) return map;
    for (const p of mansfieldResult.points) {
      map.set(p.time, { rs: p.rs, benchmarkClose: p.benchmarkClose });
    }
    return map;
  }, [mansfieldResult]);

  const latestMansfieldInfo = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    const lastPt = chartData.points[chartData.points.length - 1];
    const time = toChartTime(lastPt.date) || lastPt.date;
    return mansfieldMap.get(time) ?? null;
  }, [chartData?.points, mansfieldMap]);

  const [hoveredData, setHoveredData] = useState<{
    time: string;
    ohlc?: { open: number; high: number; low: number; close: number; volume: number; changePct?: number | null };
    rsi?: number | null;
    mdd?: number | null;
    mansfield?: { rs: number | null; benchmarkClose: number | null } | null;
    dd52w?: number | null;
    dd3y?: number | null;
    h52Chg?: number | null;
    vixFix?: number | null;
    amount?: number | null;
    amountSma50?: number | null;
    vwap?: number | null;
    hvwap?: number | null;
    lvwap?: number | null;
    ma?: Record<string, number | null>;
    hpTrend?: number | null;
    hpDev?: number | null;
    supertrend?: { value: number; trend: 1 | -1 } | null;
    khkLine?: number | null;
    macd?: { macd: number; signal: number; histogram: number; color: string } | null;
    stoch?: { short: number; mid: number; long: number } | null;
    atrM?: AtrMultiplePoint | null;
    adx?: AdxPoint | null;
    isDd?: boolean | null;
    ddCount?: number | null;
    ddLevel?: "normal" | "caution" | "danger" | null;
    isFtd?: boolean | null;
    ftdStatus?: "confirmed" | "failed" | null;
  } | null>(null);

  // Select stock from search
  const handleSelectStock = useCallback((stock: StockSearchResult) => {
    isSelectingRef.current = true;
    const nextType = stock.market === "ETF" || stock.market === "US_ETF" ? "etf" : "stock";
    const nextCountry =
      stock.market === "US_ETF" ||
      stock.market === "US" ||
      stock.market === "NASDAQ" ||
      stock.market === "NYSE" ||
      stock.market === "AMEX"
        ? "us"
        : "kr";
    if (stock.market === "ETF" || stock.market === "US_ETF") {
      setSearchType("etf");
    } else {
      setSearchType("stock");
    }
    if (nextCountry === "us") {
      setSearchCountry("us");
    } else {
      setSearchCountry("kr");
    }
    setSymbol(stock.code);
    setSearchQuery(`${stock.name} (${stock.code})`);
    setShowDropdown(false);
    setSelectedIndex(-1);
    syncTrendStockUrl(router, searchParams, "avwap", {
      code: stock.code,
      name: stock.name,
      type: nextType,
      country: nextCountry,
    });
    searchInputRef.current?.blur();
    setTimeout(() => {
      isSelectingRef.current = false;
    }, 150);
  }, [router, searchParams]);

  // AVWAP 관심종목(노선별 그룹) 조회 — primary pane 전용
  const { data: watchGroups } = useQuery({
    queryKey: ["avwapWatchlist"],
    queryFn: api.getAvwapWatchlist,
    enabled: !isSecondaryPane,
    staleTime: 5 * 60 * 1000,
  });
  const [selectedWatchGroupId, setSelectedWatchGroupId] = useState<number | null>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = Number(localStorage.getItem("mtt_avwap_watch_group"));
        if (Number.isFinite(saved) && saved > 0) return saved;
      } catch {}
    }
    return null;
  });
  const [isWatchlistOpen, setIsWatchlistOpen] = useState<boolean>(() => {
    if (isSecondaryPane) return false;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_avwap_watchlist_open");
        if (saved !== null) return saved === "true";
      } catch {}
      return window.innerWidth >= 1024;
    }
    return false;
  });
  const [isToolbarExpanded, setIsToolbarExpanded] = useState<boolean>(() => {
    if (isSecondaryPane) return false;
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("mtt_avwap_toolbar_expanded");
        if (saved !== null) return saved === "true";
      } catch {}
      return window.innerWidth >= 768;
    }
    return true;
  });
  const toggleToolbarExpanded = useCallback(() => {
    setIsToolbarExpanded((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mtt_avwap_toolbar_expanded", String(next));
      } catch {}
      return next;
    });
  }, []);
  const toggleWatchlistOpen = useCallback(() => {
    setIsWatchlistOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("mtt_avwap_watchlist_open", String(next));
      } catch {}
      return next;
    });
  }, []);
  useEffect(() => {
    if (isSecondaryPane) return;
    window.dispatchEvent(new CustomEvent("mtt:avwap-watchlist-mounted", { detail: { mounted: true } }));
    const onToggle = () => toggleWatchlistOpen();
    window.addEventListener("mtt:toggle-avwap-watchlist", onToggle);
    return () => {
      window.removeEventListener("mtt:toggle-avwap-watchlist", onToggle);
      window.dispatchEvent(new CustomEvent("mtt:avwap-watchlist-mounted", { detail: { mounted: false } }));
    };
  }, [isSecondaryPane, toggleWatchlistOpen]);
  const activeWatchGroup = useMemo(() => {
    if (!watchGroups || watchGroups.length === 0) return null;
    return watchGroups.find((g) => g.id === selectedWatchGroupId) || watchGroups[0];
  }, [watchGroups, selectedWatchGroupId]);

  const handleSelectWatchItem = useCallback(
    (item: AvwapWatchItem) => {
      if (!item.supported) return;
      const marketLabel =
        item.country === "us"
          ? item.asset_type === "etf"
            ? "US_ETF"
            : "US"
          : item.asset_type === "etf"
          ? "ETF"
          : "KOSPI";
      handleSelectStock({ code: item.code, name: item.name, market: marketLabel });
    },
    [handleSelectStock]
  );

  const handleStepWatchItem = useCallback(
    (delta: -1 | 1) => {
      if (!activeWatchGroup) return;
      const supported = activeWatchGroup.items.filter((it) => it.supported);
      if (supported.length === 0) return;
      const curIdx = supported.findIndex(
        (it) => symbol && it.code.toUpperCase() === symbol.toUpperCase()
      );
      const nextIdx =
        curIdx < 0
          ? 0
          : (curIdx + delta + supported.length) % supported.length;
      handleSelectWatchItem(supported[nextIdx]);
    },
    [activeWatchGroup, symbol, handleSelectWatchItem]
  );

  // Clear stock search and return to market index mode
  const handleClearStock = useCallback((targetMarket?: AvwapMarket) => {
    isSelectingRef.current = true;
    setSymbol(null);
    setSearchQuery("");
    setShowDropdown(false);
    setSelectedIndex(-1);
    syncTrendStockUrl(router, searchParams, "avwap", null);
    if (targetMarket) {
      setMarket(targetMarket);
    }
    setTimeout(() => {
      isSelectingRef.current = false;
    }, 150);
  }, [router, searchParams]);

  const [showQuickAnchorPopover, setShowQuickAnchorPopover] = useState(false);
  const [showAnchorManagerModal, setShowAnchorManagerModal] = useState(false);

  const handleCloseQuickAnchor = useCallback(() => {
    setShowQuickAnchorPopover(false);
    setPickerDate(null);
  }, []);

  const handleCloseAnchorManager = useCallback(() => {
    setShowAnchorManagerModal(false);
  }, []);

  const handleCloseRsi = useCallback(() => {
    setShowRsiPopover(false);
  }, []);

  const handleChangeRsiPeriod = useCallback((newPeriod: number) => {
    setRsiPeriod(newPeriod);
    try {
      localStorage.setItem("mtt_rsi_period", JSON.stringify(newPeriod));
    } catch {}
  }, []);

  const handleResetRsiDefaults = useCallback(() => {
    setRsiPeriod(4);
    try {
      localStorage.setItem("mtt_rsi_period", JSON.stringify(4));
    } catch {}
  }, []);

  const handleCloseSupertrend = useCallback(() => {
    setShowSupertrendPopover(false);
  }, []);

  const handleChangeSupertrendConfig = useCallback((newCfg: SupertrendConfig) => {
    setSupertrendConfig(newCfg);
    try {
      localStorage.setItem("mtt_supertrend_config", JSON.stringify(newCfg));
    } catch {}
  }, []);

  const handleResetSupertrendDefaults = useCallback(() => {
    setSupertrendConfig(DEFAULT_SUPERTREND_CONFIG);
    try {
      localStorage.removeItem("mtt_supertrend_config");
    } catch {}
  }, []);

  const currentTarget = symbol || market;
  const { data: savedDrawings = EMPTY_DRAWINGS } = useAvwapDrawings(currentTarget, !!chartData);
  const currentTargetRef = useRef(currentTarget);
  currentTargetRef.current = currentTarget;

  // Streamlit Watchlist ("Daily Focus") registration
  const activeSymbolCode = chartData?.symbol || null;
  const { data: dailyFocusStatus } = useQuery({
    queryKey: ["dailyFocus", activeSymbolCode],
    queryFn: () => api.checkDailyFocus(activeSymbolCode!),
    enabled: !isSecondaryPane && !!activeSymbolCode,
    staleTime: 30 * 1000,
  });
  const [isAddingDailyFocus, setIsAddingDailyFocus] = useState(false);
  const [dailyFocusFeedback, setDailyFocusFeedback] = useState<string | null>(null);

  useEffect(() => {
    setDailyFocusFeedback(null);
  }, [activeSymbolCode]);

  const handleAddDailyFocus = useCallback(async () => {
    if (!activeSymbolCode || isAddingDailyFocus) return;
    setIsAddingDailyFocus(true);
    try {
      const pts = chartData?.points;
      const latestClose = pts && pts.length > 0 ? pts[pts.length - 1].close : null;
      const res = await api.addToDailyFocus({
        code: activeSymbolCode,
        name: chartData?.name || activeSymbolCode,
        entry_price: latestClose,
        atr14: latestAtrMInfo?.atr14 ?? null,
      });
      queryClient.setQueryData(["dailyFocus", activeSymbolCode], {
        code: activeSymbolCode,
        in_daily_focus: true,
      });
      setDailyFocusFeedback(res.added ? "등록됨" : "이미 등록됨");
      setTimeout(() => setDailyFocusFeedback(null), 2500);
    } catch (e) {
      console.error("Failed to add to Daily Focus:", e);
      setDailyFocusFeedback("실패");
      setTimeout(() => setDailyFocusFeedback(null), 2500);
    } finally {
      setIsAddingDailyFocus(false);
    }
  }, [activeSymbolCode, isAddingDailyFocus, chartData?.points, chartData?.name, latestAtrMInfo?.atr14, queryClient]);

  useEffect(() => {
    drawingsRef.current = savedDrawings;
    sortedDatesRef.current = chartData?.points?.map((p) => p.date) || [];
    if (drawingPrimitiveRef.current) {
      drawingPrimitiveRef.current.setState(
        savedDrawings,
        null,
        selectedDrawingId,
        sortedDatesRef.current
      );
    }
  }, [savedDrawings, selectedDrawingId, chartData?.points]);

  const syncNotePositions = useCallback(() => {
    const mainChart = chartsRef.current.get("main");
    const candleSeries = mainCandleSeriesRef.current;
    const notes = drawingsRef.current.filter((d) => d.drawing_type === "note" && d.points.length > 0);
    if (!mainChart || !candleSeries || notes.length === 0) {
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
      const y = candleSeries.priceToCoordinate(pt.price);
      if (x !== null && y !== null && Number.isFinite(x) && Number.isFinite(y)) {
        next[note.id] = { x, y };
      }
    }
    setNotePositions(next);
  }, []);

  useEffect(() => {
    syncNotePositions();
  }, [savedDrawings, chartData?.points, interval, chartType, priceScaleMode, syncNotePositions]);

  const handleToggleNoteCollapse = useCallback(
    async (note: ChartDrawingResponse) => {
      try {
        await api.updateAvwapDrawing(note.id, { collapsed: !note.collapsed });
        await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
      } catch (e) {
        console.error("Failed to toggle note collapse:", e);
      }
    },
    [currentTarget, queryClient]
  );

  const handleSaveNoteText = useCallback(
    async (note: ChartDrawingResponse, text: string) => {
      try {
        await api.updateAvwapDrawing(note.id, { text });
        setEditingNoteId(null);
        await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
      } catch (e) {
        console.error("Failed to save note text:", e);
      }
    },
    [currentTarget, queryClient]
  );

  const handleDeleteDrawing = useCallback(
    async (id: string) => {
      try {
        if (selectedDrawingIdRef.current === id) setSelectedDrawingId(null);
        if (editingNoteId === id) setEditingNoteId(null);
        await api.deleteAvwapDrawing(id);
        await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
      } catch (e) {
        console.error("Failed to delete drawing:", e);
      }
    },
    [currentTarget, editingNoteId, queryClient]
  );

  const handleCreateDrawingFromChart = useCallback(
    (tool: ChartDrawingType, points: ChartDrawingPoint[]) => {
      const targetKey = currentTargetRef.current;
      const color = drawingColorRef.current;
      api
        .addAvwapDrawing({
          market_or_symbol: targetKey,
          drawing_type: tool,
          points,
          text: tool === "note" ? "" : undefined,
          collapsed: false,
          color,
          line_width: 2,
          extend_right: false,
          interval_mask: "ALL",
        })
        .then(async (created) => {
          await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", targetKey] });
          if (tool === "note") {
            setEditingNoteId(created.id);
          } else {
            setSelectedDrawingId(created.id);
          }
        })
        .catch((err) => console.error("Failed to save drawing:", err));
    },
    [queryClient]
  );

  const handleUpdateDrawingPointsFromChart = useCallback(
    (drawingId: string, points: ChartDrawingPoint[]) => {
      const targetKey = currentTargetRef.current;
      const updatedList = drawingsRef.current.map((d) =>
        d.id === drawingId ? { ...d, points } : d
      );
      drawingsRef.current = updatedList;
      queryClient.setQueryData<ChartDrawingResponse[]>(["avwapDrawings", targetKey], updatedList);
      api
        .updateAvwapDrawing(drawingId, { points })
        .then(() => queryClient.invalidateQueries({ queryKey: ["avwapDrawings", targetKey] }))
        .catch((err) => {
          console.error("Failed to update drawing:", err);
          queryClient.invalidateQueries({ queryKey: ["avwapDrawings", targetKey] });
        });
    },
    [queryClient]
  );

  const handleToggleSelectedExtendRight = useCallback(async () => {
    const sel = drawingsRef.current.find((d) => d.id === selectedDrawingIdRef.current);
    if (!sel) return;
    try {
      await api.updateAvwapDrawing(sel.id, { extend_right: !sel.extend_right });
      await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
    } catch (e) {
      console.error("Failed to toggle extend_right:", e);
    }
  }, [currentTarget, queryClient]);

  const [hlinePriceInput, setHlinePriceInput] = useState<string>("");
  const [longPosInputs, setLongPosInputs] = useState<{ entry: string; stop: string; target: string }>({
    entry: "",
    stop: "",
    target: "",
  });
  const [longPosSyncFeedback, setLongPosSyncFeedback] = useState<string | null>(null);

  useEffect(() => {
    const sel = savedDrawings.find((d) => d.id === selectedDrawingId);
    const nextHline =
      sel?.drawing_type === "hline" && sel.points.length > 0
        ? String(Math.round(sel.points[0].price))
        : "";
    setHlinePriceInput((prev) => (prev === nextHline ? prev : nextHline));

    const nextLong =
      sel?.drawing_type === "long_pos" && sel.points.length >= 3
        ? {
            entry: String(Math.round(sel.points[0].price)),
            stop: String(Math.round(sel.points[1].price)),
            target: String(Math.round(sel.points[2].price)),
          }
        : { entry: "", stop: "", target: "" };
    setLongPosInputs((prev) =>
      prev.entry === nextLong.entry && prev.stop === nextLong.stop && prev.target === nextLong.target
        ? prev
        : nextLong
    );
    setLongPosSyncFeedback((prev) => (prev === null ? prev : null));
  }, [selectedDrawingId, savedDrawings]);

  const commitLongPosPoints = useCallback(
    async (sel: ChartDrawingResponse, entry: number, stop: number, target: number) => {
      const nextEntry = Math.max(1, Math.round(entry));
      const nextStop = Math.max(1, Math.min(nextEntry - 1, Math.round(stop)));
      const nextTarget = Math.max(nextEntry + 1, Math.round(target));
      const nextPoints: ChartDrawingPoint[] = [
        { ...sel.points[0], price: nextEntry },
        { ...sel.points[1], price: nextStop },
        { ...sel.points[2], price: nextTarget },
      ];
      const updatedList = drawingsRef.current.map((d) =>
        d.id === sel.id ? { ...d, points: nextPoints } : d
      );
      drawingsRef.current = updatedList;
      drawingPrimitiveRef.current?.setState(updatedList, null, sel.id, sortedDatesRef.current);
      queryClient.setQueryData<ChartDrawingResponse[]>(["avwapDrawings", currentTarget], updatedList);
      setLongPosInputs({
        entry: String(nextEntry),
        stop: String(nextStop),
        target: String(nextTarget),
      });
      try {
        await api.updateAvwapDrawing(sel.id, { points: nextPoints });
        await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
      } catch (e) {
        console.error("Failed to update long_pos:", e);
        await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
      }
    },
    [currentTarget, queryClient]
  );

  const handleApplyLongPosInputs = useCallback(async () => {
    const sel = drawingsRef.current.find((d) => d.id === selectedDrawingIdRef.current);
    if (!sel || sel.drawing_type !== "long_pos" || sel.points.length < 3) return;
    const origEntry = Math.round(sel.points[0].price);
    const origStop = Math.round(sel.points[1].price);
    const origTarget = Math.round(sel.points[2].price);

    const parsedEntry = Math.round(Number(longPosInputs.entry.replace(/,/g, "").trim()));
    const parsedStop = Math.round(Number(longPosInputs.stop.replace(/,/g, "").trim()));
    const parsedTarget = Math.round(Number(longPosInputs.target.replace(/,/g, "").trim()));
    if (!Number.isFinite(parsedEntry) || parsedEntry <= 0) return;

    const entryChanged = parsedEntry !== origEntry;
    const stopChanged = Number.isFinite(parsedStop) && parsedStop > 0 && parsedStop !== origStop;
    const targetChanged = Number.isFinite(parsedTarget) && parsedTarget > 0 && parsedTarget !== origTarget;

    let finalStop = Number.isFinite(parsedStop) && parsedStop > 0 ? parsedStop : origStop;
    let finalTarget = Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : origTarget;

    if (entryChanged && !stopChanged && !targetChanged) {
      const atr = latestAtr10Ref.current ?? Math.max(1, parsedEntry * 0.03);
      finalStop = Math.max(1, Math.min(parsedEntry - 1, Math.round(parsedEntry - 3 * atr)));
      finalTarget = Math.round(parsedEntry + 3 * (parsedEntry - finalStop));
    } else if ((stopChanged || entryChanged) && !targetChanged) {
      finalStop = Math.max(1, Math.min(parsedEntry - 1, finalStop));
      finalTarget = Math.round(parsedEntry + 3 * (parsedEntry - finalStop));
    }
    await commitLongPosPoints(sel, parsedEntry, finalStop, finalTarget);
  }, [commitLongPosPoints, longPosInputs]);

  const handleLongPosPreset = useCallback(
    async (mode: "atr3" | 2 | 3 | 5) => {
      const sel = drawingsRef.current.find((d) => d.id === selectedDrawingIdRef.current);
      if (!sel || sel.drawing_type !== "long_pos" || sel.points.length < 3) return;
      const entry = Math.round(sel.points[0].price);
      let stop = Math.round(sel.points[1].price);
      let target = Math.round(sel.points[2].price);
      if (mode === "atr3") {
        const atr = latestAtr10Ref.current ?? Math.max(1, entry * 0.03);
        stop = Math.max(1, Math.min(entry - 1, Math.round(entry - 3 * atr)));
        target = Math.round(entry + 3 * (entry - stop));
      } else {
        target = Math.round(entry + mode * Math.max(1, entry - stop));
      }
      await commitLongPosPoints(sel, entry, stop, target);
    },
    [commitLongPosPoints]
  );

  const handleLoadLongPosFromDailyFocus = useCallback(async () => {
    const sel = drawingsRef.current.find((d) => d.id === selectedDrawingIdRef.current);
    if (!sel || sel.drawing_type !== "long_pos" || sel.points.length < 3 || !activeSymbolCode) return;
    try {
      const df = await api.checkDailyFocus(activeSymbolCode);
      if (!df.in_daily_focus || !df.entry_price || df.entry_price <= 0) {
        setLongPosSyncFeedback("가격 없음");
        setTimeout(() => setLongPosSyncFeedback(null), 2500);
        return;
      }
      const entry = Math.round(df.entry_price);
      const atr = df.atr14 && df.atr14 > 0 ? df.atr14 : (latestAtr10Ref.current ?? Math.max(1, entry * 0.03));
      const stop =
        df.stop_price && df.stop_price > 0 && df.stop_price < entry
          ? Math.round(df.stop_price)
          : Math.max(1, Math.min(entry - 1, Math.round(entry - 3 * atr)));
      const target =
        df.sell_price && df.sell_price > entry
          ? Math.round(df.sell_price)
          : Math.round(entry + 3 * (entry - stop));
      await commitLongPosPoints(sel, entry, stop, target);
      setLongPosSyncFeedback("불러옴 ✓");
      setTimeout(() => setLongPosSyncFeedback(null), 2500);
    } catch (e) {
      console.error("Failed to load Daily Focus prices:", e);
      setLongPosSyncFeedback("실패");
      setTimeout(() => setLongPosSyncFeedback(null), 2500);
    }
  }, [activeSymbolCode, commitLongPosPoints]);

  const handleApplyHlinePrice = useCallback(async () => {
    const sel = drawingsRef.current.find((d) => d.id === selectedDrawingIdRef.current);
    if (!sel || sel.drawing_type !== "hline" || sel.points.length === 0) return;
    const parsed = Math.round(Number(hlinePriceInput.replace(/,/g, "").trim()));
    if (!Number.isFinite(parsed) || parsed <= 0) return;

    const nextPoints = [{ ...sel.points[0], price: parsed }];
    const updatedList = drawingsRef.current.map((d) =>
      d.id === sel.id ? { ...d, points: nextPoints } : d
    );
    drawingsRef.current = updatedList;
    drawingPrimitiveRef.current?.setState(updatedList, null, sel.id, sortedDatesRef.current);
    queryClient.setQueryData<ChartDrawingResponse[]>(["avwapDrawings", currentTarget], updatedList);
    setHlinePriceInput(String(parsed));
    try {
      await api.updateAvwapDrawing(sel.id, { points: nextPoints });
      await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
    } catch (e) {
      console.error("Failed to update hline price:", e);
      await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
    }
  }, [currentTarget, hlinePriceInput, queryClient]);

  const handleChangeDrawingColor = useCallback(
    async (color: string) => {
      setDrawingColor(color);
      const selId = selectedDrawingIdRef.current;
      if (!selId) return;
      const updatedList = drawingsRef.current.map((d) =>
        d.id === selId ? { ...d, color } : d
      );
      drawingsRef.current = updatedList;
      drawingPrimitiveRef.current?.setState(
        updatedList,
        null,
        selId,
        sortedDatesRef.current
      );
      queryClient.setQueryData<ChartDrawingResponse[]>(["avwapDrawings", currentTarget], updatedList);
      try {
        await api.updateAvwapDrawing(selId, { color });
        await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
      } catch (e) {
        console.error("Failed to update drawing color:", e);
        await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
      }
    },
    [currentTarget, queryClient]
  );

  const handleResetDrawings = useCallback(async () => {
    if (!confirm(`'${currentTarget}' 차트의 모든 작도 및 메모를 삭제하시겠습니까?`)) return;
    try {
      setSelectedDrawingId(null);
      setEditingNoteId(null);
      await api.resetAvwapDrawings(currentTarget);
      await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", currentTarget] });
    } catch (e) {
      console.error("Failed to reset drawings:", e);
    }
  }, [currentTarget, queryClient]);

  const currentTargetDisplayName =
    chartData?.name || (symbol ? symbol : MARKET_BUTTONS.find((b) => b.id === market)?.label || market.toUpperCase());

  // Unified anchor list for management modal
  const unifiedAnchors: UnifiedAnchorItem[] = useMemo(() => {
    if (!chartData?.anchors) return [];
    return chartData.anchors.map((anc) => {
      const isCustom = anc.id.startsWith("anc_") || !anc.id.startsWith("anchor_");
      return {
        id: anc.id,
        name: anc.name || anc.anchor_date,
        anchor_date: anc.anchor_date,
        color: anc.color,
        isCustom,
        isEnabled: enabledAnchors.has(anc.id),
      };
    });
  }, [chartData?.anchors, enabledAnchors]);

  const handleAddCustomAnchor = useCallback(async (date: string, label: string, color: string) => {
    try {
      const newAnc = await api.addCustomAnchor({
        market_or_symbol: currentTarget,
        anchor_date: date,
        label: label || undefined,
        color: color || "#ec4899",
        interval_mask: "ALL",
      });
      addLocalCustomAnchor(currentTarget, {
        id: newAnc.id,
        market_or_symbol: currentTarget,
        anchor_date: date,
        label: label || undefined,
        color: color || "#ec4899",
      });
      setEnabledAnchors((prev) => {
        const next = new Set(prev);
        next.add(newAnc.id);
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: ["avwapChart"] });
    } catch (e) {
      console.error("Failed to add custom anchor:", e);
      alert("앵커 추가에 실패했습니다.");
    }
  }, [currentTarget, queryClient]);

  const handleUpdateCustomAnchor = useCallback(async (id: string, date: string, label: string, color: string) => {
    try {
      await api.updateCustomAnchor(id, {
        anchor_date: date,
        label: label || undefined,
        color: color,
      });
      await queryClient.invalidateQueries({ queryKey: ["avwapChart"] });
    } catch (e) {
      console.error("Failed to update custom anchor:", e);
      alert("앵커 수정에 실패했습니다.");
    }
  }, [queryClient]);

  const handleDeleteAnchor = useCallback(async (id: string, anchorDate: string, isCustom: boolean = true) => {
    try {
      await api.deleteCustomAnchor(id, currentTarget, anchorDate);
      if (isCustom) {
        removeLocalCustomAnchor(currentTarget, id);
      }
      setEnabledAnchors((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: ["avwapChart"] });
    } catch (e) {
      console.error("Failed to delete anchor:", e);
      alert("앵커 삭제에 실패했습니다.");
    }
  }, [currentTarget, queryClient]);

  const handleResetToDefaults = useCallback(async () => {
    try {
      await api.resetAnchors(currentTarget);
      setLocalCustomAnchors(currentTarget, []);
      await queryClient.invalidateQueries({ queryKey: ["avwapChart"] });
    } catch (e) {
      console.error("Failed to reset anchors:", e);
    }
  }, [currentTarget, queryClient]);


  // Toggle individual anchor
  const toggleAnchor = useCallback((id: string) => {
    setEnabledAnchors((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (selectedLineIdRef.current === id) {
          setSelectedLineId(null);
        }
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleAllAnchors = useCallback((enable: boolean) => {
    if (enable && chartData?.anchors) {
      setEnabledAnchors(new Set(chartData.anchors.map((a) => a.id)));
    } else {
      setEnabledAnchors(new Set());
      if (
        selectedLineIdRef.current &&
        (selectedLineIdRef.current.startsWith("anc_") || selectedLineIdRef.current.startsWith("anchor_"))
      ) {
        setSelectedLineId(null);
      }
    }
  }, [chartData?.anchors]);


  const isStockMode = !!chartData?.symbol;
  const isEokUnit = chartData?.amount_unit === "억원";

  // Build chart layout when chartData arrives
  useEffect(() => {
    if (!containerRef.current || !chartData || chartData.points.length === 0) return;

    const scrollArea = containerRef.current;
    let onCustomWheel: (e: WheelEvent) => void;
    let initRafId: number | null = null;

    const handleMouseLeave = () => {
      if (verticalGuideRef.current) {
        verticalGuideRef.current.style.display = "none";
      }
      setHoveredData(null);
      clearCrosshairPriceLines();
    };
    scrollArea.addEventListener("mouseleave", handleMouseLeave);

    let cleanupDrawingDrag: (() => void) | null = null;

    const cleanup = () => {
      cleanupDrawingDrag?.();
      cleanupDrawingDrag = null;
      if (onCustomWheel) {
        scrollArea.removeEventListener("wheel", onCustomWheel);
      }
      scrollArea.removeEventListener("mouseleave", handleMouseLeave);
      chartsRef.current.forEach((c) => c.remove());
      chartsRef.current.clear();
      seriesRef.current.clear();
      anchorSeriesMapRef.current.clear();
      crosshairPriceLinesRef.current.clear();
      supertrendBandPrimitiveRef.current = null;
      ichimokuPrimitiveRef.current = null;
      hlcBarPrimitiveRef.current = null;
      vsaPrimitiveRef.current = null;
      drawingPrimitiveRef.current = null;
      mainCandleSeriesRef.current = null;
      monthlyGridPrimitivesRef.current = [];
      supertrendUpMarkersRef.current = null;
      supertrendDnMarkersRef.current = null;
      candleMarkersRef.current = null;
    };
    cleanup();
    if (isKojiroMode) return;

    const clearCrosshairPriceLines = () => {
      crosshairPriceLinesRef.current.forEach((pl) => {
        try {
          pl.applyOptions({ axisLabelVisible: false });
        } catch {}
      });
    };

    const updateCrosshairPriceLines = (pt: AvwapPoint, prevPt?: AvwapPoint) => {
      const plMap = crosshairPriceLinesRef.current;
      if (!plMap || plMap.size === 0) return;

      // 1. MDD / Drawdown
      const curDd =
        ddPeriod === "52w"
          ? (pt.dd_52w ?? pt.h52_chg ?? pt.mdd)
          : ddPeriod === "3y"
          ? (pt.dd_3y ?? pt.mdd)
          : pt.mdd;
      const mddPl = plMap.get("mdd");
      if (mddPl) {
        if (showLinesRef.current.mdd && curDd != null && Number.isFinite(curDd)) {
          mddPl.applyOptions({
            price: curDd,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          mddPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // 1.5 Mansfield RS
      if (isAssetSymbol && showMansfield) {
        const timeStr = toChartTime(pt.date);
        const mfInfo = timeStr ? mansfieldMap.get(timeStr) : undefined;
        const mfPl = plMap.get("mansfield_rs");
        if (mfPl) {
          if (mfInfo?.rs != null && Number.isFinite(mfInfo.rs)) {
            mfPl.applyOptions({
              price: mfInfo.rs,
              color: "#3b82f6",
              axisLabelVisible: true,
              title: "",
            });
          } else {
            mfPl.applyOptions({ axisLabelVisible: false });
          }
        }
      }

      // 2. Main Price (Candle Close)
      const closePl = plMap.get("close");
      if (closePl) {
        if (pt.close != null && Number.isFinite(pt.close)) {
          const isUp = isLight
            ? (pt.change_pct != null ? pt.change_pct >= 0 : (pt.open != null ? pt.close >= pt.open : true))
            : (pt.open != null ? pt.close >= pt.open : true);
          closePl.applyOptions({
            price: pt.close,
            color: isLight
              ? (isUp ? "#000000" : "#ef4444")
              : (isUp ? "#ef4444" : "#3b82f6"),
            axisLabelVisible: true,
            title: "",
          });
        } else {
          closePl.applyOptions({ axisLabelVisible: false });
        }
      }

      // MAs
      if (pt.ma) {
        Object.entries(pt.ma).forEach(([maName, val]) => {
          const maPl = plMap.get(`ma_${maName}`);
          if (maPl) {
            if (!showLinesRef.current.hiddenMas.has(maName) && val != null && Number.isFinite(val)) {
              maPl.applyOptions({
                price: val,
                axisLabelVisible: true,
                title: "",
              });
            } else {
              maPl.applyOptions({ axisLabelVisible: false });
            }
          }
        });
      }

      // BB Upper
      const bbPl = plMap.get("bb");
      if (bbPl) {
        if (showLinesRef.current.bb && pt.bb_upper != null && Number.isFinite(pt.bb_upper)) {
          bbPl.applyOptions({
            price: pt.bb_upper,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          bbPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // Base VWAP
      const vwapPl = plMap.get("vwap");
      if (vwapPl) {
        if (showLinesRef.current.vwap && pt.vwap != null && Number.isFinite(pt.vwap)) {
          vwapPl.applyOptions({
            price: pt.vwap,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          vwapPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // HVWAP
      const hvwapPl = plMap.get("hvwap");
      if (hvwapPl) {
        if (showLinesRef.current.hvwap && pt.hvwap != null && Number.isFinite(pt.hvwap)) {
          hvwapPl.applyOptions({
            price: pt.hvwap,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          hvwapPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // LVWAP
      const lvwapPl = plMap.get("lvwap");
      if (lvwapPl) {
        if (showLinesRef.current.lvwap && pt.lvwap != null && Number.isFinite(pt.lvwap)) {
          lvwapPl.applyOptions({
            price: pt.lvwap,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          lvwapPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // HP Trend
      const hpTrendPl = plMap.get("hp_trend");
      const hpInfo = hpMap.get(toChartTime(pt.date) || pt.date);
      if (hpTrendPl) {
        if (showLinesRef.current.hp && hpInfo?.trend != null && Number.isFinite(hpInfo.trend)) {
          hpTrendPl.applyOptions({
            price: hpInfo.trend,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          hpTrendPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // Supertrend
      const stPl = plMap.get("supertrend");
      const stInfo = supertrendMap.get(toChartTime(pt.date) || pt.date);
      if (stPl) {
        if (showLinesRef.current.supertrend && stInfo?.value != null && Number.isFinite(stInfo.value)) {
          stPl.applyOptions({
            price: stInfo.value,
            color: stInfo.trend === 1 ? "#10b981" : "#ef4444",
            axisLabelVisible: true,
            title: "",
          });
        } else {
          stPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // 강환국선
      const khkPl = plMap.get("khk_line");
      const khkVal = khkMap.get(toChartTime(pt.date) || pt.date);
      if (khkPl) {
        if (isKospi && showLinesRef.current.khk && khkVal != null && Number.isFinite(khkVal)) {
          khkPl.applyOptions({
            price: khkVal,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          khkPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // Anchors
      chartData?.anchors?.forEach((anc) => {
        const ancPl = plMap.get(`anc_${anc.id}`);
        if (ancPl) {
          if (enabledAnchorsRef.current.has(anc.id)) {
            const matchVal = anc.values.find((v) => v.date === pt.date)?.value;
            if (matchVal != null && Number.isFinite(matchVal)) {
              ancPl.applyOptions({
                price: matchVal,
                axisLabelVisible: true,
                title: "",
              });
            } else {
              ancPl.applyOptions({ axisLabelVisible: false });
            }
          } else {
            ancPl.applyOptions({ axisLabelVisible: false });
          }
        }
      });

      // HP Dev Panel
      const hpDevPl = plMap.get("hp_dev");
      if (hpDevPl) {
        if (showLinesRef.current.hp && hpInfo?.deviation != null && Number.isFinite(hpInfo.deviation)) {
          hpDevPl.applyOptions({
            price: hpInfo.deviation,
            color: hpInfo.deviation >= 100 ? "#f472b6" : "#3b82f6",
            axisLabelVisible: true,
            title: "",
          });
        } else {
          hpDevPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // 3. Volume & Vol MA
      const isUpBar = isLight
        ? (pt.change_pct != null ? pt.change_pct >= 0 : (pt.open != null ? pt.close >= pt.open : true))
        : (pt.open != null ? pt.close >= pt.open : true);
      const volPl = plMap.get("vol");
      if (volPl) {
        const volPrice = showLinesRef.current.volRatio
          ? (pt.volume != null && pt.vol_ma != null && Number.isFinite(pt.volume) && Number.isFinite(pt.vol_ma) && pt.vol_ma > 0
              ? (pt.volume / pt.vol_ma) * 100
              : null)
          : (pt.volume != null && Number.isFinite(pt.volume) ? pt.volume : null);
        if (showLinesRef.current.volume && volPrice != null) {
          volPl.applyOptions({
            price: volPrice,
            color: isLight
              ? (isUpBar ? "#000000" : "#ef4444")
              : (isUpBar ? "rgba(239, 68, 68, 0.9)" : "rgba(59, 130, 246, 0.9)"),
            axisLabelVisible: true,
            title: "",
          });
        } else {
          volPl.applyOptions({ axisLabelVisible: false });
        }
      }

      const volMaPl = plMap.get("vol_ma");
      if (volMaPl) {
        if (!showLinesRef.current.volRatio && showLinesRef.current.volume && pt.vol_ma != null && Number.isFinite(pt.vol_ma)) {
          volMaPl.applyOptions({
            price: pt.vol_ma,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          volMaPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // 4. Amount & SMA50
      const amtPl = plMap.get("amt");
      if (amtPl) {
        const amtPrice = showLinesRef.current.amtRatio
          ? (pt.amount != null && pt.amount_sma50 != null && Number.isFinite(pt.amount) && Number.isFinite(pt.amount_sma50) && pt.amount_sma50 > 0
              ? (pt.amount / pt.amount_sma50) * 100
              : null)
          : (pt.amount != null && Number.isFinite(pt.amount) ? pt.amount : null);
        if (amtPrice != null) {
          amtPl.applyOptions({
            price: amtPrice,
            color: isLight
              ? (isUpBar ? "#000000" : "#ef4444")
              : (isUpBar ? "rgba(239, 68, 68, 0.9)" : "rgba(59, 130, 246, 0.9)"),
            axisLabelVisible: true,
            title: "",
          });
        } else {
          amtPl.applyOptions({ axisLabelVisible: false });
        }
      }

      const amtSmaPl = plMap.get("amt_sma");
      if (amtSmaPl) {
        if (!showLinesRef.current.amtRatio && pt.amount_sma50 != null && Number.isFinite(pt.amount_sma50)) {
          amtSmaPl.applyOptions({
            price: pt.amount_sma50,
            axisLabelVisible: true,
            title: "",
          });
        } else {
          amtSmaPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // RSI Panel
      if (showRsi) {
        const timeStr = toChartTime(pt.date);
        const rsiVal = timeStr ? rsiMap.get(timeStr) : undefined;
        const rsiPl = plMap.get("rsi");
        if (rsiPl) {
          if (rsiVal !== undefined) {
            rsiPl.applyOptions({
              price: rsiVal,
              color: "#f59e0b",
              axisLabelVisible: true,
              title: "",
            });
          } else {
            rsiPl.applyOptions({ axisLabelVisible: false });
          }
        }
      }

      // T2108 Panel (US indices & KR indices)
      if (hasT2108 && showT2108) {
        const timeStr = toChartTime(pt.date);
        const val = timeStr ? t2108Map.get(timeStr) : undefined;
        const pl = plMap.get("t2108");
        if (pl) {
          if (val !== undefined) {
            pl.applyOptions({
              price: val,
              color: val < 20 ? "#ef4444" : "#22d3ee",
              axisLabelVisible: true,
              title: "",
            });
          } else {
            pl.applyOptions({ axisLabelVisible: false });
          }
        }
      }

      // 5. MACD Panel
      if (showMacd) {
        const timeStr = toChartTime(pt.date);
        const mInfo = timeStr ? macdMap.get(timeStr) : undefined;
        const histPl = plMap.get("macd_hist");
        const macdPl = plMap.get("macd_line");
        const sigPl = plMap.get("macd_sig");

        if (mInfo) {
          if (histPl) {
            histPl.applyOptions({
              price: mInfo.histogram,
              color: mInfo.color,
              axisLabelVisible: true,
              title: "",
            });
          }
          if (macdPl) {
            macdPl.applyOptions({
              price: mInfo.macd,
              color: "#3b82f6",
              axisLabelVisible: true,
              title: "",
            });
          }
          if (sigPl) {
            sigPl.applyOptions({
              price: mInfo.signal,
              color: "#f97316",
              axisLabelVisible: true,
              title: "",
            });
          }
        } else {
          if (histPl) histPl.applyOptions({ axisLabelVisible: false });
          if (macdPl) macdPl.applyOptions({ axisLabelVisible: false });
          if (sigPl) sigPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // 6. Stochastic Slow Panel
      if (showStoc) {
        const timeStr = toChartTime(pt.date);
        const sInfo = timeStr ? stochMap.get(timeStr) : undefined;
        const shortPl = plMap.get("stoch_short");
        const midPl = plMap.get("stoch_mid");
        const longPl = plMap.get("stoch_long");

        if (sInfo) {
          if (shortPl) {
            shortPl.applyOptions({
              price: sInfo.short,
              color: "#38bdf8",
              axisLabelVisible: true,
              title: "",
            });
          }
          if (midPl) {
            midPl.applyOptions({
              price: sInfo.mid,
              color: "#fb923c",
              axisLabelVisible: true,
              title: "",
            });
          }
          if (longPl) {
            longPl.applyOptions({
              price: sInfo.long,
              color: "#f43f5e",
              axisLabelVisible: true,
              title: "",
            });
          }
        } else {
          if (shortPl) shortPl.applyOptions({ axisLabelVisible: false });
          if (midPl) midPl.applyOptions({ axisLabelVisible: false });
          if (longPl) longPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // 7. ATR% Multiple from 50MA Panel (ATR_M)
      if (showAtrM) {
        const timeStr = toChartTime(pt.date);
        const aInfo = timeStr ? atrMMap.get(timeStr) : undefined;
        const atrMPl = plMap.get("atr_m_hover");

        if (aInfo) {
          if (atrMPl) {
            atrMPl.applyOptions({
              price: aInfo.value,
              color: aInfo.color,
              axisLabelVisible: true,
              title: "",
            });
          }
        } else {
          if (atrMPl) atrMPl.applyOptions({ axisLabelVisible: false });
        }
      }

      // 8. ADX (14) & PDI / MDI Panel
      if (showAdx) {
        const timeStr = toChartTime(pt.date);
        const adxInfo = timeStr ? adxMap.get(timeStr) : undefined;
        const adxPl = plMap.get("adx_adx");
        const pdiPl = plMap.get("adx_pdi");
        const mdiPl = plMap.get("adx_mdi");

        if (adxInfo) {
          if (adxPl) {
            adxPl.applyOptions({
              price: adxInfo.adx,
              color: "#fbbf24",
              axisLabelVisible: true,
              title: "",
            });
          }
          if (pdiPl) {
            pdiPl.applyOptions({
              price: adxInfo.pdi,
              color: "#22c55e",
              axisLabelVisible: true,
              title: "",
            });
          }
          if (mdiPl) {
            mdiPl.applyOptions({
              price: adxInfo.mdi,
              color: "#ef4444",
              axisLabelVisible: true,
              title: "",
            });
          }
        } else {
          if (adxPl) adxPl.applyOptions({ axisLabelVisible: false });
          if (pdiPl) pdiPl.applyOptions({ axisLabelVisible: false });
          if (mdiPl) mdiPl.applyOptions({ axisLabelVisible: false });
        }
      }
    };

    try {
      const syncRightPriceScaleWidths = () => {
        let maxW = 95;
        chartsRef.current.forEach((c) => {
          try {
            const w = c.priceScale("right").width();
            if (w > maxW) maxW = w;
          } catch {}
        });
        chartsRef.current.forEach((c) => {
          try {
            c.priceScale("right").applyOptions({ minimumWidth: maxW });
          } catch {}
        });
      };

      // Zoom & Pan handler with wheel
      onCustomWheel = (e: WheelEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey) {
          e.preventDefault();
          const firstChart = chartsRef.current.values().next().value;
          if (!firstChart) return;
          const currentRange = firstChart.timeScale().getVisibleLogicalRange();
          if (!currentRange) return;

          const delta = e.deltaY;
          const zoomFactor = delta > 0 ? 1.15 : 0.85;
          const length = currentRange.to - currentRange.from;
          const newLength = Math.max(10, Math.min(10000, length * zoomFactor));
          const diff = newLength - length;

          const rect = scrollArea.getBoundingClientRect();
          const cursorRatio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const newFrom = currentRange.from - diff * cursorRatio;
          const newTo = currentRange.to + diff * (1 - cursorRatio);

          isSyncingRef.current = true;
          chartsRef.current.forEach((c) => {
            try {
              c.timeScale().setVisibleLogicalRange({ from: newFrom, to: newTo });
              c.priceScale("right").applyOptions({ autoScale: true });
            } catch {}
          });
          syncRightPriceScaleWidths();
          isSyncingRef.current = false;
        } else if (e.shiftKey) {
          e.preventDefault();
          const firstChart = chartsRef.current.values().next().value;
          if (!firstChart) return;
          const currentRange = firstChart.timeScale().getVisibleLogicalRange();
          if (!currentRange) return;

          const length = currentRange.to - currentRange.from;
          const shiftAmount = (e.deltaY || e.deltaX) * (length / 600);
          const newFrom = currentRange.from + shiftAmount;
          const newTo = currentRange.to + shiftAmount;

          isSyncingRef.current = true;
          chartsRef.current.forEach((c) => {
            try {
              c.timeScale().setVisibleLogicalRange({ from: newFrom, to: newTo });
              c.priceScale("right").applyOptions({ autoScale: true });
            } catch {}
          });
          syncRightPriceScaleWidths();
          isSyncingRef.current = false;
        }
      };

      scrollArea.addEventListener("wheel", onCustomWheel, { passive: false });

      const targetTitle = chartData.name || (chartData.symbol ? chartData.symbol : market.toUpperCase());
      const amountUnitLabel = chartData.amount_unit || "조원";

      const panels = [
        ...(showMdd ? [{ id: "mdd", name: "MDD (%)", height: 90 }] : []),
        ...(isAssetSymbol && showMansfield
          ? [{ id: "mansfield", name: `Mansfield RS (${effectiveBenchmarkLabel})`, height: 180 }]
          : []),
        { id: "main", name: `${targetTitle} 주가 & AVWAP`, height: isMobile ? 360 : 550 },
        ...(showHp ? [{ id: "hp_dev", name: "HP 이탈도 (%)", height: 90 }] : []),
        ...((showVolume || showVixFix)
          ? [{ id: "volume", name: showVolume && showVixFix ? "거래량 & VIX Fix" : showVolume ? "거래량" : "VIX Fix", height: 110 }]
          : []),
        ...(showAmount
          ? [{ id: "amount", name: `거래대금 (${amountUnitLabel}) & SMA50`, height: 180 }]
          : []),
        ...(showRsi
          ? [{ id: "rsi", name: `RSI (${rsiPeriod})`, height: 110 }]
          : []),
        ...(showMacd
          ? [{ id: "macd", name: "MACD (12, 26, 9)", height: 110 }]
          : []),
        ...(showStoc
          ? [{ id: "stoch", name: "Stochastic Slow (단기 5,3,3 / 중기 10,6,6 / 장기 20,12,12)", height: 110 }]
          : []),
        ...(showAtrM
          ? [{ id: "atr_m", name: "ATR% Multiple from 50MA (ATR_M)", height: 110 }]
          : []),
        ...(showAdx
          ? [{ id: "adx", name: "ADX & DMI (ADX / +DI / -DI)", height: 110 }]
          : []),
        ...(hasT2108 && showT2108
          ? [{ id: "t2108", name: "T2108 (% Above 40MA)", height: 110 }]
          : []),
        ...(showMacro
          ? [{ id: "macro", name: "Macro (macro.db)", height: 140 }]
          : []),
      ];

      panels.forEach((panel, index) => {
        const el = scrollArea.querySelector(`[data-chart-id="${panel.id}"]`) as HTMLElement;
        if (!el) return;
        el.style.height = `${panel.height}px`;

        const chart = createChart(el, {
          autoSize: true,
          height: panel.height,
          layout: {
            background: { type: ColorType.Solid, color: isLight ? "#ffffff" : "#090d16" },
            textColor: isLight ? "#475569" : "#94a3b8",
          },
          localization: {
            dateFormat: "yyyy-MM-dd",
          },
          grid: {
            vertLines: { visible: interval !== "1D", color: isLight ? "#f1f5f9" : "#1e293b" },
            horzLines: { color: isLight ? "#f1f5f9" : "#1e293b" },
          },
          timeScale: {
            visible: panel.id === "main" || index === panels.length - 1,
            borderColor: isLight ? "#cbd5e1" : "#334155",
            rightOffset: 30,
            minBarSpacing: 0.01,
            barSpacing: interval === "1D" ? 6 : interval === "1W" ? 10 : interval === "1M" ? 14 : interval === "1Q" ? 18 : 20,
          },
          rightPriceScale: {
            borderColor: isLight ? "#cbd5e1" : "#334155",
            scaleMargins: panel.id === "amount" 
              ? { top: 0.05, bottom: 0 } 
              : panel.id === "volume" 
                ? { top: 0.05, bottom: 0 } 
                : panel.id === "main"
                  ? { top: 0.02, bottom: 0.02 }
                  : panel.id === "hp_dev"
                    ? { top: 0.08, bottom: 0.08 }
                    : panel.id === "rsi"
                      ? { top: 0.08, bottom: 0.08 }
                      : panel.id === "macd"
                        ? { top: 0.1, bottom: 0.1 }
                      : panel.id === "stoch"
                        ? { top: 0.08, bottom: 0.08 }
                        : panel.id === "atr_m"
                          ? { top: 0.1, bottom: 0.1 }
                          : panel.id === "adx"
                            ? { top: 0.08, bottom: 0.08 }
                            : panel.id === "t2108"
                              ? { top: 0.08, bottom: 0.08 }
                              : { top: 0.05, bottom: 0.05 },
            autoScale: true,
            minimumWidth: isHorizontalSplit && isMobile ? 72 : 95,
            mode: panel.id === "main"
              ? (priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal)
              : PriceScaleMode.Normal,
          },
          leftPriceScale: {
            visible: false,
          },
          handleScroll: {
            mouseWheel: false,
            pressedMouseMove: true,
            horzTouchDrag: true,
            vertTouchDrag: false,
          },
          handleScale: {
            axisPressedMouseMove: true,
            mouseWheel: false,
            pinch: true,
          },
          crosshair: {
            vertLine: {
              visible: true,
              labelVisible: panel.id === "main" || index === panels.length - 1,
              color: "rgba(0, 0, 0, 0)",
              width: 1,
              labelBackgroundColor: isLight ? "#1e293b" : "#2563eb",
            },
            horzLine: {
              visible: true,
              labelVisible: true,
              style: LineStyle.Dotted,
              width: 1,
              color: isLight ? "rgba(100, 116, 139, 0.4)" : "rgba(148, 163, 184, 0.5)",
            },
          },
        });

        chartsRef.current.set(panel.id, chart);
        const activeSeries: ISeriesApi<any>[] = [];

        // 1. Panel: MDD (%)
        if (panel.id === "mdd") {
          const mddSeries = chart.addSeries(BaselineSeries, {
            baseValue: { type: "price", price: 0 },
            topLineColor: "#38bdf8",
            bottomLineColor: "#38bdf8",
            topFillColor1: "rgba(56, 189, 248, 0.0)",
            topFillColor2: "rgba(56, 189, 248, 0.0)",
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
            axisLabelVisible: true,
          });
          mddSeries.createPriceLine({
            price: -10,
            color: "rgba(234, 179, 8, 0.3)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
          });
          mddSeries.createPriceLine({
            price: -20,
            color: "rgba(249, 115, 22, 0.3)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
          });
          mddSeries.createPriceLine({
            price: -30,
            color: "rgba(239, 68, 68, 0.3)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
          });

          // Dynamic hover price line on MDD
          const mddHoverLine = mddSeries.createPriceLine({
            price: 0,
            color: "#38bdf8",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("mdd", mddHoverLine);

          activeSeries.push(mddSeries);
        }

        // 1.5 Panel: Mansfield RS vs Benchmark Index Close
        else if (panel.id === "mansfield") {
          const benchSeries = chart.addSeries(LineSeries, {
            priceScaleId: "benchmark_overlay",
            color: isLight ? "rgba(100, 116, 139, 0.55)" : "rgba(148, 163, 184, 0.55)",
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          try {
            chart.priceScale("benchmark_overlay").applyOptions({
              visible: false,
              scaleMargins: { top: 0.08, bottom: 0.08 },
            });
          } catch {}
          activeSeries.push(benchSeries);

          const rsFormat = {
            type: "custom" as const,
            formatter: (price: number) => price.toFixed(1),
            minMove: 0.1,
          };
          const rsSeries = chart.addSeries(LineSeries, {
            color: "#3b82f6",
            lineWidth: 2,
            priceFormat: rsFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          rsSeries.createPriceLine({
            price: 0,
            color: isLight ? "rgba(15, 23, 42, 0.45)" : "rgba(148, 163, 184, 0.45)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: false,
            title: "",
          });
          const mfHoverLine = rsSeries.createPriceLine({
            price: 0,
            color: "#3b82f6",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("mansfield_rs", mfHoverLine);
          activeSeries.push(rsSeries);
        }

        // 2. Panel: Main Price & AVWAP
        else if (panel.id === "main") {
          // Candlestick (Up: Red, Down: Blue) or HLC Bar (Up: Black, Down: Red, custom high-visibility primitive)
          const candleSeries = chartType === "candle"
            ? chart.addSeries(CandlestickSeries, {
                upColor: "#ef4444",
                downColor: "#3b82f6",
                borderUpColor: "#ef4444",
                borderDownColor: "#3b82f6",
                wickUpColor: "#ef4444",
                wickDownColor: "#3b82f6",
              })
            : chart.addSeries(BarSeries, {
                upColor: "transparent",
                downColor: "transparent",
                openVisible: false,
                thinBars: false,
                priceLineColor: "#000000",
              });
          activeSeries.push(candleSeries);

          const candleMarkers = createSeriesMarkers(candleSeries, []);
          candleMarkersRef.current = candleMarkers;

          // HLC Custom Bar Primitive (High visibility: thick vertical bar & extended left/right ticks)
          const hlcBar = new HlcBarPrimitive();
          candleSeries.attachPrimitive(hlcBar);
          hlcBarPrimitiveRef.current = hlcBar;

          mainCandleSeriesRef.current = candleSeries;
          const drawingPrim = new ChartDrawingPrimitive();
          candleSeries.attachPrimitive(drawingPrim);
          drawingPrimitiveRef.current = drawingPrim;
          sortedDatesRef.current = chartData.points.map((p) => p.date);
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
            if (isPickerModeRef.current || activeDrawingToolRef.current || drawingsRef.current.length === 0) {
              if (el.style.cursor === "grab" || el.style.cursor === "move") {
                el.style.cursor = "";
              }
              return;
            }
            const rect = el.getBoundingClientRect();
            const px = e.clientX - rect.left;
            const py = e.clientY - rect.top;
            const hit = hitTestDrawingDetail(
              px,
              py,
              drawingsRef.current,
              chart,
              candleSeries,
              sortedDatesRef.current,
              selectedDrawingIdRef.current
            );
            el.style.cursor = hit ? (hit.handleIndex !== null ? "grab" : "move") : "";
          };

          const handleDrawingMouseDown = (e: MouseEvent) => {
            if (e.button !== 0 || e.shiftKey || isPickerModeRef.current || activeDrawingToolRef.current) return;
            if (drawingsRef.current.length === 0) return;
            const rect = el.getBoundingClientRect();
            const px = e.clientX - rect.left;
            const py = e.clientY - rect.top;
            const paneWidth = typeof chart.timeScale().width === "function" ? chart.timeScale().width() : rect.width;
            if (px < 0 || px > paneWidth) return;

            const hit = hitTestDrawingDetail(
              px,
              py,
              drawingsRef.current,
              chart,
              candleSeries,
              sortedDatesRef.current,
              selectedDrawingIdRef.current
            );
            if (!hit) return;

            const targetDrawing = drawingsRef.current.find((d) => d.id === hit.drawingId);
            if (!targetDrawing) return;
            if (
              typeof chart.timeScale().coordinateToLogical !== "function" ||
              typeof (candleSeries as any).coordinateToPrice !== "function"
            ) {
              return;
            }
            const startLogical = chart.timeScale().coordinateToLogical(px);
            if (startLogical === null || !Number.isFinite(startLogical)) return;

            const dates = sortedDatesRef.current;
            const origPoints: DragPointSnapshot[] = [];
            for (const pt of targetDrawing.points) {
              const logicalIndex = resolveLogicalIndex(pt.time, dates);
              const y = candleSeries.priceToCoordinate(pt.price);
              if (logicalIndex < 0 || y === null || !Number.isFinite(y)) return;
              origPoints.push({ time: pt.time, price: pt.price, logicalIndex, y });
            }

            e.stopPropagation();
            e.preventDefault();

            setSelectedDrawingId(targetDrawing.id);
            drawingPrim.setState(drawingsRef.current, null, targetDrawing.id, dates);

            isDraggingDrawing = true;
            el.style.cursor = "grabbing";

            const startClientX = e.clientX;
            const startClientY = e.clientY;
            const startY = py;
            let hasMoved = false;
            let latestPoints: ChartDrawingPoint[] | null = null;

            const onWindowMouseMove = (ev: MouseEvent) => {
              if (!hasMoved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < 3) {
                return;
              }
              const curRect = el.getBoundingClientRect();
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
                (y) => (candleSeries as any).coordinateToPrice(y)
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
              el.style.cursor = "";

              if (commit && hasMoved && latestPoints) {
                const committedPoints = latestPoints;
                const updatedList = drawingsRef.current.map((d) =>
                  d.id === targetDrawing.id ? { ...d, points: committedPoints } : d
                );
                drawingsRef.current = updatedList;
                drawingPrim.setState(updatedList, null, targetDrawing.id, sortedDatesRef.current);
                const targetKey = currentTargetRef.current;
                queryClient.setQueryData<ChartDrawingResponse[]>(["avwapDrawings", targetKey], updatedList);
                api
                  .updateAvwapDrawing(targetDrawing.id, { points: committedPoints })
                  .then(() => queryClient.invalidateQueries({ queryKey: ["avwapDrawings", targetKey] }))
                  .catch((err) => {
                    console.error("Failed to update drawing:", err);
                    queryClient.invalidateQueries({ queryKey: ["avwapDrawings", targetKey] });
                  });
              } else if (!commit) {
                drawingPrim.setState(drawingsRef.current, null, selectedDrawingIdRef.current, sortedDatesRef.current);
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

          el.addEventListener("mousedown", handleDrawingMouseDown, true);
          el.addEventListener("mousemove", handleDrawingHoverMove);
          cleanupDrawingDrag = () => {
            cancelActiveDrag?.();
            el.removeEventListener("mousedown", handleDrawingMouseDown, true);
            el.removeEventListener("mousemove", handleDrawingHoverMove);
            el.style.cursor = "";
          };
          if (typeof chart.timeScale().subscribeVisibleTimeRangeChange === "function") {
            chart.timeScale().subscribeVisibleTimeRangeChange(() => {
              syncNotePositions();
            });
          }

          // Supertrend Band Highlighting (Background Shading Primitive)
          const stBand = new SupertrendBandPrimitive();
          candleSeries.attachPrimitive(stBand);
          supertrendBandPrimitiveRef.current = stBand;

          // Ichimoku Cloud Primitive (Red/Blue Shading)
          const ichiPrim = new IchimokuCloudPrimitive();
          candleSeries.attachPrimitive(ichiPrim);
          ichimokuPrimitiveRef.current = ichiPrim;

          // Tom Williams VSA Confirmation / Stop Segment Primitive (Candle & HLC)
          const vsaPrim = new VsaPrimitive();
          candleSeries.attachPrimitive(vsaPrim);
          vsaPrimitiveRef.current = vsaPrim;

          const closeHoverLine = candleSeries.createPriceLine({
            price: 0,
            color: isLight ? "#000000" : "#ef4444",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("close", closeHoverLine);

          mainLinesMapRef.current.clear();

          // Moving Averages
          const samplePt = chartData.points[chartData.points.length - 1];
          if (samplePt?.ma) {
            Object.keys(samplePt.ma).forEach((maName) => {
              const color = MA_COLORS[maName] || "#94a3b8";
              const width =
                maName === "EMA_5" ||
                maName === "SMA_5" ||
                maName === "EMA_10" ||
                maName === "SMA_10" ||
                maName === "SMA_3"
                  ? 2
                  : 1;
              const lineStyle = maName === "EMA_5" || maName === "SMA_5" ? LineStyle.Dashed : LineStyle.Solid;
              const s = chart.addSeries(LineSeries, {
                color,
                lineWidth: width,
                lineStyle,
                priceLineVisible: false,
                lastValueVisible: false,
              });
              activeSeries.push(s);
              mainLinesMapRef.current.set(maName, {
                id: maName,
                name: maName,
                series: s,
                color,
                defaultWidth: width,
                defaultLineStyle: lineStyle,
              });

              const maHoverLine = s.createPriceLine({
                price: 0,
                color,
                lineWidth: 1,
                lineStyle: LineStyle.Dotted,
                lineVisible: false,
                axisLabelVisible: false,
                title: "",
              });
              crosshairPriceLinesRef.current.set(`ma_${maName}`, maHoverLine);
            });
          }

          // BB Upper line
          const bbSeries = chart.addSeries(LineSeries, {
            color: "#06b6d4",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(bbSeries);
          mainLinesMapRef.current.set("bb", {
            id: "bb",
            name: "BB상단",
            series: bbSeries,
            color: "#06b6d4",
            defaultWidth: 1,
            defaultLineStyle: LineStyle.Dotted,
          });
          const bbHoverLine = bbSeries.createPriceLine({
            price: 0,
            color: "#06b6d4",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("bb", bbHoverLine);

          // Base VWAP, HVWAP, LVWAP
          const vwapColor = isLight ? "#4f46e5" : "#ffffff";
          const vwapSeries = chart.addSeries(LineSeries, {
            color: vwapColor,
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(vwapSeries);
          mainLinesMapRef.current.set("vwap", {
            id: "vwap",
            name: "VWAP",
            series: vwapSeries,
            color: vwapColor,
            defaultWidth: 2,
          });
          const vwapHoverLine = vwapSeries.createPriceLine({
            price: 0,
            color: vwapColor,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
            axisLabelTextColor: isLight ? "#ffffff" : "#000000",
          });
          crosshairPriceLinesRef.current.set("vwap", vwapHoverLine);

          const hvwapSeries = chart.addSeries(LineSeries, {
            color: "#f43f5e",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(hvwapSeries);
          mainLinesMapRef.current.set("hvwap", {
            id: "hvwap",
            name: "HVWAP(최고)",
            series: hvwapSeries,
            color: "#f43f5e",
            defaultWidth: 2,
          });
          const hvwapHoverLine = hvwapSeries.createPriceLine({
            price: 0,
            color: "#f43f5e",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("hvwap", hvwapHoverLine);

          const lvwapColor = isLight ? "#d97706" : "#eab308";
          const lvwapSeries = chart.addSeries(LineSeries, {
            color: lvwapColor,
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(lvwapSeries);
          mainLinesMapRef.current.set("lvwap", {
            id: "lvwap",
            name: "LVWAP(최저)",
            series: lvwapSeries,
            color: lvwapColor,
            defaultWidth: 2,
          });
          const lvwapHoverLine = lvwapSeries.createPriceLine({
            price: 0,
            color: lvwapColor,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
            axisLabelTextColor: "#000000",
          });
          crosshairPriceLinesRef.current.set("lvwap", lvwapHoverLine);

          // HP Long-term Trend (호드릭-프레스콧 장기추세 분홍 점선)
          const hpTrendSeries = chart.addSeries(LineSeries, {
            color: "#f472b6",
            lineWidth: 2,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(hpTrendSeries);
          mainLinesMapRef.current.set("hp_trend", {
            id: "hp_trend",
            name: "HP추세",
            series: hpTrendSeries,
            color: "#f472b6",
            defaultWidth: 2,
            defaultLineStyle: LineStyle.Dashed,
          });
          const hpTrendHoverLine = hpTrendSeries.createPriceLine({
            price: 0,
            color: "#f472b6",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("hp_trend", hpTrendHoverLine);

          // Supertrend Up (Green) & Down (Red)
          const stUpSeries = chart.addSeries(LineSeries, {
            color: "#10b981",
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(stUpSeries);
          mainLinesMapRef.current.set("supertrend_up", {
            id: "supertrend_up",
            name: "Supertrend(상승)",
            series: stUpSeries,
            color: "#10b981",
            defaultWidth: 1,
          });
          const stUpMarkers = createSeriesMarkers(stUpSeries, []);
          supertrendUpMarkersRef.current = stUpMarkers;

          const stDnSeries = chart.addSeries(LineSeries, {
            color: "#ef4444",
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(stDnSeries);
          mainLinesMapRef.current.set("supertrend_dn", {
            id: "supertrend_dn",
            name: "Supertrend(하락)",
            series: stDnSeries,
            color: "#ef4444",
            defaultWidth: 1,
          });
          const stDnMarkers = createSeriesMarkers(stDnSeries, []);
          supertrendDnMarkersRef.current = stDnMarkers;

          const stHoverLine = candleSeries.createPriceLine({
            price: 0,
            color: "#10b981",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("supertrend", stHoverLine);

          // 강환국선 (KOSPI 2025-04-07 기점 분기 20% 복리 성장 추세선)
          const khkSeries = chart.addSeries(LineSeries, {
            color: "#2563eb",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(khkSeries);
          mainLinesMapRef.current.set("khk_line", {
            id: "khk_line",
            name: "강환국선",
            series: khkSeries,
            color: "#2563eb",
            defaultWidth: 2,
          });
          const khkHoverLine = khkSeries.createPriceLine({
            price: 0,
            color: "#2563eb",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("khk_line", khkHoverLine);

          // Preset / Dynamic AVWAP Anchors
          if (chartData.anchors) {
            chartData.anchors.forEach((anc) => {
              const aSeries = chart.addSeries(LineSeries, {
                color: anc.color,
                lineWidth: 2,
                lineStyle: LineStyle.Solid,
                priceLineVisible: false,
                lastValueVisible: false,
              });
              anchorSeriesMapRef.current.set(anc.id, aSeries);
              mainLinesMapRef.current.set(anc.id, {
                id: anc.id,
                name: anc.name || `AVWAP (${anc.anchor_date})`,
                series: aSeries,
                color: anc.color,
                defaultWidth: 2,
              });

              const ancHoverLine = aSeries.createPriceLine({
                price: 0,
                color: anc.color,
                lineWidth: 1,
                lineStyle: LineStyle.Dotted,
                lineVisible: false,
                axisLabelVisible: false,
                title: "",
              });
              crosshairPriceLinesRef.current.set(`anc_${anc.id}`, ancHoverLine);
            });
          }

          // Click-to-Anchor & Line Selection subscription on main price chart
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

            const isShift = Boolean((param.sourceEvent as any)?.shiftKey);
            if (clickedDate && (isPickerModeRef.current || isShift)) {
              setPickerDate(clickedDate);
              setShowQuickAnchorPopover(true);
              setIsPickerMode(false);
              isPickerModeRef.current = false;
              return;
            }

            // Drawing Tool Placement
            if (tool && clickedDate && param.point && typeof (candleSeries as any).coordinateToPrice === "function") {
              const price = (candleSeries as any).coordinateToPrice(param.point.y);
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
                  setDraftDrawingPoints(nextPts);
                } else {
                  draftDrawingPointsRef.current = [];
                  setDraftDrawingPoints([]);
                  setActiveDrawingTool(null);
                  drawingPrimitiveRef.current?.setState(
                    drawingsRef.current,
                    null,
                    selectedDrawingIdRef.current,
                    sortedDatesRef.current
                  );
                  const targetKey = currentTargetRef.current;
                  const color = drawingColorRef.current;
                  api
                    .addAvwapDrawing({
                      market_or_symbol: targetKey,
                      drawing_type: tool,
                      points: nextPts,
                      text: tool === "note" ? "" : undefined,
                      collapsed: false,
                      color,
                      line_width: 2,
                      extend_right: false,
                      interval_mask: "ALL",
                    })
                    .then(async (created) => {
                      await queryClient.invalidateQueries({ queryKey: ["avwapDrawings", targetKey] });
                      if (tool === "note") {
                        setEditingNoteId(created.id);
                      } else {
                        setSelectedDrawingId(created.id);
                      }
                    })
                    .catch((err) => console.error("Failed to save drawing:", err));
                }
              }
              return;
            }

            // Hit-test existing drawings before indicator lines
            if (param.point) {
              const hitId = hitTestDrawing(
                param.point.x,
                param.point.y,
                drawingsRef.current,
                chart,
                candleSeries,
                sortedDatesRef.current
              );
              if (hitId) {
                setSelectedDrawingId((prev) => (prev === hitId ? null : hitId));
                return;
              }
              if (selectedDrawingIdRef.current) {
                setSelectedDrawingId(null);
              }
            }

            // Line Click Selection: Find closest line near clicked Y coordinate
            if (param.point && candleSeries && typeof (candleSeries as any).priceToCoordinate === "function") {
              const pt = chartData.points.find((p) => p.date === clickedDate);
              if (pt) {
                let closestLineId: string | null = null;
                let minDistance = 16; // 16px tolerance

                const candidates: { id: string; val: number | null | undefined }[] = [];
                if (showLinesRef.current.vwap) candidates.push({ id: "vwap", val: pt.vwap });
                if (showLinesRef.current.hvwap) candidates.push({ id: "hvwap", val: pt.hvwap });
                if (showLinesRef.current.lvwap) candidates.push({ id: "lvwap", val: pt.lvwap });
                if (showLinesRef.current.bb) candidates.push({ id: "bb", val: pt.bb_upper });
                if (showLinesRef.current.hp) {
                  const hpVal = hpMap.get(toChartTime(pt.date) || pt.date)?.trend;
                  if (hpVal != null) candidates.push({ id: "hp_trend", val: hpVal });
                }
                if (showLinesRef.current.supertrend && supertrendMap) {
                  const stInfo = supertrendMap.get(toChartTime(pt.date) || pt.date);
                  if (stInfo?.value != null) {
                    candidates.push({
                      id: stInfo.trend === 1 ? "supertrend_up" : "supertrend_dn",
                      val: stInfo.value,
                    });
                  }
                }

                if (pt.ma) {
                  Object.entries(pt.ma).forEach(([maName, val]) => {
                    if (!showLinesRef.current.hiddenMas.has(maName)) {
                      candidates.push({ id: maName, val });
                    }
                  });
                }

                chartData.anchors?.forEach((anc) => {
                  if (enabledAnchorsRef.current.has(anc.id)) {
                    const matchVal = anc.values.find((v) => v.date === clickedDate)?.value;
                    candidates.push({ id: anc.id, val: matchVal });
                  }
                });

                for (const c of candidates) {
                  if (c.val != null && Number.isFinite(c.val)) {
                    const yCoord = (candleSeries as any).priceToCoordinate(c.val);
                    if (yCoord != null) {
                      const dist = Math.abs(yCoord - param.point.y);
                      if (dist < minDistance) {
                        minDistance = dist;
                        closestLineId = c.id;
                      }
                    }
                  }
                }

                if (closestLineId) {
                  setSelectedLineId((prev) => (prev === closestLineId ? null : closestLineId));
                  return;
                }
              }
            }

            // Clicked outside any line -> clear highlight
            setSelectedLineId(null);
          });

        }

        // Panel: HP Deviation (HP 이탈도: (Close / HP추세) × 100)
        else if (panel.id === "hp_dev") {
          const hpDevSeries = chart.addSeries(BaselineSeries, {
            baseValue: { type: "price", price: 100 },
            topLineColor: "#f472b6",
            bottomLineColor: "#f472b6",
            topFillColor1: "rgba(244, 114, 182, 0.30)",
            topFillColor2: "rgba(244, 114, 182, 0.05)",
            bottomFillColor1: "rgba(59, 130, 246, 0.05)",
            bottomFillColor2: "rgba(59, 130, 246, 0.30)",
            lineWidth: 2,
            priceFormat: {
              type: "custom",
              formatter: (price: number) => `${price.toFixed(1)}`,
              minMove: 0.1,
            },
            priceLineVisible: false,
            lastValueVisible: true,
          });
          hpDevSeries.createPriceLine({
            price: 100,
            color: "rgba(148, 163, 184, 0.6)",
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            axisLabelVisible: true,
          });

          const hpDevHoverLine = hpDevSeries.createPriceLine({
            price: 100,
            color: "#f472b6",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("hp_dev", hpDevHoverLine);

          activeSeries.push(hpDevSeries);
        }

        // 3. Panel: Volume & VIX Fix
        else if (panel.id === "volume") {
          const volPriceFormat = volRatioMode
            ? {
                type: "custom" as const,
                formatter: (v: number) => `${Math.round(v)}`,
                minMove: 1,
              }
            : { type: "volume" as const };
          const volSeries = chart.addSeries(HistogramSeries, {
            priceFormat: volPriceFormat,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(volSeries);

          if (showVolume && volRatioMode) {
            volSeries.createPriceLine({
              price: 100,
              color: isLight ? "#2563eb" : "#60a5fa",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              lineVisible: true,
              axisLabelVisible: true,
              title: "",
            });
          }

          const volHoverLine = volSeries.createPriceLine({
            price: 0,
            color: isLight ? "#000000" : "rgba(239, 68, 68, 0.9)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("vol", volHoverLine);

          const volMaSeries = chart.addSeries(LineSeries, {
            color: isLight ? "#2563eb" : "#60a5fa",
            lineWidth: 1,
            priceFormat: volPriceFormat,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          activeSeries.push(volMaSeries);

          const volMaHoverLine = volMaSeries.createPriceLine({
            price: 0,
            color: isLight ? "#2563eb" : "#60a5fa",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("vol_ma", volMaHoverLine);

          const vixSeries = chart.addSeries(LineSeries, {
            color: "#10b981",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceScaleId: "overlay",
            priceLineVisible: false,
            lastValueVisible: false,
          });
          chart.priceScale("overlay").applyOptions({
            scaleMargins: { top: 0.1, bottom: 0.1 },
            autoScale: true,
          });
          activeSeries.push(vixSeries);
        }

        // 4. Panel: Trading Amount (거래대금) & Amount SMA50
        else if (panel.id === "amount") {
          const amtFormat = amtRatioMode
            ? {
                type: "custom" as const,
                formatter: (v: number) => `${Math.round(v)}`,
                minMove: 1,
              }
            : {
                type: "custom" as const,
                formatter: (price: number) => {
                  if (isEokUnit || chartData?.amount_unit === "억원") {
                    return price >= 10000 ? `${(price / 10000).toFixed(1)}조` : `${Math.round(price).toLocaleString()}억`;
                  }
                  if (chartData?.amount_unit === "백만$") {
                    return price >= 1000 ? `${(price / 1000).toFixed(1)}B$` : `${Math.round(price).toLocaleString()}M$`;
                  }
                  if (chartData?.amount_unit === "억$") {
                    return price >= 10000 ? `${(price / 10000).toFixed(1)}조$` : `${Math.round(price).toLocaleString()}억$`;
                  }
                  if (chartData?.amount_unit === "조$") {
                    return `${price.toFixed(1)}조$`;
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
          activeSeries.push(amtSeries);

          if (amtRatioMode) {
            amtSeries.createPriceLine({
              price: 100,
              color: isLight ? "#d97706" : "#f59e0b",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              lineVisible: true,
              axisLabelVisible: true,
              title: "",
            });
          }

          const amtHoverLine = amtSeries.createPriceLine({
            price: 0,
            color: isLight ? "#000000" : "#f59e0b",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("amt", amtHoverLine);

          const amtSmaSeries = chart.addSeries(LineSeries, {
            color: isLight ? "#d97706" : "#f59e0b",
            lineWidth: 2,
            priceFormat: amtFormat,
            priceLineVisible: false,
            lastValueVisible: !amtRatioMode,
          });
          activeSeries.push(amtSmaSeries);

          const amtSmaHoverLine = amtSmaSeries.createPriceLine({
            price: 0,
            color: isLight ? "#d97706" : "#f59e0b",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("amt_sma", amtSmaHoverLine);
        }

        // RSI Panel
        else if (panel.id === "rsi") {
          const rsiFormat = {
            type: "custom" as const,
            formatter: (price: number) => price.toFixed(1),
            minMove: 0.1,
          };

          const rsiSeries = chart.addSeries(LineSeries, {
            color: "#f59e0b",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: rsiFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(rsiSeries);

          // 70 Overbought level
          rsiSeries.createPriceLine({
            price: 70,
            color: "rgba(239, 68, 68, 0.5)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            lineVisible: true,
            axisLabelVisible: true,
            title: "",
          });

          // 30 Oversold level
          rsiSeries.createPriceLine({
            price: 30,
            color: "rgba(59, 130, 246, 0.5)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            lineVisible: true,
            axisLabelVisible: true,
            title: "",
          });

          // 50 Middle level
          rsiSeries.createPriceLine({
            price: 50,
            color: "rgba(100, 116, 139, 0.35)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          const rsiHoverLine = rsiSeries.createPriceLine({
            price: 0,
            color: "#f59e0b",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("rsi", rsiHoverLine);
        }

        // T2108 Panel (US indices, stockbee_mm_us.db)
        else if (panel.id === "t2108") {
          const t2108SeriesApi = chart.addSeries(BaselineSeries, {
            baseValue: { type: "price", price: 20 },
            topLineColor: "#22d3ee",
            topFillColor1: "rgba(34, 211, 238, 0)",
            topFillColor2: "rgba(34, 211, 238, 0)",
            bottomLineColor: "#ef4444",
            bottomFillColor1: "rgba(239, 68, 68, 0.08)",
            bottomFillColor2: "rgba(239, 68, 68, 0.45)",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: {
              type: "custom" as const,
              formatter: (price: number) => `${price.toFixed(1)}%`,
              minMove: 0.1,
            },
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(t2108SeriesApi);

          t2108SeriesApi.createPriceLine({
            price: 80,
            color: "rgba(239, 68, 68, 0.55)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            lineVisible: true,
            axisLabelVisible: true,
            title: "",
          });
          t2108SeriesApi.createPriceLine({
            price: 20,
            color: "rgba(239, 68, 68, 0.55)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            lineVisible: true,
            axisLabelVisible: true,
            title: "",
          });
          const t2108HoverLine = t2108SeriesApi.createPriceLine({
            price: 0,
            color: "#22d3ee",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("t2108", t2108HoverLine);
        }

        // 5. Panel: MACD (12, 26, 9)
        else if (panel.id === "macd") {
          const macdFormat = {
            type: "custom" as const,
            formatter: (price: number) => price.toFixed(2),
            minMove: 0.01,
          };

          // 1) Histogram
          const histSeries = chart.addSeries(HistogramSeries, {
            priceFormat: macdFormat,
            priceLineVisible: false,
            lastValueVisible: false,
            base: 0,
          });
          activeSeries.push(histSeries);

          // Zero baseline
          histSeries.createPriceLine({
            price: 0,
            color: "rgba(100, 116, 139, 0.4)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          const histHoverLine = histSeries.createPriceLine({
            price: 0,
            color: "#22c55e",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("macd_hist", histHoverLine);

          // 2) MACD Line (Solid, Blue #3b82f6)
          const macdLineSeries = chart.addSeries(LineSeries, {
            color: "#3b82f6",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: macdFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(macdLineSeries);

          const macdHoverLine = macdLineSeries.createPriceLine({
            price: 0,
            color: "#3b82f6",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("macd_line", macdHoverLine);

          // 3) Signal Line (Dashed 점선, Orange #f97316)
          const sigLineSeries = chart.addSeries(LineSeries, {
            color: "#f97316",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceFormat: macdFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(sigLineSeries);

          const sigHoverLine = sigLineSeries.createPriceLine({
            price: 0,
            color: "#f97316",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("macd_sig", sigHoverLine);
        }

        // 6. Panel: Stochastic Slow (단기 5,3,3 / 중기 10,6,6 / 장기 20,12,12)
        else if (panel.id === "stoch") {
          const stochFormat = {
            type: "custom" as const,
            formatter: (price: number) => price.toFixed(1),
            minMove: 0.1,
          };

          // 1) 단기 (5, 3, 3) - Skyblue Solid
          const shortSeries = chart.addSeries(LineSeries, {
            color: "#38bdf8",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: stochFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(shortSeries);

          // Overbought (80) & Oversold (20) guide lines
          shortSeries.createPriceLine({
            price: 80,
            color: "rgba(244, 63, 94, 0.4)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });
          shortSeries.createPriceLine({
            price: 20,
            color: "rgba(56, 189, 248, 0.4)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          const shortHoverLine = shortSeries.createPriceLine({
            price: 0,
            color: "#38bdf8",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("stoch_short", shortHoverLine);

          // 2) 중기 (10, 6, 6) - Orange Solid
          const midSeries = chart.addSeries(LineSeries, {
            color: "#fb923c",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: stochFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(midSeries);

          const midHoverLine = midSeries.createPriceLine({
            price: 0,
            color: "#fb923c",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("stoch_mid", midHoverLine);

          // 3) 장기 (20, 12, 12) - Rose Dashed (점선)
          const longSeries = chart.addSeries(LineSeries, {
            color: "#f43f5e",
            lineWidth: 2,
            lineStyle: LineStyle.Dashed,
            priceFormat: stochFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(longSeries);

          const longHoverLine = longSeries.createPriceLine({
            price: 0,
            color: "#f43f5e",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("stoch_long", longHoverLine);
        }

        // 7. Panel: ATR% Multiple from 50MA (ATR_M)
        else if (panel.id === "atr_m") {
          const atrMFormat = {
            type: "custom" as const,
            formatter: (price: number) => `${price.toFixed(2)}x`,
            minMove: 0.01,
          };

          const atrMSeries = chart.addSeries(LineSeries, {
            color: "#c084fc",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: atrMFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(atrMSeries);

          // Guide lines (title: "" to adhere to chart rules)
          // 10x: 극단 과열 (클라이맥스)
          atrMSeries.createPriceLine({
            price: 10,
            color: "rgba(239, 68, 68, 0.6)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          // 7x: 과열 (분할 익절)
          atrMSeries.createPriceLine({
            price: 7,
            color: "rgba(249, 115, 22, 0.6)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          // 2x: 추세 초입 확장
          atrMSeries.createPriceLine({
            price: 2,
            color: "rgba(34, 197, 94, 0.4)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          // 0: 50MA 기준선
          atrMSeries.createPriceLine({
            price: 0,
            color: "rgba(148, 163, 184, 0.4)",
            lineWidth: 1,
            lineStyle: LineStyle.Solid,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          const atrMHoverLine = atrMSeries.createPriceLine({
            price: 0,
            color: "#c084fc",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("atr_m_hover", atrMHoverLine);
        }

        // 8. Panel: ADX (14) & PDI / MDI
        else if (panel.id === "adx") {
          const adxFormat = {
            type: "custom" as const,
            formatter: (price: number) => price.toFixed(1),
            minMove: 0.1,
          };

          // 1) ADX: Amber / Yellow Solid (lineWidth: 2)
          const adxLineSeries = chart.addSeries(LineSeries, {
            color: "#fbbf24",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: adxFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(adxLineSeries);

          // 2) +DI (PDI): Green Solid (lineWidth: 2)
          const pdiLineSeries = chart.addSeries(LineSeries, {
            color: "#22c55e",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: adxFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(pdiLineSeries);

          // 3) -DI (MDI): Red Solid (lineWidth: 2)
          const mdiLineSeries = chart.addSeries(LineSeries, {
            color: "#ef4444",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            priceFormat: adxFormat,
            priceLineVisible: false,
            lastValueVisible: true,
          });
          activeSeries.push(mdiLineSeries);

          // Guide lines: 20 (추세 시작 기준선 Dotted), 25 (강한 추세 기준선 Dotted)
          adxLineSeries.createPriceLine({
            price: 25,
            color: "rgba(251, 191, 36, 0.4)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });
          adxLineSeries.createPriceLine({
            price: 20,
            color: "rgba(148, 163, 184, 0.3)",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: true,
            axisLabelVisible: false,
            title: "",
          });

          // Dynamic hover price lines on right price scale
          const adxHoverLine = adxLineSeries.createPriceLine({
            price: 0,
            color: "#fbbf24",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("adx_adx", adxHoverLine);

          const pdiHoverLine = pdiLineSeries.createPriceLine({
            price: 0,
            color: "#22c55e",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("adx_pdi", pdiHoverLine);

          const mdiHoverLine = mdiLineSeries.createPriceLine({
            price: 0,
            color: "#ef4444",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            lineVisible: false,
            axisLabelVisible: false,
            title: "",
          });
          crosshairPriceLinesRef.current.set("adx_mdi", mdiHoverLine);
        }

        // 9. Panel: Macro (macro.db C-only LineSeries)
        else if (panel.id === "macro") {
          const groupScaleMap = new Map<string, string>();
          selectedMacroDefs.forEach((ind, i) => {
            let scaleId = "right";
            if (ind.scaleGroup) {
              if (!groupScaleMap.has(ind.scaleGroup)) {
                groupScaleMap.set(ind.scaleGroup, i === 0 ? "right" : `macro_${ind.scaleGroup}`);
              }
              scaleId = groupScaleMap.get(ind.scaleGroup)!;
            } else {
              scaleId = i === 0 ? "right" : `macro_${ind.id}`;
            }

            const s = chart.addSeries(LineSeries, {
              color: ind.color,
              lineWidth: 2,
              priceScaleId: scaleId,
              priceFormat: {
                type: "custom",
                formatter: (v: number) => formatMacroAxisValue(ind, v),
              },
              priceLineVisible: false,
              lastValueVisible: true,
            });
            if (scaleId !== "right") {
              try {
                chart.priceScale(scaleId).applyOptions({
                  visible: false,
                  autoScale: true,
                  scaleMargins: { top: 0.1, bottom: 0.1 },
                });
              } catch {}
            }
            activeSeries.push(s);
          });
        }

        seriesRef.current.set(panel.id, activeSeries);

        // Monthly vertical separator lines on 1D chart
        if (interval === "1D" && activeSeries.length > 0) {
          const monthlyGrid = new MonthlyGridPrimitive();
          monthlyGrid.setLightTheme(isLight);
          monthlyGrid.setProminent(panel.id === "main");
          activeSeries[0].attachPrimitive(monthlyGrid);
          monthlyGridPrimitivesRef.current.push(monthlyGrid);
        }

        // TimeScale sync & dynamic vertical autoScale on scroll/pan
        chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
          if (!range) return;

          try {
            chart.priceScale("right").applyOptions({ autoScale: true });
          } catch {}

          if (isSyncingRef.current) return;
          isSyncingRef.current = true;
          chartsRef.current.forEach((otherChart, otherId) => {
            if (otherId !== panel.id) {
              try {
                otherChart.timeScale().setVisibleLogicalRange(range);
                otherChart.priceScale("right").applyOptions({ autoScale: true });
              } catch {}
            }
          });
          syncRightPriceScaleWidths();
          isSyncingRef.current = false;
        });

        // Crosshair move & Vertical sync line
        chart.subscribeCrosshairMove((param) => {
          if (isSyncingCrosshairRef.current) return;

          if (!param.point || !param.time || param.point.x < 0) {
            if (verticalGuideRef.current) {
              verticalGuideRef.current.style.display = "none";
            }
            if (panel.id !== "main") {
              const mainChart = chartsRef.current.get("main");
              if (mainChart && typeof mainChart.clearCrosshairPosition === "function") {
                isSyncingCrosshairRef.current = true;
                try {
                  mainChart.clearCrosshairPosition();
                } finally {
                  isSyncingCrosshairRef.current = false;
                }
              }
            }
            setHoveredData(null);
            clearCrosshairPriceLines();
            return;
          }

          if (verticalGuideRef.current) {
            const chartRect = el.getBoundingClientRect();
            const containerRect = scrollArea.getBoundingClientRect();
            const x = param.point.x + (chartRect.left - containerRect.left);
            verticalGuideRef.current.style.display = "block";
            verticalGuideRef.current.style.left = `${x}px`;
          }

          // Format hovered time
          const tStr = typeof param.time === "string" ? param.time : "";
          if (
            panel.id === "main" &&
            activeDrawingToolRef.current &&
            draftDrawingPointsRef.current.length > 0 &&
            tStr &&
            param.point &&
            mainCandleSeriesRef.current &&
            typeof mainCandleSeriesRef.current.coordinateToPrice === "function"
          ) {
            const hoverPrice = mainCandleSeriesRef.current.coordinateToPrice(param.point.y);
            if (hoverPrice !== null && Number.isFinite(hoverPrice)) {
              drawingPrimitiveRef.current?.setState(
                drawingsRef.current,
                {
                  id: "__preview__",
                  market_or_symbol: currentTargetRef.current,
                  drawing_type: activeDrawingToolRef.current,
                  points: [...draftDrawingPointsRef.current, { time: tStr, price: hoverPrice }],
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
          const ptIdx = chartData.points.findIndex((p) => p.date === tStr);
          const matchedPoint = ptIdx >= 0 ? chartData.points[ptIdx] : undefined;
          const prevPoint = ptIdx > 0 ? chartData.points[ptIdx - 1] : undefined;
          const hpInfo = matchedPoint ? hpMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) : null;
          const stInfo = matchedPoint ? supertrendMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) : null;
          const khkVal = matchedPoint ? khkMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) ?? null : null;
          const macdInfo = matchedPoint ? macdMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) : null;
          const stochInfo = matchedPoint ? stochMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) : null;
          const atrMInfo = matchedPoint ? atrMMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) : null;
          const adxInfo = matchedPoint ? adxMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) : null;
          const mfInfo = matchedPoint ? mansfieldMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) : null;
          if (matchedPoint) {
            if (panel.id !== "main") {
              const mainChart = chartsRef.current.get("main");
              const mainSeries = seriesRef.current.get("main")?.[0];
              if (mainChart && mainSeries && typeof mainChart.setCrosshairPosition === "function") {
                isSyncingCrosshairRef.current = true;
                try {
                  mainChart.setCrosshairPosition(matchedPoint.close, param.time, mainSeries);
                } finally {
                  isSyncingCrosshairRef.current = false;
                }
              }
            }
            updateCrosshairPriceLines(matchedPoint, prevPoint);
            setHoveredData({
              time: matchedPoint.date,
              ohlc: {
                open: matchedPoint.open,
                high: matchedPoint.high,
                low: matchedPoint.low,
                close: matchedPoint.close,
                volume: matchedPoint.volume,
                changePct: matchedPoint.change_pct,
              },
              rsi: rsiMap.get(toChartTime(matchedPoint.date) || matchedPoint.date) ?? matchedPoint.rsi,
              mdd: matchedPoint.mdd,
              mansfield: mfInfo || null,
              dd52w: matchedPoint.dd_52w ?? matchedPoint.h52_chg,
              dd3y: matchedPoint.dd_3y,
              h52Chg: matchedPoint.h52_chg,
              vixFix: matchedPoint.vix_fix,
              amount: matchedPoint.amount,
              amountSma50: matchedPoint.amount_sma50,
              vwap: matchedPoint.vwap,
              hvwap: matchedPoint.hvwap,
              lvwap: matchedPoint.lvwap,
              ma: matchedPoint.ma,
              hpTrend: hpInfo?.trend,
              hpDev: hpInfo?.deviation,
              supertrend: stInfo || null,
              khkLine: khkVal,
              macd: macdInfo || null,
              stoch: stochInfo || null,
              atrM: atrMInfo || null,
              adx: adxInfo || null,
              isDd: matchedPoint.is_dd,
              ddCount: matchedPoint.dd_count,
              ddLevel: matchedPoint.dd_level,
              isFtd: matchedPoint.is_ftd,
              ftdStatus: matchedPoint.ftd_status,
            });
          } else {
            setHoveredData(null);
            clearCrosshairPriceLines();
          }
        });
      });

      // Helper to generate clean, sorted { time, value } data for lightweight-charts
      const linePoints = (pick: (p: AvwapPoint) => unknown) => {
        const out: { time: string; value: number }[] = [];
        const seen = new Set<string>();
        for (const p of chartData.points) {
          const time = toChartTime(p.date);
          const value = toFiniteNumber(pick(p));
          if (!time || value == null || seen.has(time)) continue;
          seen.add(time);
          out.push({ time, value });
        }
        return out.sort((a, b) => (a.time < b.time ? -1 : 1));
      };

      // Populate data into series
      const pts = chartData.points;
      if (pts.length > 0) {
        if (interval === "1D" && monthlyGridPrimitivesRef.current.length > 0) {
          const monthItems: MonthlyGridItem[] = [];
          let prevMonth = "";
          for (const p of pts) {
            const t = toChartTime(p.date);
            if (!t) continue;
            const ym = t.slice(0, 7);
            if (prevMonth && ym !== prevMonth) {
              monthItems.push({ time: t, isYearStart: t.slice(5, 7) === "01" });
            }
            prevMonth = ym;
          }
          for (const mg of monthlyGridPrimitivesRef.current) {
            mg.setData(monthItems);
            mg.setVisible(true);
          }
        }
        // 1. MDD / Drawdown
        const mddSeriesList = seriesRef.current.get("mdd") || [];
        if (mddSeriesList[0]) {
          const getDrawdown = (p: AvwapPoint) => {
            if (ddPeriod === "52w") return p.dd_52w ?? p.h52_chg ?? p.mdd;
            if (ddPeriod === "3y") return p.dd_3y ?? p.mdd;
            return p.mdd;
          };
          mddSeriesList[0].setData(linePoints(getDrawdown));
        }

        // 1.5 Mansfield RS vs Benchmark Index
        if (isAssetSymbol && showMansfield && mansfieldResult) {
          const mfSeriesList = seriesRef.current.get("mansfield") || [];
          if (mfSeriesList.length >= 2) {
            mfSeriesList[0].setData(mansfieldResult.benchmarkSeries);
            mfSeriesList[1].setData(mansfieldResult.rsSeries);
          }
        }

        // 2. Main (Candlesticks, MAs, BB Upper, VWAPs, HP Trend, Anchors)
        const mainSeriesList = seriesRef.current.get("main") || [];
        if (mainSeriesList.length > 0) {
          // Candlestick / HLC Bar (William O'Neil / MarketSmith)
          const isHlc = chartType === "hlc";
          const hlcItems: HlcBarItem[] = [];

          const candleData = pts
            .map((p, idx) => {
              const time = toChartTime(p.date);
              if (!time) return null;
              const prev = idx > 0 ? pts[idx - 1] : null;
              // 윌리엄 오닐 차트: 전일 종가 대비 상승(검정)/하락(붉은색), C와 O 동일(open = close)
              const isUp = isHlc
                ? (p.change_pct != null ? p.change_pct >= 0 : (prev ? p.close >= prev.close : (p.open != null ? p.close >= p.open : true)))
                : (p.open != null ? p.close >= p.open : true);
              const color = isUp ? "#000000" : "#ef4444";
              if (isHlc) {
                hlcItems.push({
                  time: time as string,
                  high: p.high,
                  low: p.low,
                  close: p.close,
                  open: p.close,
                  color,
                });
              }
              return {
                time,
                open: isHlc ? p.close : p.open,
                high: p.high,
                low: p.low,
                close: p.close,
                ...(isHlc ? { color: "transparent" } : {}),
              };
            })
            .filter((v): v is NonNullable<typeof v> => v !== null);
          mainSeriesList[0].setData(candleData);
          if (hlcBarPrimitiveRef.current) {
            hlcBarPrimitiveRef.current.setData(hlcItems);
            hlcBarPrimitiveRef.current.setVisible(isHlc);
          }

          // MAs
          let seriesIdx = 1;
          const samplePt = pts[pts.length - 1];
          if (samplePt?.ma) {
            Object.keys(samplePt.ma).forEach((maName) => {
              if (mainSeriesList[seriesIdx]) {
                mainSeriesList[seriesIdx].setData(
                  hiddenMaKeys.has(maName) ? [] : linePoints((p) => p.ma[maName])
                );
                seriesIdx++;
              }
            });
          }

          // BB Upper
          if (mainSeriesList[seriesIdx]) {
            if (showBbUpper) {
              mainSeriesList[seriesIdx].setData(linePoints((p) => p.bb_upper));
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // Base VWAP
          if (mainSeriesList[seriesIdx]) {
            if (showVwap) {
              mainSeriesList[seriesIdx].setData(linePoints((p) => p.vwap));
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // HVWAP
          if (mainSeriesList[seriesIdx]) {
            if (showHvwap) {
              mainSeriesList[seriesIdx].setData(linePoints((p) => p.hvwap));
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // LVWAP
          if (mainSeriesList[seriesIdx]) {
            if (showLvwap) {
              mainSeriesList[seriesIdx].setData(linePoints((p) => p.lvwap));
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // HP Long-term Trend
          if (mainSeriesList[seriesIdx]) {
            if (showHp && hpResult?.trend) {
              mainSeriesList[seriesIdx].setData(hpResult.trend);
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // Supertrend Up Line
          if (mainSeriesList[seriesIdx]) {
            if (showSupertrend && supertrendSeries) {
              mainSeriesList[seriesIdx].setData(supertrendSeries.upLineData as any);
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // Supertrend Down Line
          if (mainSeriesList[seriesIdx]) {
            if (showSupertrend && supertrendSeries) {
              mainSeriesList[seriesIdx].setData(supertrendSeries.dnLineData as any);
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // 강환국선
          if (mainSeriesList[seriesIdx]) {
            if (isKospi && showKhkLine && khkLineData.length > 0) {
              mainSeriesList[seriesIdx].setData(khkLineData);
            } else {
              mainSeriesList[seriesIdx].setData([]);
            }
            seriesIdx++;
          }

          // Supertrend Band Highlighting
          if (supertrendBandPrimitiveRef.current && supertrendSeries) {
            supertrendBandPrimitiveRef.current.setData(supertrendSeries.bandData);
            supertrendBandPrimitiveRef.current.setVisible(showSupertrend && supertrendConfig.highlighting);
          }
          // Supertrend Buy/Sell Signals outside upper/lower lines
          if (supertrendUpMarkersRef.current) {
            const markers = showSupertrend && supertrendConfig.showSignals ? supertrendSeries?.buyMarkers || [] : [];
            supertrendUpMarkersRef.current.setMarkers(markers);
          }
          if (supertrendDnMarkersRef.current) {
            const markers = showSupertrend && supertrendConfig.showSignals ? supertrendSeries?.sellMarkers || [] : [];
            supertrendDnMarkersRef.current.setMarkers(markers);
          }

          // DD/FTD & VSA Markers (1D, Candle & HLC)
          if (candleMarkersRef.current) {
            candleMarkersRef.current.setMarkers(buildCombinedCandleMarkers());
          }
          if (vsaPrimitiveRef.current) {
            vsaPrimitiveRef.current.setData(
              showVsa && interval === "1D" && vsaResult ? vsaResult.segments : [],
              showVsa && interval === "1D",
              isLight
            );
          }

          // Anchors
          chartData.anchors?.forEach((anc) => {
            const aS = anchorSeriesMapRef.current.get(anc.id);
            if (aS) {
              if (enabledAnchors.has(anc.id)) {
                const aData = anc.values
                  .map((v) => {
                    const time = toChartTime(v.date);
                    const value = toFiniteNumber(v.value);
                    if (!time || value == null) return null;
                    return { time, value };
                  })
                  .filter((v): v is NonNullable<typeof v> => v !== null);
                aS.setData(aData);
              } else {
                aS.setData([]);
              }
            }
          });

          // Apply active highlight (e.g. default SMA_10 highlight on 1W)
          const curSelected = selectedLineIdRef.current;
          if (curSelected) {
            mainLinesMapRef.current.forEach((info, id) => {
              try {
                if (id === curSelected) {
                  info.series.applyOptions({
                    lineWidth: 4,
                    color: info.color,
                    lineStyle: LineStyle.Solid,
                  });
                } else {
                  info.series.applyOptions({
                    lineWidth: 1,
                    color: toDimColor(info.color, 0.5),
                    lineStyle: info.defaultLineStyle ?? LineStyle.Solid,
                  });
                }
              } catch {}
            });
          }
        }

        // HP Deviation Panel (이탈도)
        if (showHp) {
          const hpDevSeriesList = seriesRef.current.get("hp_dev") || [];
          if (hpDevSeriesList[0] && hpResult?.deviation) {
            hpDevSeriesList[0].setData(hpResult.deviation);
          }
        }

        // 3. Volume & VIX Fix
        const volSeriesList = seriesRef.current.get("volume") || [];
        if (volSeriesList.length >= 3) {
          const volS = volSeriesList[0];
          const volMaS = volSeriesList[1];
          const vixS = volSeriesList[2];

          const volUpColor = isLight ? "rgba(0, 0, 0, 0.75)" : "rgba(239, 68, 68, 0.6)";
          const volDnColor = isLight ? "rgba(239, 68, 68, 0.75)" : "rgba(59, 130, 246, 0.6)";
          const volData = pts
            .map((p, idx) => {
              const time = toChartTime(p.date);
              if (!time) return null;
              const value = volRatioMode
                ? (p.volume != null && p.vol_ma != null && Number.isFinite(p.volume) && Number.isFinite(p.vol_ma) && p.vol_ma > 0
                    ? (p.volume / p.vol_ma) * 100
                    : null)
                : p.volume;
              if (value == null) return null;
              const prev = idx > 0 ? pts[idx - 1] : null;
              const isUp = isLight
                ? (p.change_pct != null ? p.change_pct >= 0 : (prev ? p.close >= prev.close : (p.open != null ? p.close >= p.open : true)))
                : (p.open != null ? p.close >= p.open : true);
              return {
                time,
                value,
                color: isUp ? volUpColor : volDnColor,
              };
            })
            .filter((v): v is NonNullable<typeof v> => v !== null);
          volS.setData(showVolume ? volData : []);

          volMaS.setData(showVolume && !volRatioMode ? linePoints((p) => p.vol_ma) : []);
          vixS.setData(showVixFix ? linePoints((p) => p.vix_fix) : []);
        }

        // 4. Amount (거래대금) & Amount SMA50
        const amtSeriesList = seriesRef.current.get("amount") || [];
        if (amtSeriesList.length >= 2) {
          const amtS = amtSeriesList[0];
          const amtSmaS = amtSeriesList[1];

          const amtUpColor = isLight ? "rgba(0, 0, 0, 0.75)" : "rgba(239, 68, 68, 0.6)";
          const amtDnColor = isLight ? "rgba(239, 68, 68, 0.75)" : "rgba(59, 130, 246, 0.6)";
          const amtData = pts
            .map((p, idx) => {
              const time = toChartTime(p.date);
              if (!time || p.amount == null) return null;
              const value = amtRatioMode
                ? (p.amount_sma50 != null && Number.isFinite(p.amount) && Number.isFinite(p.amount_sma50) && p.amount_sma50 > 0
                    ? (p.amount / p.amount_sma50) * 100
                    : null)
                : p.amount;
              if (value == null) return null;
              const prev = idx > 0 ? pts[idx - 1] : null;
              const isUp = isLight
                ? (p.change_pct != null ? p.change_pct >= 0 : (prev ? p.close >= prev.close : (p.open != null ? p.close >= p.open : true)))
                : (p.open != null ? p.close >= p.open : true);
              return {
                time,
                value,
                color: isUp ? amtUpColor : amtDnColor,
              };
            })
            .filter((v): v is NonNullable<typeof v> => v !== null);
          amtS.setData(amtData);

          amtSmaS.setData(!amtRatioMode ? linePoints((p) => p.amount_sma50) : []);
        }

        // RSI
        if (showRsi && rsiResult) {
          const rsiSeriesList = seriesRef.current.get("rsi") || [];
          if (rsiSeriesList.length >= 1) {
            rsiSeriesList[0].setData(rsiResult.series);
          }
        }

        // T2108 (US indices & KR indices)
        if (hasT2108 && showT2108) {
          const t2108List = seriesRef.current.get("t2108") || [];
          if (t2108List.length >= 1) {
            t2108List[0].setData(t2108Series as any);
          }
        }

        // 5. MACD (12, 26, 9)
        if (showMacd && macdResult) {
          const macdSeriesList = seriesRef.current.get("macd") || [];
          if (macdSeriesList.length >= 3) {
            macdSeriesList[0].setData(macdResult.histogramSeries);
            macdSeriesList[1].setData(macdResult.macdSeries);
            macdSeriesList[2].setData(macdResult.signalSeries);
          }
        }

        // 6. Stochastic Slow (단기 5,3,3 / 중기 10,6,6 / 장기 20,12,12)
        if (showStoc && stochResult) {
          const stochSeriesList = seriesRef.current.get("stoch") || [];
          if (stochSeriesList.length >= 3) {
            stochSeriesList[0].setData(stochResult.shortSeries);
            stochSeriesList[1].setData(stochResult.midSeries);
            stochSeriesList[2].setData(stochResult.longSeries);
          }
        }

        // 7. ATR% Multiple from 50MA (ATR_M)
        if (showAtrM && atrMResult) {
          const atrMSeriesList = seriesRef.current.get("atr_m") || [];
          if (atrMSeriesList.length >= 1) {
            atrMSeriesList[0].setData(atrMResult.series);
          }
        }

        // 8. ADX (14) & PDI / MDI
        if (showAdx && adxResult) {
          const adxSeriesList = seriesRef.current.get("adx") || [];
          if (adxSeriesList.length >= 3) {
            adxSeriesList[0].setData(adxResult.adxSeries);
            adxSeriesList[1].setData(adxResult.pdiSeries);
            adxSeriesList[2].setData(adxResult.mdiSeries);
          }
        }

        // 9. Macro (macro.db C-only LineSeries)
        if (showMacro) {
          const macroSeriesList = seriesRef.current.get("macro") || [];
          selectedMacroDefs.forEach((ind, i) => {
            const s = macroSeriesList[i];
            if (!s) return;
            s.setData(macroAlignedMap.get(ind.id) || []);
          });
        }

        // Initial visible range (respect custom chartStartDate if set; mobile shows fewer bars to preserve IBD-style bar spacing)
        let initRange: { from: number; to: number } | null = null;
        if (chartsRef.current.size > 0) {
          const totalBars = pts.length;
          const customStart = chartStartDateRef.current;
          const customEnd = chartEndDateRef.current;
          const displayCount =
            interval === "1D"
              ? (isMobile ? 110 : isHorizontalSplit ? 150 : 252)
              : interval === "1W"
              ? (isMobile ? 90 : isHorizontalSplit ? 110 : 150)
              : totalBars;
          let from: number;
          let to: number;
          if (customStart) {
            const foundIdx = pts.findIndex((p) => (toChartTime(p.date) || p.date) >= customStart);
            from = foundIdx >= 0 ? foundIdx : Math.max(0, totalBars - 10);
            if (customEnd) {
              const endIdx = pts.findIndex((p) => (toChartTime(p.date) || p.date) >= customEnd);
              to = endIdx >= 0 ? Math.min(totalBars + 5, endIdx + 5) : from + displayCount;
            } else {
              to = from + displayCount;
            }
          } else {
            from = Math.max(0, totalBars - displayCount);
            to = totalBars + 5;
            if (customEnd) {
              const endIdx = pts.findIndex((p) => (toChartTime(p.date) || p.date) >= customEnd);
              if (endIdx >= 0) {
                to = Math.min(totalBars + 5, endIdx + 5);
              }
            }
          }
          initRange = { from, to };
          isSyncingRef.current = true;
          chartsRef.current.forEach((c) => {
            try {
              c.timeScale().setVisibleLogicalRange(initRange!);
            } catch {}
          });
          isSyncingRef.current = false;
        }

        initRafId = requestAnimationFrame(() => {
          syncRightPriceScaleWidths();
          if (initRange && chartsRef.current.size > 0) {
            isSyncingRef.current = true;
            chartsRef.current.forEach((c) => {
              try {
                c.timeScale().setVisibleLogicalRange(initRange!);
              } catch {}
            });
            isSyncingRef.current = false;
          }
        });
      }
    } catch (err) {
      console.error("Error setting up AVWAP charts:", err);
    }

    return () => {
      if (initRafId !== null) cancelAnimationFrame(initRafId);
      cleanup();
    if (isKojiroMode) return;
    };
  }, [chartData, chartType, interval, market, symbol, isEokUnit, isMobile, isHorizontalSplit, showMdd, isAssetSymbol, hasT2108, showT2108, t2108Series, t2108Map, showMansfield, mansfieldResult, showVolume, showVixFix, volRatioMode, showAmount, amtRatioMode, showRsi, rsiResult, rsiPeriod, showMacd, macdResult, showStoc, stochResult, showAtrM, atrMResult, showAdx, adxResult, showMacro, selectedMacroDefs, macroAlignedMap, isKojiroMode]);

  // Update dynamic visibility of optional lines without rebuilding charts
  useEffect(() => {
    if (!chartData) return;
    const linePoints = (pick: (p: AvwapPoint) => unknown) => {
      const out: { time: string; value: number }[] = [];
      const seen = new Set<string>();
      for (const p of chartData.points) {
        const time = toChartTime(p.date);
        const value = toFiniteNumber(pick(p));
        if (!time || value == null || seen.has(time)) continue;
        seen.add(time);
        out.push({ time, value });
      }
      return out.sort((a, b) => (a.time < b.time ? -1 : 1));
    };

    const mainSeriesList = seriesRef.current.get("main") || [];
    if (mainSeriesList.length > 0) {
      const samplePt = chartData.points[chartData.points.length - 1];
      const maKeys = samplePt?.ma ? Object.keys(samplePt.ma) : [];
      const maCount = maKeys.length;

      // Update MAs (mainSeriesList indices 1 .. maCount)
      maKeys.forEach((maName, i) => {
        const maSeries = mainSeriesList[1 + i];
        if (maSeries) {
          maSeries.setData(hiddenMaKeys.has(maName) ? [] : linePoints((p) => p.ma[maName]));
        }
      });

      const bbIdx = 1 + maCount;
      const vwapIdx = bbIdx + 1;
      const hvwapIdx = bbIdx + 2;
      const lvwapIdx = bbIdx + 3;
      const hpIdx = bbIdx + 4;
      const supertrendUpIdx = bbIdx + 5;
      const supertrendDnIdx = bbIdx + 6;
      const khkIdx = bbIdx + 7;

      if (mainSeriesList[bbIdx]) {
        mainSeriesList[bbIdx].setData(showBbUpper ? linePoints((p) => p.bb_upper) : []);
      }
      if (mainSeriesList[vwapIdx]) {
        mainSeriesList[vwapIdx].setData(showVwap ? linePoints((p) => p.vwap) : []);
      }
      if (mainSeriesList[hvwapIdx]) {
        mainSeriesList[hvwapIdx].setData(showHvwap ? linePoints((p) => p.hvwap) : []);
      }
      if (mainSeriesList[lvwapIdx]) {
        mainSeriesList[lvwapIdx].setData(showLvwap ? linePoints((p) => p.lvwap) : []);
      }
      if (mainSeriesList[hpIdx]) {
        if (showHp && hpResult?.trend) {
          mainSeriesList[hpIdx].setData(hpResult.trend);
        } else {
          mainSeriesList[hpIdx].setData([]);
        }
      }
      if (mainSeriesList[supertrendUpIdx]) {
        if (showSupertrend && supertrendSeries) {
          mainSeriesList[supertrendUpIdx].setData(supertrendSeries.upLineData as any);
        } else {
          mainSeriesList[supertrendUpIdx].setData([]);
        }
      }
      if (mainSeriesList[supertrendDnIdx]) {
        if (showSupertrend && supertrendSeries) {
          mainSeriesList[supertrendDnIdx].setData(supertrendSeries.dnLineData as any);
        } else {
          mainSeriesList[supertrendDnIdx].setData([]);
        }
      }
      if (mainSeriesList[khkIdx]) {
        mainSeriesList[khkIdx].setData(isKospi && showKhkLine && khkLineData.length > 0 ? khkLineData : []);
      }

      // Supertrend Band Highlighting
      if (supertrendBandPrimitiveRef.current) {
        supertrendBandPrimitiveRef.current.setData(supertrendSeries?.bandData || []);
        supertrendBandPrimitiveRef.current.setVisible(showSupertrend && supertrendConfig.highlighting);
      }
      if (ichimokuPrimitiveRef.current) {
        ichimokuPrimitiveRef.current.setState(ichimokuResult, showIchimoku, ichimokuLines);
      }
      // Supertrend Buy/Sell Signals outside upper/lower lines
      if (supertrendUpMarkersRef.current) {
        const markers = showSupertrend && supertrendConfig.showSignals ? supertrendSeries?.buyMarkers || [] : [];
        supertrendUpMarkersRef.current.setMarkers(markers);
      }
      if (supertrendDnMarkersRef.current) {
        const markers = showSupertrend && supertrendConfig.showSignals ? supertrendSeries?.sellMarkers || [] : [];
        supertrendDnMarkersRef.current.setMarkers(markers);
      }

      // DD/FTD & VSA Markers + VSA Segments (1D, Candle & HLC)
      if (candleMarkersRef.current) {
        candleMarkersRef.current.setMarkers(buildCombinedCandleMarkers());
      }
      if (vsaPrimitiveRef.current) {
        vsaPrimitiveRef.current.setData(
          showVsa && interval === "1D" && vsaResult ? vsaResult.segments : [],
          showVsa && interval === "1D",
          isLight
        );
      }

      chartData.anchors?.forEach((anc) => {
        const aS = anchorSeriesMapRef.current.get(anc.id);
        if (aS) {
          if (enabledAnchors.has(anc.id)) {
            const aData = anc.values
              .map((v) => {
                const time = toChartTime(v.date);
                const value = toFiniteNumber(v.value);
                if (!time || value == null) return null;
                return { time, value };
              })
              .filter((v): v is NonNullable<typeof v> => v !== null);
            aS.setData(aData);
          } else {
            aS.setData([]);
          }
        }
      });
      // Volume Panel: Volume Bars, Vol MA, VIX Fix Line
      const volSeriesList = seriesRef.current.get("volume") || [];
      if (volSeriesList.length >= 3) {
        if (volSeriesList[0]) {
          const volUpColor = isLight ? "rgba(0, 0, 0, 0.75)" : "rgba(239, 68, 68, 0.6)";
          const volDnColor = isLight ? "rgba(239, 68, 68, 0.75)" : "rgba(59, 130, 246, 0.6)";
          const volData = chartData.points
            .map((p, idx) => {
              const time = toChartTime(p.date);
              if (!time) return null;
              const value = volRatioMode
                ? (p.volume != null && p.vol_ma != null && Number.isFinite(p.volume) && Number.isFinite(p.vol_ma) && p.vol_ma > 0
                    ? (p.volume / p.vol_ma) * 100
                    : null)
                : p.volume;
              if (value == null) return null;
              const prev = idx > 0 ? chartData.points[idx - 1] : null;
              const isUp = isLight
                ? (p.change_pct != null ? p.change_pct >= 0 : (prev ? p.close >= prev.close : (p.open != null ? p.close >= p.open : true)))
                : (p.open != null ? p.close >= p.open : true);
              return {
                time,
                value,
                color: isUp ? volUpColor : volDnColor,
              };
            })
            .filter((v): v is NonNullable<typeof v> => v !== null);
          volSeriesList[0].setData(showVolume ? volData : []);
        }
        if (volSeriesList[1]) {
          volSeriesList[1].setData(showVolume && !volRatioMode ? linePoints((p) => p.vol_ma) : []);
        }
        if (volSeriesList[2]) {
          volSeriesList[2].setData(showVixFix ? linePoints((p) => p.vix_fix) : []);
        }
      }
    }
  }, [showVwap, showHvwap, showLvwap, showBbUpper, showHp, showSupertrend, supertrendConfig, showIchimoku, ichimokuResult, ichimokuLines, showDdFtd, showVsa, vsaResult, buildCombinedCandleMarkers, showVolume, showVixFix, volRatioMode, chartType, interval, enabledAnchors, hiddenMaKeys, chartData, hpResult, supertrendSeries, isKospi, showKhkLine, khkLineData, isLight]);

  // Update Drawdown (MDD / 52W / 3Y) series dynamically when ddPeriod changes
  useEffect(() => {
    if (!chartData) return;
    const mddSeriesList = seriesRef.current.get("mdd") || [];
    if (!mddSeriesList[0]) return;

    const linePoints = (pick: (p: AvwapPoint) => unknown) => {
      const out: { time: string; value: number }[] = [];
      const seen = new Set<string>();
      for (const p of chartData.points) {
        const time = toChartTime(p.date);
        const value = toFiniteNumber(pick(p));
        if (!time || value == null || seen.has(time)) continue;
        seen.add(time);
        out.push({ time, value });
      }
      return out.sort((a, b) => (a.time < b.time ? -1 : 1));
    };

    const getDrawdown = (p: AvwapPoint) => {
      if (ddPeriod === "52w") return p.dd_52w ?? p.h52_chg ?? p.mdd;
      if (ddPeriod === "3y") return p.dd_3y ?? p.mdd;
      return p.mdd;
    };

    mddSeriesList[0].setData(linePoints(getDrawdown));
  }, [ddPeriod, chartData]);

  // Apply chart visible start date without rebuilding charts
  const applyChartStartDate = useCallback(
    (nextStartDate: string) => {
      setChartStartDate(nextStartDate);
      const pts = chartData?.points;
      const firstChart = chartsRef.current.values().next().value;
      if (!pts || pts.length === 0 || !firstChart) return;
      const totalBars = pts.length;
      const displayCount =
        interval === "1D"
          ? (isMobile ? 110 : isHorizontalSplit ? 150 : 252)
          : interval === "1W"
          ? (isMobile ? 90 : isHorizontalSplit ? 110 : 150)
          : totalBars;
      let from: number;
      let to: number;
      if (nextStartDate) {
        const foundIdx = pts.findIndex((p) => (toChartTime(p.date) || p.date) >= nextStartDate);
        from = foundIdx >= 0 ? foundIdx : Math.max(0, totalBars - 10);
        const curRange = firstChart.timeScale().getVisibleLogicalRange?.();
        const currentSpan =
          curRange && Number.isFinite(curRange.to - curRange.from) && curRange.to - curRange.from >= 10
            ? curRange.to - curRange.from
            : displayCount;
        to = from + currentSpan;
      } else {
        from = Math.max(0, totalBars - displayCount);
        to = totalBars + 5;
      }
      isSyncingRef.current = true;
      chartsRef.current.forEach((c) => {
        try {
          c.timeScale().setVisibleLogicalRange({ from, to });
          c.priceScale("right").applyOptions({ autoScale: true });
        } catch {}
      });
      isSyncingRef.current = false;
    },
    [chartData?.points, interval, isMobile, isHorizontalSplit]
  );

  // Secondary split pane (주봉) receives synchronized target/indicator state from primary pane
  const applyChartStartDateRef = useRef(applyChartStartDate);
  applyChartStartDateRef.current = applyChartStartDate;

  useEffect(() => {
    if (!secondarySync) return;
    setMarket(secondarySync.market);
    setSymbol(secondarySync.symbol);
    setSearchCountry(secondarySync.searchCountry);
    setSearchType(secondarySync.searchType);
    setPriceSource(secondarySync.priceSource);
    setPriceScaleMode(secondarySync.priceScaleMode);
    setChartType(secondarySync.chartType);
    setIsKojiroMode(secondarySync.isKojiroMode);
    setDdPeriod(secondarySync.ddPeriod);
    setKrBenchmarkChoice(secondarySync.krBenchmarkChoice);
    setChartEndDate(secondarySync.chartEndDate);
    if (secondarySync.chartStartDate !== chartStartDateRef.current) {
      applyChartStartDateRef.current(secondarySync.chartStartDate);
    }
    setShowMdd(secondarySync.showMdd);
    setShowMansfield(secondarySync.showMansfield);
    setShowVolume(secondarySync.showVolume);
    setVolRatioMode(secondarySync.volRatioMode);
    setAmtRatioMode(secondarySync.amtRatioMode);
    setShowVixFix(secondarySync.showVixFix);
    setShowAmount(secondarySync.showAmount);
    setShowRsi(secondarySync.showRsi);
    setRsiPeriod(secondarySync.rsiPeriod);
    setShowMacd(secondarySync.showMacd);
    setShowStoc(secondarySync.showStoc);
    setShowAtrM(secondarySync.showAtrM);
    setShowAdx(secondarySync.showAdx);
    setShowT2108(secondarySync.showT2108);
    setT2108RawByMarket(secondarySync.t2108RawByMarket);
    setSelectedMacroIds(secondarySync.selectedMacroIds);
    setShowVwap(secondarySync.showVwap);
    setShowHvwap(secondarySync.showHvwap);
    setShowLvwap(secondarySync.showLvwap);
    setShowBbUpper(secondarySync.showBbUpper);
    setShowHp(secondarySync.showHp);
    setShowKhkLine(secondarySync.showKhkLine);
    setShowIchimoku(secondarySync.showIchimoku);
    setIchimokuLines(secondarySync.ichimokuLines);
    setShowSupertrend(secondarySync.showSupertrend);
    setSupertrendConfig(secondarySync.supertrendConfig);
    setShowDdFtd(secondarySync.showDdFtd);
    setShowVsa(secondarySync.showVsa);
    setVsaConfig(secondarySync.vsaConfig);
    setEnabledAnchors(new Set(secondarySync.enabledAnchors));
    setActiveDrawingTool(secondarySync.activeDrawingTool);
    setDrawingColor(secondarySync.drawingColor);
    setIsPickerMode(secondarySync.isPickerMode);
  }, [secondarySync]);

  const secondarySyncForWeekly = useMemo<AvwapSplitSyncState | undefined>(() => {
    if (isSecondaryPane || splitLayout === "none") return undefined;
    return {
      market,
      interval: "1W",
      symbol,
      searchCountry,
      searchType,
      priceSource,
      priceScaleMode,
      chartType,
      isKojiroMode,
      ddPeriod,
      krBenchmarkChoice,
      chartStartDate,
      chartEndDate,
      showMdd,
      showMansfield,
      showVolume,
      volRatioMode,
      amtRatioMode,
      showVixFix,
      showAmount,
      showRsi,
      rsiPeriod,
      showMacd,
      showStoc,
      showAtrM,
      showAdx,
      showT2108,
      t2108RawByMarket,
      selectedMacroIds,
      showVwap,
      showHvwap,
      showLvwap,
      showBbUpper,
      showHp,
      showKhkLine,
      showIchimoku,
      ichimokuLines,
      showSupertrend,
      supertrendConfig,
      showDdFtd,
      showVsa,
      vsaConfig,
      enabledAnchors,
      activeDrawingTool,
      drawingColor,
      isPickerMode,
      splitLayout,
    };
  }, [
    isSecondaryPane,
    splitLayout,
    market,
    symbol,
    searchCountry,
    searchType,
    priceSource,
    priceScaleMode,
    chartType,
    isKojiroMode,
    ddPeriod,
    krBenchmarkChoice,
    chartStartDate,
    chartEndDate,
    showMdd,
    showMansfield,
    showVolume,
    volRatioMode,
    amtRatioMode,
    showVixFix,
    showAmount,
    showRsi,
    rsiPeriod,
    showMacd,
    showStoc,
    showAtrM,
    showAdx,
    showT2108,
    t2108RawByMarket,
    selectedMacroIds,
    showVwap,
    showHvwap,
    showLvwap,
    showBbUpper,
    showHp,
    showKhkLine,
    showIchimoku,
    ichimokuLines,
    showSupertrend,
    supertrendConfig,
    showDdFtd,
    showVsa,
    vsaConfig,
    enabledAnchors,
    activeDrawingTool,
    drawingColor,
    isPickerMode,
  ]);

  const handleCloseStartDatePopover = useCallback(() => {
    setShowStartDatePopover(false);
  }, []);

  const handleResetStartDate = useCallback(() => {
    applyChartStartDate("");
  }, [applyChartStartDate]);

  // Update Y-axis price scale mode (log vs linear) dynamically
  useEffect(() => {
    const mainChart = chartsRef.current.get("main");
    if (!mainChart) return;
    try {
      mainChart.priceScale("right").applyOptions({
        mode: priceScaleMode === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        autoScale: true,
      });
    } catch (e) {
      console.error("Error applying priceScale mode:", e);
    }
  }, [priceScaleMode]);

  // Last available point for summary header when not hovering
  const latestPoint = useMemo(() => {
    if (!chartData?.points || chartData.points.length === 0) return null;
    return chartData.points[chartData.points.length - 1];
  }, [chartData]);

  const latestHpInfo = latestPoint ? hpMap.get(toChartTime(latestPoint.date) || latestPoint.date) : null;

  const activeDisplay = hoveredData || (latestPoint ? {
    time: latestPoint.date,
    ohlc: {
      open: latestPoint.open,
      high: latestPoint.high,
      low: latestPoint.low,
      close: latestPoint.close,
      volume: latestPoint.volume,
      changePct: latestPoint.change_pct,
    },
    rsi: latestRsiInfo,
    mdd: latestPoint.mdd,
    mansfield: latestMansfieldInfo,
    dd52w: latestPoint.dd_52w ?? latestPoint.h52_chg,
    dd3y: latestPoint.dd_3y,
    h52Chg: latestPoint.h52_chg,
    vixFix: latestPoint.vix_fix,
    amount: latestPoint.amount,
    amountSma50: latestPoint.amount_sma50,
    vwap: latestPoint.vwap,
    hvwap: latestPoint.hvwap,
    lvwap: latestPoint.lvwap,
    ma: latestPoint.ma,
    hpTrend: latestHpInfo?.trend,
    hpDev: latestHpInfo?.deviation,
    supertrend: latestSupertrendInfo,
    khkLine: latestKhkInfo,
    macd: latestMacdInfo,
    stoch: latestStochInfo,
    atrM: latestAtrMInfo,
    adx: latestAdxInfo,
    isDd: latestPoint.is_dd,
    ddCount: latestPoint.dd_count,
    ddLevel: latestPoint.dd_level,
    isFtd: latestPoint.is_ftd,
    ftdStatus: latestPoint.ftd_status,
  } : null);

  // 1D 강세 조건 (호버 시 해당 봉, 미호버 시 최신 봉 기준)
  // 1) 21EMA 상승 (ema21[i] > ema21[i-1]), 2) 종가 > 21EMA, 3) 10SMA > 21EMA
  // (1D 백엔드 ma 에는 SMA_10 이 없으므로 최근 10개 종가 평균으로 직접 계산)
  const bullishAccelDates = useMemo(() => {
    const dates = new Set<string>();
    const pts = chartData?.points;
    if (interval !== "1D" || !pts || pts.length < 2) return dates;
    let sum10 = 0;
    for (let i = 0; i < pts.length; i++) {
      sum10 += pts[i].close;
      if (i >= 10) sum10 -= pts[i - 10].close;
      if (i < 1) continue;
      const ema0 = pts[i].ma?.EMA_21;
      const ema1 = pts[i - 1].ma?.EMA_21;
      const sma10 = i >= 9 ? sum10 / 10 : pts[i].ma?.SMA_10;
      const close = pts[i].close;
      if (
        typeof ema0 === "number" &&
        typeof ema1 === "number" &&
        typeof sma10 === "number" &&
        typeof close === "number" &&
        ema0 > ema1 &&
        close > ema0 &&
        sma10 > ema0
      ) {
        dates.add(pts[i].date);
      }
    }
    return dates;
  }, [chartData?.points, interval]);

  const formatAmountValue = (val: number | null | undefined) => {
    if (val === null || val === undefined) return "";
    const unit = chartData?.amount_unit || "조원";
    if (isEokUnit || unit === "억원") {
      return val >= 10000 ? `${(val / 10000).toFixed(1)}조` : `${Math.round(val).toLocaleString()}억`;
    }
    if (unit === "백만$") {
      return val >= 1000 ? `${(val / 1000).toFixed(1)}B$` : `${Math.round(val).toLocaleString()}M$`;
    }
    if (unit === "억$") {
      return val >= 10000 ? `${(val / 10000).toFixed(1)}조$` : `${Math.round(val).toLocaleString()}억$`;
    }
    if (unit === "조$") {
      return `${val.toFixed(1)}조$`;
    }
    return `${val.toFixed(1)}조`;
  };

  const panelBgClass = isLight ? "bg-white" : "bg-[#090d16]";
  const panelBorderClass = isLight ? "border-gray-200" : "border-gray-800";

  return (
    <div className={isSecondaryPane ? "flex flex-col flex-1 min-w-0 bg-gray-950 text-white select-none" : "flex flex-col h-full bg-gray-950 text-white select-none"}>
      {!isSecondaryPane && (
        <>
      {/* ── 1. Top Control Bar ── */}
      <div className="bg-gray-900/80 border-b border-gray-800 px-3 py-2 flex flex-col gap-2 backdrop-blur-md sticky top-0 z-20">
        {/* Always-visible row: Market + Search + Collapsible Group Toggle + PC Watchlist ☰ */}
        <div className="flex items-center justify-between gap-2 flex-wrap w-full">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
          {/* Market Toggle (Index mode) */}
          <div className="inline-flex flex-wrap max-w-full rounded-lg bg-gray-800/80 p-1 border border-gray-700">
            {MARKET_BUTTONS.map((m) => {
              const isSelected = !symbol && market === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => handleClearStock(m.id)}
                  onMouseEnter={() => prefetchSoon(m.id, null)}
                  onMouseLeave={cancelPrefetch}
                  className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                    isSelected
                      ? "bg-blue-600 text-white shadow-md"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* Stock / ETF & Country Toggle & Search Box */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Segment Toggle: KR / US */}
            <div className="inline-flex rounded-lg bg-gray-800/80 p-0.5 border border-gray-700">
              <button
                type="button"
                onClick={() => {
                  setSearchCountry("kr");
                  if (symbol && searchCountry === "us") {
                    handleClearStock();
                  }
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                  searchCountry === "kr"
                    ? "bg-blue-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                KR
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchCountry("us");
                  if (symbol && searchCountry === "kr") {
                    handleClearStock();
                  }
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                  searchCountry === "us"
                    ? "bg-indigo-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                US
              </button>
            </div>

            {/* Segment Toggle: 종목 / ETF */}
            <div className="inline-flex rounded-lg bg-gray-800/80 p-0.5 border border-gray-700">
              <button
                type="button"
                onClick={() => {
                  setSearchType("stock");
                  if (symbol && searchType === "etf") {
                    handleClearStock();
                  }
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                  searchType === "stock"
                    ? "bg-emerald-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                종목
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchType("etf");
                  if (symbol && searchType === "stock") {
                    handleClearStock();
                  }
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                  searchType === "etf"
                    ? "bg-purple-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                ETF
              </button>
            </div>

            {/* Search Box with Autocomplete */}
            <div className="relative">
              <div className={`flex items-center bg-gray-800/90 border rounded-lg px-2.5 py-1 text-xs transition-all ${
                symbol
                  ? searchType === "etf"
                    ? "border-purple-500/80 ring-1 ring-purple-500/50"
                    : "border-emerald-500/80 ring-1 ring-emerald-500/50"
                  : searchType === "etf"
                  ? "border-gray-700 focus-within:border-purple-500 focus-within:ring-1 focus-within:ring-purple-500"
                  : "border-gray-700 focus-within:border-blue-500 focus-within:ring-1 focus-within:ring-blue-500"
              }`}>
                <span className="text-gray-400 mr-1.5">🔍</span>
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder={
                    searchCountry === "kr"
                      ? searchType === "etf"
                        ? "국내 ETF명 또는 코드 (예: KODEX 200, 069500)"
                        : "종목명 또는 코드 (예: 삼성전자, 005930)"
                      : searchType === "etf"
                      ? "미국 ETF명 또는 티커 (예: QQQ, SPY, TQQQ)"
                      : "미국 종목명 또는 티커 (예: AAPL, 테슬라, NVDA)"
                  }
                  value={searchQuery}
                  onChange={(e) => {
                    if (isSelectingRef.current) return;
                    setSearchQuery(e.target.value);
                    setShowDropdown(true);
                    setSelectedIndex(-1);
                  }}
                  onFocus={(e) => {
                    setShowDropdown(true);
                    if (symbol && searchQuery) {
                      e.target.select();
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      if (!showDropdown) {
                        setShowDropdown(true);
                        return;
                      }
                      if (searchResults && searchResults.length > 0) {
                        setSelectedIndex((prev) => (prev < searchResults.length - 1 ? prev + 1 : 0));
                      }
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      if (searchResults && searchResults.length > 0) {
                        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : searchResults.length - 1));
                      }
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      if (searchResults && searchResults.length > 0) {
                        const targetStock =
                          selectedIndex >= 0 && selectedIndex < searchResults.length
                            ? searchResults[selectedIndex]
                            : searchResults[0];
                        handleSelectStock(targetStock);
                      } else if (searchQuery.trim()) {
                        isSelectingRef.current = true;
                        const raw = searchQuery.trim();
                        setSymbol(raw);
                        setShowDropdown(false);
                        setSelectedIndex(-1);
                        syncTrendStockUrl(router, searchParams, "avwap", {
                          code: raw,
                          name: raw,
                          type: searchType,
                          country: searchCountry,
                        });
                        searchInputRef.current?.blur();
                        setTimeout(() => {
                          isSelectingRef.current = false;
                        }, 150);
                      }
                    } else if (e.key === "Escape") {
                      setShowDropdown(false);
                      setSelectedIndex(-1);
                    }
                  }}
                  className="bg-transparent text-white placeholder-gray-500 focus:outline-none w-48 sm:w-56 text-xs"
                />
                {(searchQuery || symbol) && (
                  <button
                    onClick={() => handleClearStock()}
                    className="text-gray-400 hover:text-white ml-1 p-0.5"
                    title="지수 모드로 복귀"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* Autocomplete Dropdown */}
              {showDropdown && searchQuery.trim().length >= 1 && (
                <div
                  ref={dropdownRef}
                  className="absolute left-0 top-full mt-1 w-64 bg-gray-900 border border-gray-700 rounded-lg shadow-2xl z-50 max-h-60 overflow-y-auto custom-scrollbar"
                >
                  {isSearching ? (
                    <div className="p-3 text-xs text-gray-400 text-center">검색 중...</div>
                  ) : searchResults && searchResults.length > 0 ? (
                    searchResults.map((stk, idx) => (
                      <button
                        key={stk.code}
                        onClick={() => handleSelectStock(stk)}
                        onMouseEnter={() => {
                          setSelectedIndex(idx);
                          const targetM = stk.market?.toLowerCase().includes("us") ? "nasdaq100" : "kospi";
                          prefetchSoon(targetM, stk.code);
                        }}
                        onMouseLeave={cancelPrefetch}
                        className={`w-full text-left px-3 py-2 flex items-center justify-between border-b border-gray-800/50 last:border-0 transition-colors ${
                          selectedIndex === idx ? "bg-gray-800" : "hover:bg-gray-800/60"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{stk.name}</span>
                          <span className="text-[11px] text-gray-400 font-mono">{stk.code}</span>
                        </div>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                            stk.market === "ETF" || stk.market === "US_ETF"
                              ? "bg-purple-900/60 text-purple-300 border border-purple-700/50"
                              : stk.market === "KOSPI"
                              ? "bg-blue-900/60 text-blue-300"
                              : stk.market === "KOSDAQ"
                              ? "bg-emerald-900/60 text-emerald-300"
                              : stk.market === "NASDAQ"
                              ? "bg-sky-900/60 text-sky-300 border border-sky-700/50"
                              : stk.market === "NYSE"
                              ? "bg-amber-900/60 text-amber-300 border border-amber-700/50"
                              : stk.market === "AMEX"
                              ? "bg-rose-900/60 text-rose-300 border border-rose-700/50"
                              : "bg-cyan-900/60 text-cyan-300"
                          }`}
                        >
                          {stk.market}
                        </span>
                      </button>
                    ))
                  ) : (
                    <div className="p-3 text-xs text-gray-400 text-center">검색 결과가 없습니다</div>
                  )}
                </div>
              )}
            </div>

            {activeSymbolCode && (
              <button
                type="button"
                onClick={handleAddDailyFocus}
                disabled={isAddingDailyFocus}
                title={
                  dailyFocusStatus?.in_daily_focus
                    ? `${chartData?.name || activeSymbolCode}은 이미 Streamlit Daily Focus에 등록되어 있습니다`
                    : `${chartData?.name || activeSymbolCode} → Streamlit Watchlist "Daily Focus" 원클릭 등록`
                }
                className={`px-2.5 py-1 rounded-lg border text-xs font-bold flex items-center gap-1 transition-all whitespace-nowrap ${
                  dailyFocusStatus?.in_daily_focus
                    ? "bg-emerald-950/70 border-emerald-600/80 text-emerald-300 hover:bg-emerald-900/70"
                    : "bg-amber-950/60 border-amber-600/70 text-amber-200 hover:bg-amber-900/70 hover:text-white"
                } disabled:opacity-60`}
              >
                <span>🎯</span>
                <span>
                  {isAddingDailyFocus
                    ? "등록중..."
                    : dailyFocusFeedback
                    ? `Daily Focus ${dailyFocusFeedback}`
                    : dailyFocusStatus?.in_daily_focus
                    ? "Daily Focus ✓"
                    : "Daily Focus"}
                </span>
              </button>
            )}
          </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap ml-auto">
            {/* Interval Toggle (항상 표시 — 접기 버튼과 같은 행) */}
            <div className="inline-flex items-center rounded-lg bg-gray-800/80 p-0.5 border border-gray-700 shrink-0">
              {[
                { id: "1D", label: "D" },
                { id: "1W", label: "W" },
                { id: "1M", label: "M" },
                { id: "1Q", label: "Q" },
                { id: "1Y", label: "Y" },
              ].map((it) => (
                <button
                  key={it.id}
                  onClick={() => {
                    setSelectedInterval(it.id as any);
                    if (isSplitMode) {
                      setIsSplitMode(false);
                      try {
                        localStorage.setItem("mtt_avwap_split_wd", "false");
                      } catch {}
                    }
                  }}
                  className={`px-2 py-1 text-xs font-bold rounded-md transition-all ${
                    !isSplitActive && selectedInterval === it.id
                      ? "bg-emerald-600 text-white shadow-md"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  {it.label}
                </button>
              ))}
              <div className="w-px h-4 bg-gray-700 mx-0.5" />
              <button
                type="button"
                onClick={toggleSplitMode}
                disabled={availableSplitLayout === "none"}
                data-testid="avwap-split-toggle"
                title={
                  availableSplitLayout === "none"
                    ? "화면 너비 500px 이상(PC · 폴더블 펼침)에서 주봉·일봉 분할 지원"
                    : availableSplitLayout === "vertical"
                    ? "주봉(상) + 일봉(하) 2분할 보기 (가로 ≥800px에서 좌우 분할)"
                    : "주봉(좌) + 일봉(우) 가로 2분할 보기"
                }
                className={`px-2 py-1 text-xs font-bold rounded-md transition-all ${
                  availableSplitLayout === "none"
                    ? "text-gray-600 cursor-not-allowed"
                    : isSplitActive
                    ? "bg-cyan-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
              >
                W|D
              </button>
            </div>
            <button
              type="button"
              data-testid="avwap-toolbar-toggle"
              aria-expanded={isToolbarExpanded}
              onClick={toggleToolbarExpanded}
              title={isToolbarExpanded ? "차트 설정·지표 그룹 접기" : "차트 설정·지표 그룹 펼치기"}
              className={`px-2 py-1 rounded-md border text-[11px] font-bold flex items-center gap-1 transition-all whitespace-nowrap shrink-0 ${
                isToolbarExpanded
                  ? "bg-gray-700/80 text-white border-gray-500"
                  : "bg-gray-800 text-gray-300 border-gray-700 hover:text-white hover:bg-gray-700"
              }`}
            >
              <span>차트·지표</span>
              <span className="text-[9px]">{isToolbarExpanded ? "▲" : "▼"}</span>
            </button>
            {watchGroups && watchGroups.length > 0 && (
              <button
                type="button"
                data-testid="avwap-watchlist-toggle"
                aria-label={isWatchlistOpen ? "관심종목 패널 접기" : "관심종목 패널 펼치기"}
                aria-expanded={isWatchlistOpen}
                onClick={toggleWatchlistOpen}
                title={isWatchlistOpen ? "관심종목 패널 접기" : "관심종목 패널 펼치기"}
                className={`hidden md:inline-flex p-1.5 rounded-md border transition-all shrink-0 ${
                  isWatchlistOpen
                    ? "bg-cyan-600/90 text-white border-cyan-400 shadow-sm"
                    : "bg-gray-800 text-gray-300 border-gray-700 hover:text-white hover:bg-gray-700"
                }`}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <line x1="3" y1="12" x2="21" y2="12" />
                  <line x1="3" y1="18" x2="21" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Collapsible group: Mode + Indicators */}
        {isToolbarExpanded && (
          <div
            data-testid="avwap-toolbar-collapsible"
            className="w-full flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-gray-800/70"
          >
            <div className="flex items-center gap-2.5 flex-wrap">

          {/* KR Stock Price DB Toggle (stock_price 우선, 없으면 백엔드 fallback) */}
          {isKrStockSymbol && (
            <div className="inline-flex rounded-lg bg-gray-800/80 p-1 border border-gray-700" title="국내 개별주 가격 DB">
              {([
                { id: "stock_price", label: "SP" },
                { id: "marcap", label: "MC" },
              ] as const).map((it) => (
                <button
                  key={it.id}
                  onClick={() => changePriceSource(it.id)}
                  title={
                    chartData?.source && chartData.source !== priceSource && priceSource === it.id
                      ? `${it.id}.duckdb 데이터 없음 → ${chartData.source} 사용 중`
                      : `${it.id}.duckdb`
                  }
                  className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                    priceSource === it.id
                      ? chartData?.source && chartData.source !== it.id
                        ? "bg-amber-600 text-white shadow-md"
                        : "bg-sky-600 text-white shadow-md"
                      : "text-gray-400 hover:text-white"
                  }`}
                >
                  {it.label}
                </button>
              ))}
            </div>
          )}

          {/* Price Scale Mode Toggle (Log / Linear) */}
          <div className="inline-flex rounded-lg bg-gray-800/80 p-1 border border-gray-700">
            {(["log", "linear"] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setPriceScaleMode(mode)}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                  priceScaleMode === mode
                    ? "bg-purple-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
                title={mode === "log" ? "로그 스케일 (기본)" : "선형 스케일"}
              >
                {mode === "log" ? "로그(Log)" : "선형(Linear)"}
              </button>
            ))}
          </div>

          {/* Chart Type Toggle (Candle vs HLC Bar) */}
          <div className="inline-flex rounded-lg bg-gray-800/80 p-1 border border-gray-700">
            {(["candle", "hlc"] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => {
                  setChartType(type);
                  try {
                    localStorage.setItem("mtt_chart_type", type);
                  } catch {}
                }}
                className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all ${
                  chartType === type
                    ? "bg-blue-600 text-white shadow-md"
                    : "text-gray-400 hover:text-white"
                }`}
                title={type === "candle" ? "캔들스틱 (기본 다크)" : "윌리엄 오닐 HLC Bar (Light 테마)"}
              >
                {type === "candle" ? "캔들" : "HLC (오닐)"}
              </button>
            ))}
          </div>

          {/* Kojiro Mode Toggle */}
          <button
            type="button"
            onClick={() => {
              setIsKojiroMode((prev) => {
                const next = !prev;
                try {
                  localStorage.setItem("mtt_kojiro_mode", String(next));
                } catch {}
                return next;
              });
            }}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-all ${
              isKojiroMode
                ? "bg-pink-600 text-white border-pink-400 shadow-md"
                : "bg-gray-800/80 text-gray-300 border-gray-700 hover:text-white"
            }`}
            title="고지로 실전추세 매매법 차트 (MDD / OHLC+EMA5·20·40띠 / V / MACD0·1·2)"
          >
            고지로
          </button>
        </div>

        {/* Right: Quick Anchor & Indicator Toggles */}
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <button
            type="button"
            onClick={() => {
              setShowMdd((prev) => {
                const next = !prev;
                try {
                  localStorage.setItem("mtt_mdd_enabled", JSON.stringify(next));
                } catch {}
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              showMdd
                ? "bg-sky-500/20 text-sky-400 border-sky-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 낙폭(MDD) 패널 표시 ON/OFF"
          >
            MDD
          </button>
          {isAssetSymbol && (
            <button
              type="button"
              onClick={() => {
                setShowMansfield((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem("mtt_mansfield_enabled", JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }}
              className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
                showMansfield
                  ? "bg-blue-500/20 text-blue-400 border-blue-500/40 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title={`클릭하여 Mansfield RS(${effectiveBenchmarkLabel}) 패널 표시 ON/OFF`}
            >
              Mansfield RS
            </button>
          )}
          <button
            onClick={() => {
              setShowVwap((prev) => {
                if (prev && selectedLineId === "vwap") setSelectedLineId(null);
                return !prev;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              selectedLineId === "vwap"
                ? "ring-2 ring-white border-white bg-slate-100 text-gray-950 font-bold shadow-md"
                : showVwap
                ? "bg-slate-200 text-gray-900 border-white shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 VWAP 표시 ON/OFF"
          >
            VWAP
          </button>
          <button
            onClick={() => {
              setShowHvwap((prev) => {
                if (prev && selectedLineId === "hvwap") setSelectedLineId(null);
                return !prev;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              selectedLineId === "hvwap"
                ? "ring-2 ring-rose-400 border-rose-400 bg-rose-500/40 text-rose-200 font-bold shadow-md"
                : showHvwap
                ? "bg-rose-500/20 text-rose-400 border-rose-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 HVWAP 표시 ON/OFF"
          >
            HVWAP(최고)
          </button>
          <button
            onClick={() => {
              setShowLvwap((prev) => {
                if (prev && selectedLineId === "lvwap") setSelectedLineId(null);
                return !prev;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              selectedLineId === "lvwap"
                ? "ring-2 ring-yellow-400 border-yellow-400 bg-yellow-500/40 text-yellow-200 font-bold shadow-md"
                : showLvwap
                ? "bg-yellow-500/20 text-yellow-400 border-yellow-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 LVWAP 표시 ON/OFF"
          >
            LVWAP(최저)
          </button>
          <button
            onClick={() => {
              setShowBbUpper((prev) => {
                if (prev && selectedLineId === "bb") setSelectedLineId(null);
                return !prev;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              selectedLineId === "bb"
                ? "ring-2 ring-cyan-400 border-cyan-400 bg-cyan-500/40 text-cyan-200 font-bold shadow-md"
                : showBbUpper
                ? "bg-cyan-500/20 text-cyan-400 border-cyan-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 BB상단 표시 ON/OFF"
          >
            BB상단
          </button>
          <button
            onClick={() => {
              setShowHp((prev) => {
                if (prev && selectedLineId === "hp_trend") setSelectedLineId(null);
                return !prev;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              selectedLineId === "hp_trend"
                ? "ring-2 ring-pink-400 border-pink-400 bg-pink-500/40 text-pink-200 font-bold shadow-md"
                : showHp
                ? "bg-pink-500/20 text-pink-400 border-pink-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 HP(호드릭-프레스콧) 장기추세 및 이탈도 표시 ON/OFF"
          >
            HP필터
          </button>
          <button
            onClick={() => setShowAmount((prev) => !prev)}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              showAmount
                ? "bg-amber-500/20 text-amber-400 border-amber-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 거래대금 패널 표시 ON/OFF"
          >
            거래대금
          </button>
          {/* RSI Toggle & Settings */}
          <div className="relative inline-flex items-center">
            <button
              onClick={() => {
                setShowRsi((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem("mtt_rsi_enabled", JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }}
              className={`px-2.5 py-1 rounded-l-md border font-semibold transition-all ${
                showRsi
                  ? "bg-amber-500/20 text-amber-400 border-amber-500/40 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title={`클릭하여 RSI(${rsiPeriod}) 패널 표시 ON/OFF`}
            >
              RSI({rsiPeriod})
            </button>
            <button
              type="button"
              onClick={() => setShowRsiPopover((prev) => !prev)}
              className={`px-1.5 py-1 rounded-r-md border-y border-r font-semibold transition-all ${
                showRsi
                  ? "bg-amber-500/20 text-amber-400 border-amber-500/40 hover:bg-amber-500/30"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300 hover:bg-gray-700"
              }`}
              title="RSI 기간 변경"
            >
              ⚙
            </button>
            <RsiSettingsPopover
              isOpen={showRsiPopover}
              onClose={handleCloseRsi}
              period={rsiPeriod}
              onChangePeriod={handleChangeRsiPeriod}
              onResetDefaults={handleResetRsiDefaults}
            />
          </div>
          <button
            onClick={() => setShowMacd((prev) => !prev)}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              showMacd
                ? "bg-blue-500/20 text-blue-400 border-blue-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 MACD(12, 26, 9) 패널 표시 ON/OFF"
          >
            MACD
          </button>
          <button
            onClick={() => setShowStoc((prev) => !prev)}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              showStoc
                ? "bg-cyan-500/20 text-cyan-400 border-cyan-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 Stochastic Slow(단기 5,3,3 / 중기 10,6,6 / 장기 20,12,12) 패널 표시 ON/OFF"
          >
            Stoc
          </button>
          <button
            onClick={() => {
              setShowAtrM((prev) => {
                const next = !prev;
                try {
                  localStorage.setItem("mtt_atr_m_enabled", JSON.stringify(next));
                } catch {}
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              showAtrM
                ? "bg-purple-500/20 text-purple-400 border-purple-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 ATR_M (50일선 이격 대비 ATR 변동성 배수) 패널 표시 ON/OFF"
          >
            ATR_M
          </button>
          <button
            onClick={() => {
              setShowAdx((prev) => {
                const next = !prev;
                try {
                  localStorage.setItem("mtt_adx_enabled", JSON.stringify(next));
                } catch {}
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              showAdx
                ? "bg-amber-500/20 text-amber-400 border-amber-500/40 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title="클릭하여 ADX & DMI (14) 패널 표시 ON/OFF"
          >
            ADX
          </button>
          {hasT2108 && (
            <button
              type="button"
              onClick={() => setShowT2108((prev) => !prev)}
              className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
                showT2108
                  ? "bg-cyan-500/20 text-cyan-400 border-cyan-500/40 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title={`Stockbee MM ${t2108SourceMarket === "us" ? "미국" : "한국 전체"} T2108 (% of stocks above 40SMA) 패널 표시 ON/OFF`}
            >
              T2108
            </button>
          )}
          {/* Macro (macro.db) Line Panel Toggle & Picker */}
          <div className="relative inline-flex items-center">
            <button
              type="button"
              onClick={() => setIsMacroMenuOpen((v) => !v)}
              className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
                showMacro
                  ? "bg-rose-500/20 text-rose-400 border-rose-500/40 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title="macro.db 지표(HY Spread, VIX, 금리 등)를 하단 라인 패널로 추가"
            >
              매크로{showMacro ? ` (${selectedMacroDefs.length})` : ""}
            </button>
            {isMacroMenuOpen && (
              <div className={`absolute top-full left-0 mt-1 z-50 w-64 rounded-lg border shadow-xl p-2 ${
                isLight ? "bg-white border-gray-300 text-gray-800" : "bg-gray-900 border-gray-700 text-gray-200"
              }`}>
                <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-gray-700/50">
                  <span className="text-[11px] font-bold">macro.db 라인 지표</span>
                  <div className="flex items-center gap-1.5">
                    {showMacro && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMacroIds([]);
                          try {
                            localStorage.setItem("mtt_avwap_macro_ids", "[]");
                          } catch {}
                        }}
                        className="text-[10px] text-gray-400 hover:text-red-400"
                      >
                        초기화
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsMacroMenuOpen(false)}
                      className="text-[11px] text-gray-400 hover:text-white px-1"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                <div className="max-h-64 overflow-y-auto flex flex-wrap gap-1">
                  {[
                    ...MACRO_INDICATORS.filter((i) => i.id === "high_yield"),
                    ...MACRO_INDICATORS.filter((i) => i.id !== "high_yield"),
                  ].map((ind) => {
                    const active = selectedMacroIds.includes(ind.id);
                    return (
                      <button
                        key={ind.id}
                        type="button"
                        onClick={() => toggleMacroId(ind.id)}
                        title={ind.desc || ind.label}
                        style={{
                          borderColor: active ? ind.color : undefined,
                          color: active ? ind.color : undefined,
                          backgroundColor: active ? `${ind.color}20` : undefined,
                        }}
                        className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold transition-all ${
                          active ? "" : isLight ? "border-gray-300 text-gray-600 hover:bg-gray-100" : "border-gray-700 text-gray-400 hover:text-gray-200"
                        }`}
                      >
                        {ind.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          {/* Supertrend Toggle & Settings Popover */}
          <div className="relative inline-flex items-center">
            <button
              type="button"
              onClick={() => {
                setShowSupertrend((prev) => {
                  const next = !prev;
                  if (prev && (selectedLineId === "supertrend_up" || selectedLineId === "supertrend_dn")) {
                    setSelectedLineId(null);
                  }
                  try {
                    localStorage.setItem("mtt_supertrend_enabled", JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }}
              className={`px-2.5 py-1 rounded-l-md border font-semibold transition-all ${
                selectedLineId === "supertrend_up" || selectedLineId === "supertrend_dn"
                  ? "ring-2 ring-emerald-400 border-emerald-400 bg-emerald-500/40 text-emerald-200 font-bold shadow-md"
                  : showSupertrend
                  ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title="클릭하여 Supertrend(슈퍼트렌드) 표시 ON/OFF"
            >
              ⚡ Supertrend
            </button>
            <button
              type="button"
              onClick={() => setShowSupertrendPopover((prev) => !prev)}
              className={`px-1.5 py-1 rounded-r-md border-y border-r font-semibold transition-all ${
                showSupertrend
                  ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/40 hover:bg-emerald-500/30"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300 hover:bg-gray-700"
              }`}
              title="Supertrend 파라미터 설정 (ATR 기간, 승수, 계산방식 등)"
            >
              ⚙
            </button>
            <SupertrendSettingsPopover
              isOpen={showSupertrendPopover}
              onClose={handleCloseSupertrend}
              config={supertrendConfig}
              onChangeConfig={handleChangeSupertrendConfig}
              onResetDefaults={handleResetSupertrendDefaults}
            />
          </div>
          {isKospi && (
            <button
              type="button"
              onClick={() => {
                setShowKhkLine((prev) => {
                  const next = !prev;
                  if (prev && selectedLineId === "khk_line") {
                    setSelectedLineId(null);
                  }
                  try {
                    localStorage.setItem("mtt_khk_line_enabled", JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }}
              className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
                selectedLineId === "khk_line"
                  ? "ring-2 ring-blue-400 border-blue-400 bg-blue-500/40 text-blue-200 font-bold shadow-md"
                  : showKhkLine
                  ? "bg-blue-500/20 text-blue-400 border-blue-500/40 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title="클릭하여 강환국선(2025.04.07 기점 분기 20% 복리 성장 추세선) 표시 ON/OFF"
            >
              강환국선
            </button>
          )}
          <div className="relative inline-flex items-center">
            <button
              type="button"
              onClick={() => {
                setShowIchimoku((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem("mtt_ichimoku_enabled", JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }}
              className={`px-2.5 py-1 rounded-l-md border font-semibold transition-all ${
                showIchimoku
                  ? "bg-red-500/20 text-red-300 border-red-500/50 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title="클릭하여 일목균형표 구름대(양운 빨강 / 음운 파랑) 표시 ON/OFF"
            >
              ☁️ 일목균형표
            </button>
            <button
              type="button"
              onClick={() => setShowIchimokuPopover((prev) => !prev)}
              className={`px-1.5 py-1 rounded-r-md border-y border-r font-semibold transition-all ${
                showIchimoku
                  ? "bg-red-500/20 text-red-300 border-red-500/50 hover:bg-red-500/30"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300 hover:bg-gray-700"
              }`}
              title="일목균형표 구성선(전환·기준·후행·선행1·선행2) 개별 설정"
            >
              ⚙
            </button>
            {showIchimokuPopover && (
              <div className="absolute left-0 top-full mt-1.5 z-50 w-44 rounded-lg bg-gray-900 border border-gray-700 shadow-2xl p-2 text-xs">
                <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-gray-800 text-[11px] font-bold text-gray-300">
                  <span>일목균형표 구성선</span>
                  <button
                    type="button"
                    onClick={() => setShowIchimokuPopover(false)}
                    className="text-gray-400 hover:text-white px-1"
                  >
                    ✕
                  </button>
                </div>
                <div className="flex flex-col gap-1">
                  {([
                    { key: "tenkan", label: "전환선 (9)", color: "#f59e0b" },
                    { key: "kijun", label: "기준선 (26)", color: "#8b5cf6" },
                    { key: "chikou", label: "후행스팬 (-26)", color: "#10b981" },
                    { key: "spanA", label: "선행스팬1 (+26)", color: "#ef4444" },
                    { key: "spanB", label: "선행스팬2 (+26)", color: "#3b82f6" },
                  ] as const).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between px-1.5 py-1 rounded hover:bg-gray-800 cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5 text-gray-200">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.label}
                      </span>
                      <input
                        type="checkbox"
                        checked={ichimokuLines[item.key]}
                        onChange={() => toggleIchimokuLine(item.key)}
                        className="accent-red-500 cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={interval !== "1D"}
            onClick={() => {
              setShowDdFtd((prev) => {
                const next = !prev;
                try {
                  localStorage.setItem("mtt_dd_ftd_enabled", JSON.stringify(next));
                } catch {}
                return next;
              });
            }}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              interval !== "1D"
                ? "bg-gray-900 text-gray-600 border-gray-800 cursor-not-allowed opacity-50"
                : showDdFtd
                ? "bg-rose-500/20 text-rose-300 border-rose-500/50 shadow-sm"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title={interval !== "1D" ? "분산일(DD) 및 FTD는 일봉(1D) 전용 지표입니다" : "분산일(DD: 빨강) 및 팔로스루데이(FTD: 초록) 마커 ON/OFF"}
          >
            📊 DD/FTD
          </button>
          {/* Tom Williams VSA Toggle & Config Popover (1D Only, Candle & HLC) */}
          <div className="relative inline-flex items-center">
            <button
              type="button"
              disabled={interval !== "1D"}
              onClick={() => {
                setShowVsa((prev) => {
                  const next = !prev;
                  try {
                    localStorage.setItem("mtt_vsa_enabled", JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }}
              className={`px-2.5 py-1 rounded-l-md border font-semibold transition-all ${
                interval !== "1D"
                  ? "bg-gray-900 text-gray-600 border-gray-800 cursor-not-allowed opacity-50"
                  : showVsa
                  ? "bg-orange-500/20 text-orange-300 border-orange-500/50 shadow-sm"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title={
                interval !== "1D"
                  ? "톰 윌리엄스 VSA는 일봉(1D) 전용 지표입니다"
                  : "톰 윌리엄스 VSA (노력·결과·확인) ON/OFF (캔들·HLC)"
              }
            >
              🔥 VSA
            </button>
            <button
              type="button"
              disabled={interval !== "1D"}
              onClick={() => setShowVsaPopover((p) => !p)}
              className={`px-1.5 py-1 rounded-r-md border-y border-r text-[10px] transition-all ${
                interval !== "1D"
                  ? "bg-gray-900 text-gray-600 border-gray-800 cursor-not-allowed opacity-50"
                  : showVsa
                  ? "bg-orange-500/15 text-orange-300 border-orange-500/50 hover:bg-orange-500/30"
                  : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
              }`}
              title="VSA 파라미터 설정"
              aria-label="VSA 파라미터 설정"
            >
              ⚙
            </button>
            {showVsaPopover && interval === "1D" && (
              <div className="absolute right-0 top-full mt-1.5 z-50 w-56 rounded-xl border border-gray-700 bg-gray-900/95 p-3 shadow-2xl backdrop-blur-md text-xs space-y-2.5">
                <div className="flex items-center justify-between border-b border-gray-800 pb-1.5">
                  <span className="font-bold text-orange-300">톰 윌리엄스 VSA 설정</span>
                  <button
                    type="button"
                    onClick={() => setShowVsaPopover(false)}
                    className="text-gray-400 hover:text-white text-[11px]"
                  >
                    ✕
                  </button>
                </div>
                <label className="flex items-center justify-between gap-2 text-gray-300">
                  <span>거래량 배수 (노력)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="1.1"
                    max="5.0"
                    value={vsaConfig.volMult}
                    onChange={(e) => {
                      const val = Math.max(1.1, Number(e.target.value) || 2.0);
                      setVsaConfig((prev) => {
                        const next = { ...prev, volMult: val };
                        try { localStorage.setItem("mtt_vsa_config", JSON.stringify(next)); } catch {}
                        return next;
                      });
                    }}
                    className="w-16 rounded bg-gray-800 border border-gray-700 px-1.5 py-0.5 text-right text-white font-mono"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-gray-300">
                  <span>캔들폭 배수 (결과)</span>
                  <input
                    type="number"
                    step="0.1"
                    min="1.0"
                    max="4.0"
                    value={vsaConfig.rangeMult}
                    onChange={(e) => {
                      const val = Math.max(1.0, Number(e.target.value) || 1.5);
                      setVsaConfig((prev) => {
                        const next = { ...prev, rangeMult: val };
                        try { localStorage.setItem("mtt_vsa_config", JSON.stringify(next)); } catch {}
                        return next;
                      });
                    }}
                    className="w-16 rounded bg-gray-800 border border-gray-700 px-1.5 py-0.5 text-right text-white font-mono"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-gray-300">
                  <span>확인 대기 봉 수</span>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max="15"
                    value={vsaConfig.confirmBars}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(15, Math.round(Number(e.target.value) || 5)));
                      setVsaConfig((prev) => {
                        const next = { ...prev, confirmBars: val };
                        try { localStorage.setItem("mtt_vsa_config", JSON.stringify(next)); } catch {}
                        return next;
                      });
                    }}
                    className="w-16 rounded bg-gray-800 border border-gray-700 px-1.5 py-0.5 text-right text-white font-mono"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-gray-300 cursor-pointer pt-1 border-t border-gray-800">
                  <span>공급(S) / 멈춤(SV) 표시</span>
                  <input
                    type="checkbox"
                    checked={vsaConfig.showShort}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setVsaConfig((prev) => {
                        const next = { ...prev, showShort: checked };
                        try { localStorage.setItem("mtt_vsa_config", JSON.stringify(next)); } catch {}
                        return next;
                      });
                    }}
                    className="accent-orange-500 cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>
          <div className="h-4 w-px bg-gray-700 mx-1" />
          <button
            onClick={() => toggleAllAnchors(enabledAnchors.size === 0)}
            className={`px-2.5 py-1 rounded-md border font-semibold transition-all ${
              enabledAnchors.size > 0
                ? "bg-indigo-500/20 text-indigo-300 border-indigo-500/40 shadow-sm hover:bg-indigo-500/30"
                : "bg-gray-800 text-gray-500 border-gray-700 hover:text-gray-300"
            }`}
            title={
              enabledAnchors.size > 0
                ? "클릭하여 모든 앵커 끄기 (전체 OFF)"
                : "클릭하여 모든 앵커 켜기 (전체 ON)"
            }
          >
            {enabledAnchors.size > 0 ? "앵커 전체 ON" : "앵커 전체 OFF"}
          </button>
        </div>
          </div>
        )}
      </div>

      {/* ── 2. Anchor Badges Bar & Controls ── */}
      <div className="relative bg-gray-900/50 border-b border-gray-800/80 px-4 py-2 flex items-center justify-between gap-3 text-[11px]">
        <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar flex-1 py-0.5">
          <span className="text-gray-500 font-bold mr-1 flex-shrink-0">
            {isStockMode ? "주요 앵커:" : "변곡점 앵커:"}
          </span>
          {chartData?.anchors && chartData.anchors.map((anc) => {
            const isEnabled = enabledAnchors.has(anc.id);
            const isCustom = anc.id.startsWith("anc_") || !anc.id.startsWith("anchor_");
            const isSelected = selectedLineId === anc.id;
            return (
              <div
                key={anc.id}
                className={`group flex-shrink-0 rounded-full border transition-all flex items-center gap-1 px-2 py-0.5 ${
                  isSelected
                    ? "ring-2 ring-indigo-400 border-indigo-400 font-bold shadow-md bg-indigo-950/70 text-indigo-200"
                    : isEnabled
                    ? isCustom
                      ? "bg-emerald-950/40 text-emerald-300 border-emerald-700/80 font-medium shadow-sm hover:border-emerald-500"
                      : "bg-gray-800 text-white border-gray-600 font-medium hover:border-gray-400"
                    : "bg-gray-900/60 text-gray-500 border-gray-800 hover:text-gray-400"
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleAnchor(anc.id)}
                  className="flex items-center gap-1.5 text-left focus:outline-none"
                  title={isEnabled ? "클릭하여 차트 표시 끄기 (OFF)" : "클릭하여 차트 표시 켜기 (ON)"}
                >
                  <span
                    className="w-2 h-2 rounded-full flex-shrink-0"
                    style={{ backgroundColor: isEnabled ? anc.color : "#4b5563" }}
                  />
                  <span className="truncate max-w-[140px]">{anc.name || anc.anchor_date}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const targetType = isCustom ? "커스텀" : "시스템";
                    if (confirm(`'${anc.name || anc.anchor_date}' ${targetType} 앵커를 삭제(숨김)하시겠습니까?`)) {
                      handleDeleteAnchor(anc.id, anc.anchor_date, isCustom);
                    }
                  }}
                  className="ml-0.5 text-gray-400 hover:text-rose-400 p-0.5 rounded-full hover:bg-gray-800 transition-colors opacity-70 group-hover:opacity-100"
                  title="앵커 삭제(숨김)"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>

        {/* Action Buttons: Add Anchor, Click Picker & Manage */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsPickerMode(!isPickerMode);
              if (showQuickAnchorPopover) setShowQuickAnchorPopover(false);
            }}
            className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1 shadow-sm transition-all text-[11px] ${
              isPickerMode
                ? "bg-emerald-600 text-white ring-2 ring-emerald-400 animate-pulse"
                : "bg-gray-800 hover:bg-gray-700 text-emerald-400 border border-emerald-700/60"
            }`}
            title="차트에서 직접 캔들을 클릭하여 앵커 날짜를 지정합니다 (또는 Shift+클릭)"
          >
            <span>🎯 캔들 클릭</span>
          </button>
          <button
            type="button"
            onClick={() => setShowQuickAnchorPopover(!showQuickAnchorPopover)}
            className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold flex items-center gap-1 shadow-sm transition-colors text-[11px]"
          >
            <span>+ 앵커 추가</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAnchorManagerModal(true)}
            className="px-2 py-1 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-lg border border-gray-700 flex items-center gap-1 transition-colors text-[11px]"
            title="변곡점 앵커 전체 관리"
          >
            <span>⚙ 관리</span>
          </button>

          {/* Drawing Tools */}
          <div className="inline-flex items-center gap-1 rounded-lg bg-gray-800/80 p-0.5 border border-gray-700">
            {([
              { id: "hline", label: "수평", title: "수평선 그리기 (1클릭)" },
              { id: "trendline", label: "추세", title: "추세선 그리기 (2클릭)" },
              { id: "fib", label: "피보", title: "피보나치 되돌림/확장 (2클릭)" },
              { id: "channel", label: "채널", title: "평행 채널 (3클릭)" },
              { id: "measure", label: "📏측정", title: "상승률/하락률 측정 (2클릭)" },
              { id: "long_pos", label: "매수", title: "매수 포지션 박스 (1클릭: 진입·3×ATR10 손절·3R 익절)" },
              { id: "note", label: "📝메모", title: "접이식 텍스트 메모 추가 (1클릭)" },
            ] as const).map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => {
                  setIsPickerMode(false);
                  setActiveDrawingTool((prev) => (prev === tool.id ? null : tool.id));
                }}
                title={tool.title}
                className={`px-2 py-1 rounded text-[11px] font-bold transition-all ${
                  activeDrawingTool === tool.id
                    ? "bg-sky-600 text-white shadow-sm ring-1 ring-sky-400"
                    : "text-gray-300 hover:text-white hover:bg-gray-700/70"
                }`}
              >
                {tool.label}
              </button>
            ))}
            <div className="flex items-center gap-1 px-1 border-l border-gray-700">
              {["#38bdf8", "#f59e0b", "#ef4444", "#10b981", "#a855f7"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => handleChangeDrawingColor(c)}
                  title={`작도 색상 ${c}`}
                  style={{ backgroundColor: c }}
                  className={`w-3 h-3 rounded-full transition-transform ${
                    drawingColor === c ? "ring-2 ring-white scale-110" : "opacity-65 hover:opacity-100"
                  }`}
                />
              ))}
            </div>
          </div>

          {selectedDrawingId && (() => {
            const selDrawing = savedDrawings.find((d) => d.id === selectedDrawingId);
            const canExtend =
              selDrawing?.drawing_type === "trendline" ||
              selDrawing?.drawing_type === "fib" ||
              selDrawing?.drawing_type === "channel" ||
              selDrawing?.drawing_type === "long_pos";
            return (
              <div className="inline-flex flex-wrap items-center gap-1">
                {selDrawing?.drawing_type === "long_pos" && (
                  <div className="inline-flex flex-wrap items-center gap-1 bg-gray-800/90 border border-amber-500/70 rounded-lg px-1.5 py-0.5">
                    <span className="text-[10px] text-gray-300 font-bold">진입</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={longPosInputs.entry}
                      onChange={(e) =>
                        setLongPosInputs((p) => ({ ...p, entry: e.target.value.replace(/[^0-9,]/g, "") }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyLongPosInputs();
                        }
                      }}
                      className="w-16 bg-gray-900 text-white font-mono text-[11px] px-1 py-0.5 rounded border border-gray-700 focus:outline-none focus:border-amber-400 text-right"
                      title="진입가만 수정 시 손절(3×ATR10)·익절(3R) 자동 갱신"
                    />
                    <span className="text-[10px] text-sky-300 font-bold">손절</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={longPosInputs.stop}
                      onChange={(e) =>
                        setLongPosInputs((p) => ({ ...p, stop: e.target.value.replace(/[^0-9,]/g, "") }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyLongPosInputs();
                        }
                      }}
                      className="w-16 bg-gray-900 text-sky-200 font-mono text-[11px] px-1 py-0.5 rounded border border-sky-700/80 focus:outline-none focus:border-sky-400 text-right"
                      title="손절가 수정 시 익절(3R) 자동 재계산"
                    />
                    <span className="text-[10px] text-rose-300 font-bold">익절</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={longPosInputs.target}
                      onChange={(e) =>
                        setLongPosInputs((p) => ({ ...p, target: e.target.value.replace(/[^0-9,]/g, "") }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyLongPosInputs();
                        }
                      }}
                      className="w-16 bg-gray-900 text-rose-200 font-mono text-[11px] px-1 py-0.5 rounded border border-rose-700/80 focus:outline-none focus:border-rose-400 text-right"
                      title="익절가 수동 입력"
                    />
                    <button
                      type="button"
                      onClick={handleApplyLongPosInputs}
                      className="px-1.5 py-0.5 bg-amber-600 hover:bg-amber-500 text-white rounded text-[10px] font-bold"
                    >
                      적용
                    </button>
                    <span className="text-gray-600">|</span>
                    <button
                      type="button"
                      onClick={() => handleLongPosPreset("atr3")}
                      className="px-1.5 py-0.5 bg-sky-900/70 hover:bg-sky-800 text-sky-200 rounded text-[10px] font-bold"
                      title="손절가=진입가-3×ATR10, 익절가=3R로 복구"
                    >
                      3×ATR
                    </button>
                    {([2, 3, 5] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleLongPosPreset(r)}
                        className="px-1.5 py-0.5 bg-rose-900/60 hover:bg-rose-800 text-rose-200 rounded text-[10px] font-bold"
                        title={`익절가를 ${r}R로 설정`}
                      >
                        {r}R
                      </button>
                    ))}
                    {activeSymbolCode && dailyFocusStatus?.in_daily_focus && (
                      <button
                        type="button"
                        onClick={handleLoadLongPosFromDailyFocus}
                        className="px-1.5 py-0.5 bg-emerald-800/80 hover:bg-emerald-700 text-emerald-100 rounded text-[10px] font-bold"
                        title="Streamlit Daily Focus의 진입가·손절가·익절가를 읽기 전용으로 불러와 박스에 적용"
                      >
                        📥 {longPosSyncFeedback || "Daily Focus 불러오기"}
                      </button>
                    )}
                  </div>
                )}
                {selDrawing?.drawing_type === "hline" && (
                  <div className="inline-flex items-center gap-1 bg-gray-800/90 border border-sky-600/80 rounded-lg px-1.5 py-0.5">
                    <span className="text-[10px] text-sky-300 font-bold">가격</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={hlinePriceInput}
                      onChange={(e) => setHlinePriceInput(e.target.value.replace(/[^0-9,]/g, ""))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleApplyHlinePrice();
                        }
                      }}
                      className="w-20 bg-gray-900 text-white font-mono text-[11px] px-1.5 py-0.5 rounded border border-gray-700 focus:outline-none focus:border-sky-400 text-right"
                      title="수평선 가격을 정수로 입력 후 Enter"
                    />
                    <button
                      type="button"
                      onClick={handleApplyHlinePrice}
                      className="px-1.5 py-0.5 bg-sky-600 hover:bg-sky-500 text-white rounded text-[10px] font-bold"
                    >
                      적용
                    </button>
                  </div>
                )}
                {canExtend && (
                  <button
                    type="button"
                    onClick={handleToggleSelectedExtendRight}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                      selDrawing?.extend_right
                        ? "bg-sky-600 text-white border-sky-400"
                        : "bg-sky-900/70 hover:bg-sky-800 text-sky-200 border-sky-700"
                    }`}
                    title="선택된 작도 우측 연장 ON/OFF"
                  >
                    우측연장
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDeleteDrawing(selectedDrawingId)}
                  className="px-2 py-1 bg-rose-900/70 hover:bg-rose-800 text-rose-200 rounded-lg border border-rose-700 text-[11px] font-bold"
                  title="선택된 작도 삭제 (Delete)"
                >
                  🗑 삭제
                </button>
              </div>
            );
          })()}

          {savedDrawings.length > 0 && (
            <button
              type="button"
              onClick={handleResetDrawings}
              className="px-2 py-1 bg-gray-800 hover:bg-rose-950/70 text-gray-400 hover:text-rose-300 rounded-lg border border-gray-700 text-[11px]"
              title="저장된 모든 작도/메모 초기화"
            >
              작도초기화 ({savedDrawings.length})
            </button>
          )}

          {/* Quick Add Popover */}
          <AvwapQuickAnchorPopover
            isOpen={showQuickAnchorPopover}
            onClose={handleCloseQuickAnchor}
            onAddAnchor={handleAddCustomAnchor}
            defaultDate={pickerDate || chartData?.points?.[chartData.points.length - 1]?.date || ""}
          />
        </div>
      </div>

      {/* Anchor Manager Modal */}
      <AvwapAnchorManagerModal
        isOpen={showAnchorManagerModal}
        onClose={handleCloseAnchorManager}
        targetName={currentTargetDisplayName}
        anchors={unifiedAnchors}
        onToggleAnchor={toggleAnchor}
        onUpdateCustomAnchor={handleUpdateCustomAnchor}
        onDeleteAnchor={handleDeleteAnchor}
        onAddCustomAnchor={handleAddCustomAnchor}
        onResetToDefaults={handleResetToDefaults}
      />
        </>
      )}

      <div className="flex-1 flex min-w-0 min-h-0 relative">
      <div
        data-testid={!isSecondaryPane && isSplitActive ? "avwap-split-container" : undefined}
        data-split-layout={!isSecondaryPane ? splitLayout : undefined}
        className={
          !isSecondaryPane && isSplitActive
            ? splitLayout === "horizontal"
              ? "flex-1 grid grid-cols-2 min-w-0 divide-x divide-gray-800"
              : "flex-1 flex flex-col min-w-0 divide-y-2 divide-emerald-700/50"
            : "flex-1 flex flex-col min-w-0"
        }
      >
        {!isSecondaryPane && isSplitActive && secondarySyncForWeekly && (
          <div key="weekly-pane" data-testid="avwap-split-pane-weekly" className="min-w-0 flex flex-col">
            <MemoizedAvwapChart secondarySync={secondarySyncForWeekly} />
          </div>
        )}
        <div
          key="primary-pane"
          data-testid={!isSecondaryPane && isSplitActive ? "avwap-split-pane-daily" : undefined}
          className="min-w-0 flex-1 flex flex-col"
        >
          {(isSecondaryPane || isSplitActive) && (
            <div
              className={`h-6 px-3 flex items-center justify-between text-[11px] font-bold border-b shrink-0 ${
                isLight
                  ? isSecondaryPane
                    ? "bg-sky-50 border-gray-300 text-sky-700"
                    : "bg-emerald-50 border-gray-300 text-emerald-700"
                  : isSecondaryPane
                  ? "bg-sky-950/30 border-gray-800 text-sky-300"
                  : "bg-emerald-950/30 border-gray-800 text-emerald-300"
              }`}
            >
              <span>{isSecondaryPane ? "주봉 (1W)" : "일봉 (1D)"}</span>
              <span className="text-[10px] font-normal text-gray-500">
                {isSecondaryPane
                  ? isHorizontalSplit
                    ? "좌측 · 중기 추세"
                    : "상단 · 중기 추세"
                  : isHorizontalSplit
                  ? "우측 · 세부 타점"
                  : "하단 · 세부 타점"}
              </span>
            </div>
          )}

      {/* ── 3. Realtime Status / HUD Header ── */}
      <div className="relative">
        <div
          data-testid="avwap-hud-container"
          className={`bg-gray-900/30 px-3 sm:px-4 py-1 sm:py-1.5 border-b border-gray-800/40 text-[11px] sm:text-xs font-mono flex items-start justify-between gap-2 text-gray-400 leading-tight sm:leading-normal transition-all ${
            isLegendExpanded ? "min-h-[28px]" : "h-[28px] sm:h-[30px] overflow-hidden"
          }`}
        >
        <div
          data-testid="avwap-hud-content"
          className={`flex items-center gap-x-2.5 sm:gap-x-4 gap-y-0.5 sm:gap-y-1 min-w-0 ${
            isLegendExpanded ? "flex-wrap" : "flex-nowrap overflow-hidden whitespace-nowrap"
          }`}
        >
          {chartData && (
            <span className="flex items-center gap-1.5 shrink-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                chartData.market === "ETF"
                  ? "bg-purple-950/80 text-purple-400 border border-purple-800"
                  : isStockMode
                  ? "bg-emerald-950/80 text-emerald-400 border border-emerald-800"
                  : "bg-blue-950/80 text-blue-400 border border-blue-800"
              }`}
            >
              {chartData.market === "ETF" || chartData.market === "US_ETF"
                ? "ETF"
                : isStockMode
                ? rawAssetMarket === "KOSPI"
                  ? "종목(KS)"
                  : rawAssetMarket === "KOSDAQ"
                  ? "종목(KQ)"
                  : "종목"
                : "지수"}
            </span>
            {chartData.name ? (
              isStockMode || chartData.market === "ETF" || chartData.market === "US_ETF" ? (
                <StockNameLink
                  name={chartData.name}
                  type={
                    chartData.market === "US_ETF" || (searchCountry === "us" && searchType === "etf")
                      ? "us_etf"
                      : chartData.market === "ETF" || searchType === "etf"
                      ? "etf"
                      : "stock"
                  }
                  className="text-gray-200 font-bold hover:text-blue-400 hover:underline transition-colors inline-flex items-center gap-1 cursor-pointer"
                  title={`${chartData.name} Screener 차트 열기 (새 창)`}
                >
                  <span>{chartData.name}</span>
                  {chartData.symbol && chartData.symbol.toUpperCase() !== chartData.name.toUpperCase() ? (
                    <span className="font-normal text-gray-400">({chartData.symbol})</span>
                  ) : null}
                  <span className="text-[10px] text-gray-500 hover:text-blue-400">↗</span>
                </StockNameLink>
              ) : (
                <span className="text-gray-200 font-bold">
                  {chartData.name}
                  {chartData.symbol && chartData.symbol.toUpperCase() !== chartData.name.toUpperCase()
                    ? ` (${chartData.symbol})`
                    : ""}
                </span>
              )
            ) : null}
          </span>
        )}

        {activeDisplay && (
          <>
            <button
              type="button"
              onClick={() => setShowStartDatePopover((prev) => !prev)}
              title={
                chartStartDate
                  ? `시작일: ${chartStartDate} (클릭하여 차트 시작일 변경)`
                  : "클릭하여 차트 시작일(캘린더) 지정"
              }
              className={`inline-flex items-center gap-1 font-bold shrink-0 rounded px-1 py-0.5 transition-colors cursor-pointer ${
                chartStartDate
                  ? "bg-blue-500/20 text-blue-300 border border-blue-500/40 hover:bg-blue-500/30"
                  : "text-blue-400 hover:bg-blue-500/15 hover:text-blue-300"
              }`}
            >
              <span>{activeDisplay.time}</span>
              <span className="text-[10px] opacity-80">📅</span>
              {chartStartDate && (
                <span className="text-[10px] text-amber-300 font-normal">
                  ({chartStartDate}~)
                </span>
              )}
            </button>
            {activeDisplay.ohlc && (
              isLegendExpanded ? (
                <span className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                  <span>O: <span className="text-gray-200">{activeDisplay.ohlc.open.toLocaleString()}</span></span>
                  <span>H: <span className="text-gray-200">{activeDisplay.ohlc.high.toLocaleString()}</span></span>
                  <span>L: <span className="text-gray-200">{activeDisplay.ohlc.low.toLocaleString()}</span></span>
                  <span>C: <span className={`font-bold ${(activeDisplay.ohlc.changePct || 0) >= 0 ? "text-red-400" : "text-blue-400"}`}>
                    {activeDisplay.ohlc.close.toLocaleString()}
                  </span></span>
                  {activeDisplay.ohlc.changePct !== null && activeDisplay.ohlc.changePct !== undefined && (
                    <span className={`font-semibold ${(activeDisplay.ohlc.changePct || 0) >= 0 ? "text-red-400" : "text-blue-400"}`}>
                      ({activeDisplay.ohlc.changePct >= 0 ? `+${activeDisplay.ohlc.changePct}` : activeDisplay.ohlc.changePct}%)
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowVolume((prev) => {
                        const next = !prev;
                        try {
                          localStorage.setItem("mtt_volume_enabled", JSON.stringify(next));
                        } catch {}
                        return next;
                      });
                    }}
                    title={`클릭하여 거래량 패널 ${showVolume ? "숨김" : "표시"}`}
                    className={`inline-flex items-center gap-1 cursor-pointer transition-opacity rounded px-0.5 hover:bg-slate-800/60 ${
                      !showVolume ? "opacity-35 line-through" : "hover:opacity-80"
                    }`}
                  >
                    <span>Vol:</span> <span className={showVolume ? "text-gray-200" : "text-gray-500"}>{(activeDisplay.ohlc.volume / 1e4).toFixed(0)}만</span>
                  </button>
                  {activeDisplay.vixFix !== null && activeDisplay.vixFix !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowVixFix((prev) => {
                          const next = !prev;
                          try {
                            localStorage.setItem("mtt_vix_fix_enabled", JSON.stringify(next));
                          } catch {}
                          return next;
                        });
                      }}
                      title={`클릭하여 VIX Fix 선 ${showVixFix ? "숨김" : "표시"}`}
                      className={`inline-flex items-center gap-1 cursor-pointer transition-opacity rounded px-0.5 hover:bg-slate-800/60 ${
                        !showVixFix ? "opacity-35 line-through" : "hover:opacity-80"
                      }`}
                    >
                      <span className={showVixFix ? "text-emerald-400 font-semibold" : "text-gray-500 font-semibold"}>VIX Fix:</span>
                      <span className={showVixFix ? "text-emerald-400 font-bold" : "text-gray-500 font-bold"}>
                        {activeDisplay.vixFix.toFixed(1)}%
                      </span>
                    </button>
                  )}
                </span>
              ) : (
                <span className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                  <span>종가: <span className={`font-bold ${(activeDisplay.ohlc.changePct || 0) >= 0 ? "text-red-400" : "text-blue-400"}`}>
                    {activeDisplay.ohlc.close.toLocaleString()}
                  </span></span>
                  {activeDisplay.ohlc.changePct !== null && activeDisplay.ohlc.changePct !== undefined && (
                    <span className={`font-semibold ${(activeDisplay.ohlc.changePct || 0) >= 0 ? "text-red-400" : "text-blue-400"}`}>
                      ({activeDisplay.ohlc.changePct >= 0 ? `+${activeDisplay.ohlc.changePct}` : activeDisplay.ohlc.changePct}%)
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowVolume((prev) => {
                        const next = !prev;
                        try {
                          localStorage.setItem("mtt_volume_enabled", JSON.stringify(next));
                        } catch {}
                        return next;
                      });
                    }}
                    title={`클릭하여 거래량 패널 ${showVolume ? "숨김" : "표시"}`}
                    className={`inline-flex items-center gap-1 cursor-pointer transition-opacity rounded px-0.5 hover:bg-slate-800/60 ${
                      !showVolume ? "opacity-35 line-through" : "hover:opacity-80"
                    }`}
                  >
                    <span>Vol:</span> <span className={showVolume ? "text-gray-200" : "text-gray-500"}>{(activeDisplay.ohlc.volume / 1e4).toFixed(0)}만</span>
                  </button>
                  {activeDisplay.vixFix !== null && activeDisplay.vixFix !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowVixFix((prev) => {
                          const next = !prev;
                          try {
                            localStorage.setItem("mtt_vix_fix_enabled", JSON.stringify(next));
                          } catch {}
                          return next;
                        });
                      }}
                      title={`클릭하여 VIX Fix 선 ${showVixFix ? "숨김" : "표시"}`}
                      className={`inline-flex items-center gap-1 cursor-pointer transition-opacity rounded px-0.5 hover:bg-slate-800/60 ${
                        !showVixFix ? "opacity-35 line-through" : "hover:opacity-80"
                      }`}
                    >
                      <span className={showVixFix ? "text-emerald-400 font-semibold" : "text-gray-500 font-semibold"}>VIX Fix:</span>
                      <span className={showVixFix ? "text-emerald-400 font-bold" : "text-gray-500 font-bold"}>
                        {activeDisplay.vixFix.toFixed(1)}%
                      </span>
                    </button>
                  )}
                </span>
              )
            )}
            {/* DD & FTD Status Badges */}
            {interval === "1D" && (activeDisplay.ddCount !== null && activeDisplay.ddCount !== undefined || activeDisplay.isFtd) && (
              <button
                type="button"
                onClick={() => {
                  setShowDdFtd((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem("mtt_dd_ftd_enabled", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                title={`클릭하여 DD/FTD 신호 마커 ${showDdFtd ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1.5 shrink-0 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showDdFtd ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                {activeDisplay.ddCount !== null && activeDisplay.ddCount !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded font-bold text-[10px] sm:text-[11px] border ${
                      !showDdFtd
                        ? "bg-gray-800/80 text-gray-400 border-gray-600"
                        : activeDisplay.ddLevel === "danger"
                        ? "bg-rose-950/80 text-rose-300 border-rose-600 animate-pulse"
                        : activeDisplay.ddLevel === "caution"
                        ? "bg-amber-950/80 text-amber-300 border-amber-600"
                        : "bg-emerald-950/80 text-emerald-300 border-emerald-600"
                    }`}
                  >
                    DD {activeDisplay.ddCount}일
                    {activeDisplay.isDd ? " (당일⚠️)" : ""}
                    {activeDisplay.ddLevel === "danger"
                      ? " [위험]"
                      : activeDisplay.ddLevel === "caution"
                      ? " [경계]"
                      : " [정상]"}
                  </span>
                )}
                {activeDisplay.isFtd && (
                  <span
                    className={`px-1.5 py-0.5 rounded font-bold text-[10px] sm:text-[11px] border ${
                      !showDdFtd || activeDisplay.ftdStatus === "failed"
                        ? "bg-gray-800 text-gray-400 border-gray-600 line-through"
                        : "bg-emerald-900/90 text-emerald-200 border-emerald-500 shadow-sm"
                    }`}
                  >
                    ⚡ FTD {activeDisplay.ftdStatus === "failed" ? "(실패)" : "(확인)"}
                  </span>
                )}
              </button>
            )}
            {/* VSA Compact Status Badge (1D, only when active/signal on bar) */}
            {interval === "1D" && showVsa && vsaResult && activeDisplay.time && (() => {
              const vs = vsaResult.statsByTime.get(activeDisplay.time);
              if (!vs) return null;
              const barSig = vsaResult.signals.find((s) => s.time === activeDisplay.time);
              if (vs.state === "idle" && !barSig) return null;

              const closePct = Math.round(vs.closePos * 100);
              const detailTitle = [
                "톰 윌리엄스 VSA",
                vs.volRatio !== null ? `거래량(노력) ${vs.volRatio.toFixed(1)}x` : null,
                vs.rangeRatio !== null ? `캔들폭(결과) ${vs.rangeRatio.toFixed(1)}x` : null,
                `마감위치 ${closePct}%`,
                vs.activeConfirmPrice !== null ? `확인선 ${Math.round(vs.activeConfirmPrice).toLocaleString()}` : null,
                vs.activeStopPrice !== null ? `손절선 ${Math.round(vs.activeStopPrice).toLocaleString()}` : null,
              ]
                .filter(Boolean)
                .join(" · ");

              let label = "";
              let cls = "bg-gray-900/80 text-gray-300 border-gray-600";
              if (barSig?.kind === "buying_climax") {
                label = "VSA BC";
                cls = "bg-rose-950/90 text-rose-200 border-rose-500";
              } else if (barSig?.kind === "long_stop" || barSig?.kind === "long_exit") {
                label = barSig.kind === "long_stop" ? "VSA SL" : "VSA EX";
                cls = "bg-slate-800/90 text-slate-300 border-slate-500";
              } else if (barSig?.kind === "stopping_volume") {
                label = "VSA SV";
                cls = "bg-sky-950/90 text-sky-200 border-sky-500";
              } else if (vs.state === "in_long") {
                label = vs.stopDistPct !== null ? `VSA B (${vs.stopDistPct.toFixed(1)}%)` : "VSA B";
                cls = "bg-emerald-950/90 text-emerald-200 border-emerald-500";
              } else if (vs.state === "pending_long") {
                label = "VSA 대기";
                cls = "bg-orange-950/90 text-orange-200 border-orange-500";
              } else if (vs.state === "in_short") {
                label = "VSA S";
                cls = "bg-purple-950/90 text-purple-200 border-purple-500";
              } else if (vs.state === "pending_short") {
                label = "VSA S대기";
                cls = "bg-purple-950/70 text-purple-300 border-purple-500/70";
              } else {
                return null;
              }

              return (
                <span
                  title={detailTitle}
                  className={`px-1.5 py-0.5 rounded font-bold font-mono text-[10px] sm:text-[11px] border shrink-0 ${cls}`}
                >
                  {label}
                </span>
              );
            })()}
            {interval === "1D" && activeDisplay.time && bullishAccelDates.has(activeDisplay.time) && (
              <span
                title="강세: 21EMA 상승 (ema21[-1] > ema21[-2]), 종가 > 21EMA, 10SMA > 21EMA"
                className="px-1.5 py-0.5 rounded font-bold text-[10px] sm:text-[11px] border bg-red-950/90 text-red-200 border-red-500 animate-pulse shrink-0"
              >
                🔥 강세
              </span>
            )}

            {/* Trading Amount (거래대금) */}
            {activeDisplay.amount !== null && activeDisplay.amount !== undefined && (
              <button
                type="button"
                onClick={() => setShowAmount((prev) => !prev)}
                title={`클릭하여 거래대금 패널 ${showAmount ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showAmount ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showAmount ? "text-amber-400 font-bold" : "text-gray-500 font-semibold"}>거래대금:</span>
                <span className={showAmount ? "text-amber-400 font-bold" : "text-gray-500"}>
                  {formatAmountValue(activeDisplay.amount)}
                </span>
                {activeDisplay.amountSma50 !== null && activeDisplay.amountSma50 !== undefined ? (
                  <span className={showAmount ? "text-gray-400 text-[11px]" : "text-gray-600 text-[11px]"}>
                    (SMA: {formatAmountValue(activeDisplay.amountSma50)})
                  </span>
                ) : null}
              </button>
            )}

            {/* Drawdown Header Badge */}
            {(() => {
              const curDd = ddPeriod === "52w"
                ? (activeDisplay.dd52w ?? activeDisplay.h52Chg ?? activeDisplay.mdd)
                : ddPeriod === "3y"
                ? (activeDisplay.dd3y ?? activeDisplay.mdd)
                : activeDisplay.mdd;
              if (curDd === null || curDd === undefined) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    setShowMdd((prev) => {
                      const next = !prev;
                      try {
                        localStorage.setItem("mtt_mdd_enabled", JSON.stringify(next));
                      } catch {}
                      return next;
                    });
                  }}
                  title={`클릭하여 낙폭(MDD) 패널 ${showMdd ? "숨김" : "표시"}`}
                  className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                    !showMdd ? "opacity-35 line-through" : "hover:opacity-80"
                  }`}
                >
                  <span className={showMdd ? "text-gray-300" : "text-gray-500"}>
                    낙폭({ddPeriod === "52w" ? "52주" : ddPeriod === "3y" ? "3년" : "전기간"}):
                  </span>
                  <span
                    className={`font-bold ${
                      !showMdd
                        ? "text-gray-500"
                        : curDd === 0
                        ? "text-emerald-400"
                        : curDd <= -20
                        ? "text-rose-400"
                        : "text-sky-400"
                    }`}
                  >
                    {curDd.toFixed(1)}%
                  </span>
                  {ddPeriod !== "all" && activeDisplay.mdd !== null && activeDisplay.mdd !== undefined && (
                    <span className={`${showMdd ? "text-gray-400" : "text-gray-600"} font-normal text-[11px] ml-1`}>
                      (전체: {activeDisplay.mdd.toFixed(1)}%)
                    </span>
                  )}
                </button>
              );
            })()}


            {/* Moving Averages */}
            {activeDisplay.ma &&
              Object.entries(activeDisplay.ma).map(([maName, val]) => {
                if (val === null || val === undefined || !Number.isFinite(val)) return null;
                const isHidden = hiddenMaKeys.has(maName);
                const isSelected = !isHidden && selectedLineId === maName;
                const color = MA_COLORS[maName] || "#94a3b8";
                const maLabel = maName.replace("_", "");
                return (
                  <button
                    key={maName}
                    type="button"
                    onClick={() => toggleMa(maName)}
                    title={`클릭하여 ${maLabel} ${
                      isHidden ? "표시" : isSelected ? "숨김" : "강조"
                    }`}
                    className={`inline-flex items-center gap-1 transition-all cursor-pointer rounded px-1 hover:bg-slate-800/60 ${
                      isHidden
                        ? "opacity-35 line-through"
                        : isSelected
                        ? "bg-slate-700/90 ring-1 ring-white/60 font-bold"
                        : "hover:opacity-80"
                    }`}
                  >
                    <span style={{ color: isHidden ? "#64748b" : color }} className="font-semibold">
                      {maName.replace("_", "")}:
                    </span>
                    <span className={isHidden ? "text-gray-500" : "text-gray-200"}>
                      {val.toLocaleString(undefined, {
                        maximumFractionDigits: val < 10 ? 2 : 1,
                      })}
                    </span>
                  </button>
                );
              })}

            {/* Base VWAP */}
            {activeDisplay.vwap !== null && activeDisplay.vwap !== undefined && (
              <button
                type="button"
                onClick={() => {
                  setShowVwap((prev) => {
                    const next = !prev;
                    if (!next && selectedLineId === "vwap") setSelectedLineId(null);
                    return next;
                  });
                }}
                title={`클릭하여 VWAP 선 ${showVwap ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showVwap ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showVwap ? "text-slate-200 font-semibold" : "text-gray-500 font-semibold"}>VWAP:</span>
                <span className={showVwap ? "text-slate-200" : "text-gray-500"}>
                  {activeDisplay.vwap.toLocaleString()}
                </span>
              </button>
            )}

            {/* HP Trend */}
            {activeDisplay.hpTrend !== null && activeDisplay.hpTrend !== undefined && (
              <button
                type="button"
                onClick={() => {
                  setShowHp((prev) => {
                    const next = !prev;
                    if (!next && selectedLineId === "hp_trend") setSelectedLineId(null);
                    return next;
                  });
                }}
                title={`클릭하여 HP추세 및 이탈도 ${showHp ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showHp ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showHp ? "text-pink-400 font-semibold" : "text-gray-500 font-semibold"}>HP추세:</span>
                <span className={showHp ? "text-pink-400 font-bold" : "text-gray-500 font-bold"}>
                  {activeDisplay.hpTrend.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                </span>
              </button>
            )}

            {/* HP Deviation */}
            {activeDisplay.hpDev !== null && activeDisplay.hpDev !== undefined && (
              <button
                type="button"
                onClick={() => {
                  setShowHp((prev) => {
                    const next = !prev;
                    if (!next && selectedLineId === "hp_trend") setSelectedLineId(null);
                    return next;
                  });
                }}
                title={`클릭하여 HP추세 및 이탈도 ${showHp ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showHp ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showHp ? "text-gray-300 font-semibold" : "text-gray-500 font-semibold"}>HP이탈:</span>
                <span
                  className={`font-bold ${
                    !showHp
                      ? "text-gray-500"
                      : activeDisplay.hpDev >= 100
                      ? "text-pink-400"
                      : "text-sky-400"
                  }`}
                >
                  {activeDisplay.hpDev.toFixed(1)}
                </span>
              </button>
            )}

            {/* Supertrend */}
            {activeDisplay.supertrend?.value !== null && activeDisplay.supertrend?.value !== undefined && (
              <button
                type="button"
                onClick={() => {
                  setShowSupertrend((prev) => {
                    const next = !prev;
                    if (!next && (selectedLineId === "supertrend_up" || selectedLineId === "supertrend_dn")) {
                      setSelectedLineId(null);
                    }
                    try {
                      localStorage.setItem("mtt_supertrend_enabled", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                title={`클릭하여 Supertrend ${showSupertrend ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showSupertrend ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showSupertrend ? "text-gray-300 font-semibold" : "text-gray-500 font-semibold"}>
                  Supertrend({supertrendConfig.atrPeriod}, {supertrendConfig.multiplier}):
                </span>
                <span
                  className={`font-bold ${
                    !showSupertrend
                      ? "text-gray-500"
                      : activeDisplay.supertrend.trend === 1
                      ? "text-emerald-400"
                      : "text-rose-400"
                  }`}
                >
                  {activeDisplay.supertrend.value.toLocaleString(undefined, {
                    maximumFractionDigits: activeDisplay.supertrend.value < 10 ? 2 : 1,
                  })}
                </span>
              </button>
            )}

            {/* 강환국선 */}
            {isKospi && activeDisplay.khkLine != null && (
              <button
                type="button"
                onClick={() => {
                  setShowKhkLine((prev) => {
                    const next = !prev;
                    if (!next && selectedLineId === "khk_line") {
                      setSelectedLineId(null);
                    }
                    try {
                      localStorage.setItem("mtt_khk_line_enabled", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                title={`클릭하여 강환국선 ${showKhkLine ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showKhkLine ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showKhkLine ? "text-blue-400 font-semibold" : "text-gray-500 font-semibold"}>강환국선:</span>
                <span className={showKhkLine ? "text-blue-400 font-bold" : "text-gray-500 font-bold"}>
                  {activeDisplay.khkLine.toLocaleString(undefined, { maximumFractionDigits: 1 })}
                </span>
                {activeDisplay.ohlc && (
                  <span className={`${showKhkLine ? "text-gray-400" : "text-gray-600"} text-[10px] ml-0.5`}>
                    ({(((activeDisplay.ohlc.close - activeDisplay.khkLine) / activeDisplay.khkLine) * 100).toFixed(1)}%)
                  </span>
                )}
              </button>
            )}

            {/* Mansfield RS */}
            {isAssetSymbol && activeDisplay.mansfield?.rs != null && (
              <button
                type="button"
                onClick={() => {
                  setShowMansfield((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem("mtt_mansfield_enabled", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                title={`클릭하여 Mansfield RS 패널 ${showMansfield ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showMansfield ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showMansfield ? "text-blue-400 font-bold" : "text-gray-500 font-bold"}>
                  RS({effectiveBenchmarkLabel}):
                </span>
                <span
                  className="font-bold"
                  style={{
                    color: !showMansfield
                      ? "#6b7280"
                      : activeDisplay.mansfield.rs >= 0
                      ? "#3b82f6"
                      : "#f87171",
                  }}
                >
                  {activeDisplay.mansfield.rs >= 0
                    ? `+${activeDisplay.mansfield.rs.toFixed(2)}`
                    : activeDisplay.mansfield.rs.toFixed(2)}
                </span>
              </button>
            )}

            {/* RSI */}
            {activeDisplay.rsi != null && (
              <button
                type="button"
                onClick={() => {
                  setShowRsi((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem("mtt_rsi_enabled", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                title={`클릭하여 RSI(${rsiPeriod}) 패널 ${showRsi ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showRsi ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showRsi ? "text-amber-400 font-bold" : "text-gray-500 font-bold"}>RSI({rsiPeriod}):</span>
                <span
                  className="font-bold"
                  style={{
                    color: !showRsi
                      ? "#6b7280"
                      : activeDisplay.rsi >= 70
                      ? "#ef4444"
                      : activeDisplay.rsi <= 30
                      ? "#3b82f6"
                      : "#f59e0b",
                  }}
                >
                  {activeDisplay.rsi.toFixed(1)}
                </span>
              </button>
            )}

            {/* MACD */}
            {activeDisplay.macd && (
              <button
                type="button"
                onClick={() => setShowMacd((prev) => !prev)}
                title={`클릭하여 MACD 패널 ${showMacd ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showMacd ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showMacd ? "text-blue-400 font-bold" : "text-gray-500 font-bold"}>MACD:</span>
                <span className={showMacd ? "text-blue-400 font-bold" : "text-gray-500 font-bold"}>
                  {activeDisplay.macd.macd.toFixed(2)}
                </span>
                <span className={showMacd ? "text-orange-400 font-semibold" : "text-gray-500 font-semibold"}>
                  (Sig: {activeDisplay.macd.signal.toFixed(2)})
                </span>
                <span
                  className="font-bold"
                  style={{ color: showMacd ? activeDisplay.macd.color : "#6b7280" }}
                >
                  Hist: {activeDisplay.macd.histogram >= 0 ? `+${activeDisplay.macd.histogram.toFixed(2)}` : activeDisplay.macd.histogram.toFixed(2)}
                </span>
              </button>
            )}

            {/* Stochastic Slow */}
            {activeDisplay.stoch && (
              <button
                type="button"
                onClick={() => setShowStoc((prev) => !prev)}
                title={`클릭하여 Stochastic 패널 ${showStoc ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showStoc ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showStoc ? "text-sky-400 font-bold" : "text-gray-500 font-bold"}>Stoc:</span>
                <span className={showStoc ? "text-sky-400 font-bold" : "text-gray-500 font-bold"}>
                  단기 {activeDisplay.stoch.short.toFixed(1)}
                </span>
                <span className={showStoc ? "text-orange-400 font-semibold" : "text-gray-500 font-semibold"}>
                  (중기 {activeDisplay.stoch.mid.toFixed(1)})
                </span>
                <span className={showStoc ? "text-rose-400 font-semibold" : "text-gray-500 font-semibold"}>
                  (장기 {activeDisplay.stoch.long.toFixed(1)})
                </span>
              </button>
            )}

            {/* ATR_M */}
            {activeDisplay.atrM && (
              <button
                type="button"
                onClick={() => {
                  setShowAtrM((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem("mtt_atr_m_enabled", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                title={`클릭하여 ATR_M 패널 ${showAtrM ? "숨김" : "표시"}`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showAtrM ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className="font-bold" style={{ color: showAtrM ? activeDisplay.atrM.color : "#6b7280" }}>
                  ATR_M: {activeDisplay.atrM.value.toFixed(2)}배
                </span>
                <span className={`${showAtrM ? "text-gray-400" : "text-gray-600"} text-[10px] ml-0.5`}>
                  ({activeDisplay.atrM.label})
                </span>
              </button>
            )}

            {/* ADX & DMI (+DI / -DI) */}
            {activeDisplay.adx && (
              <button
                type="button"
                onClick={() => {
                  setShowAdx((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem("mtt_adx_enabled", JSON.stringify(next));
                    } catch {}
                    return next;
                  });
                }}
                title={`클릭하여 ADX/PDI/MDI 패널 ${showAdx ? "숨김" : "표시"} (3개 동시 토글)`}
                className={`inline-flex items-center gap-1 transition-opacity cursor-pointer rounded px-0.5 hover:bg-slate-800/60 ${
                  !showAdx ? "opacity-35 line-through" : "hover:opacity-80"
                }`}
              >
                <span className={showAdx ? "text-amber-400 font-bold" : "text-gray-500 font-bold"}>
                  ADX: {activeDisplay.adx.adx.toFixed(1)}
                </span>
                <span className={showAdx ? "text-emerald-400 font-semibold" : "text-gray-500 font-semibold"}>
                  (+DI: {activeDisplay.adx.pdi.toFixed(1)})
                </span>
                <span className={showAdx ? "text-rose-400 font-semibold" : "text-gray-500 font-semibold"}>
                  (-DI: {activeDisplay.adx.mdi.toFixed(1)})
                </span>
              </button>
            )}
          </>
        )}
        </div>
        <button
          type="button"
          onClick={toggleLegendExpanded}
          className="shrink-0 px-1.5 py-0.5 text-[10px] rounded bg-gray-800/90 hover:bg-gray-700 text-gray-300 hover:text-white border border-gray-700 flex items-center gap-1 transition-colors self-start mt-0.5 cursor-pointer select-none"
          title={isLegendExpanded ? "범례 한 줄로 접기" : "범례 전체 펼치기 (늘임)"}
        >
          <span>{isLegendExpanded ? "접기 ▲" : "더보기 ▼"}</span>
        </button>
      </div>
      <AvwapStartDatePopover
        isOpen={showStartDatePopover}
        onClose={handleCloseStartDatePopover}
        startDate={chartStartDate}
        minDate={chartData?.points?.[0]?.date ? (toChartTime(chartData.points[0].date) || chartData.points[0].date) : ""}
        maxDate={chartData?.points?.length ? (toChartTime(chartData.points[chartData.points.length - 1].date) || chartData.points[chartData.points.length - 1].date) : ""}
        onSelectDate={applyChartStartDate}
        onReset={handleResetStartDate}
      />
    </div>

      {/* ── 4. Main Chart Canvas Area ── */}
      <div className={`flex-1 relative overflow-hidden ${isLight ? "bg-gray-100" : "bg-gray-950"}`}>
        {isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-950/80 backdrop-blur-sm z-30 text-emerald-400 font-mono text-sm gap-2">
            <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            <span>AVWAP 차트 데이터를 로드하는 중...</span>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-950 z-30 text-rose-400 text-sm font-medium">
            <span>차트 데이터를 불러오는 데 실패했습니다. (종목코드 또는 백엔드 상태를 확인하세요)</span>
          </div>
        )}

        {isKojiroMode ? (
          <div className="w-full h-full overflow-y-auto custom-scrollbar p-2">
            <KojiroChart
              points={chartData?.points ?? []}
              chartType={chartType}
              priceScaleMode={priceScaleMode}
              symbolLabel={chartData?.name || symbol || market.toUpperCase()}
              interval={interval}
              showAmount={showAmount}
              amountUnit={chartData?.amount_unit}
              isEokUnit={isEokUnit}
              isMobile={isMobile}
              drawings={savedDrawings}
              activeDrawingTool={activeDrawingTool}
              drawingColor={drawingColor}
              selectedDrawingId={selectedDrawingId}
              draftDrawingPoints={draftDrawingPoints}
              editingNoteId={editingNoteId}
              latestAtr10={latestAtr10 ?? latestAtrMInfo?.atr14 ?? null}
              currentTarget={currentTarget}
              onSetActiveDrawingTool={setActiveDrawingTool}
              onSetDraftDrawingPoints={setDraftDrawingPoints}
              onSelectDrawing={setSelectedDrawingId}
              onCreateDrawing={handleCreateDrawingFromChart}
              onUpdateDrawingPoints={handleUpdateDrawingPointsFromChart}
              onSetEditingNoteId={setEditingNoteId}
              onToggleNoteCollapse={handleToggleNoteCollapse}
              onSaveNoteText={handleSaveNoteText}
              onDeleteDrawing={handleDeleteDrawing}
            />
          </div>
        ) : (
        <div
          ref={containerRef}
          className="w-full h-full overflow-y-auto custom-scrollbar flex flex-col relative"
        >
          {/* Vertical Guide Sync Line */}
          <div
            ref={verticalGuideRef}
            className="absolute top-0 bottom-0 w-[1px] bg-slate-400/80 pointer-events-none z-30 hidden"
            style={{ borderLeft: isLight ? "1px dashed rgba(100, 116, 139, 0.7)" : "1px dashed rgba(148, 163, 184, 0.7)" }}
          />

          {/* Panel 1: Drawdown / MDD */}
          {showMdd && (
            <div className={`w-full shrink-0 relative border-b ${panelBorderClass} ${panelBgClass}`}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => togglePanelBadge("mdd")}
                title={expandedPanels.mdd ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 px-2 py-0.5 rounded border backdrop-blur-sm shadow-sm cursor-pointer select-none ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-800" : "bg-gray-900/80 border-gray-800 text-gray-300"
                }`}
              >
                <span className={`text-[11px] font-bold ${isLight ? "text-gray-800" : "text-gray-300"}`}>
                  낙폭 ({ddPeriod === "52w" ? "52주" : ddPeriod === "3y" ? "3년" : "전기간"})
                </span>
                {expandedPanels.mdd && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`flex items-center gap-0.5 ml-1 p-0.5 rounded border ${isLight ? "bg-gray-100 border-gray-200" : "bg-gray-950 border-gray-800"}`}
                  >
                    <button
                      type="button"
                      onClick={() => setDdPeriod("52w")}
                      className={`px-1.5 py-0.5 text-[10px] font-medium rounded transition-colors ${
                        ddPeriod === "52w"
                          ? "bg-sky-600 text-white font-bold shadow-sm"
                          : "text-gray-400 hover:text-gray-200"
                      }`}
                    >
                      52주 (기본)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDdPeriod("3y")}
                      className={`px-1.5 py-0.5 text-[10px] font-medium rounded transition-colors ${
                        ddPeriod === "3y"
                          ? "bg-sky-600 text-white font-bold shadow-sm"
                          : "text-gray-400 hover:text-gray-200"
                      }`}
                    >
                      3년
                    </button>
                    <button
                      type="button"
                      onClick={() => setDdPeriod("all")}
                      className={`px-1.5 py-0.5 text-[10px] font-medium rounded transition-colors ${
                        ddPeriod === "all"
                          ? "bg-sky-600 text-white font-bold shadow-sm"
                          : "text-gray-400 hover:text-gray-200"
                      }`}
                    >
                      전기간
                    </button>
                  </div>
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.mdd ? "▾" : "▸"}</span>
              </div>
              <div data-chart-id="mdd" className="w-full" />
            </div>
          )}

          {/* Panel 1.5: Mansfield RS vs Benchmark Index (Stocks/ETFs only) */}
          {isAssetSymbol && showMansfield && (
            <div className={`w-full shrink-0 relative border-b ${panelBorderClass} ${panelBgClass}`}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => togglePanelBadge("mansfield")}
                title={expandedPanels.mansfield ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex flex-wrap items-center gap-2 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer select-none ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/70 border-gray-800 text-gray-300"
                }`}
              >
                <span className="text-blue-400">Mansfield RS</span>
                {expandedPanels.mansfield && (
                  !isUsAsset ? (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center bg-gray-800/80 rounded p-0.5 border border-gray-700/70"
                    >
                      {KR_BENCHMARK_OPTIONS.map((bm) => (
                        <button
                          key={bm.id}
                          type="button"
                          onClick={() => setKrBenchmarkChoice(bm.id)}
                          className={`px-1.5 py-0.5 text-[10px] font-bold rounded transition-colors ${
                            krBenchmarkChoice === bm.id
                              ? "bg-blue-600 text-white shadow-sm"
                              : "text-gray-400 hover:text-gray-200"
                          }`}
                        >
                          {bm.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                      isLight ? "bg-gray-100 text-gray-700 border border-gray-300" : "bg-gray-800 text-gray-300 border border-gray-700"
                    }`}>
                      S&amp;P500
                    </span>
                  )
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.mansfield ? "▾" : "▸"}</span>
              </div>
              <div data-chart-id="mansfield" className="w-full" />
            </div>
          )}

          {/* Panel 2: Main Candlestick & AVWAP */}
          <div className={`w-full shrink-0 relative border-b ${panelBorderClass} ${panelBgClass}`}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => togglePanelBadge("main")}
              title={expandedPanels.main ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
              className={`absolute top-2 left-3 z-10 flex items-center gap-2 text-xs font-bold px-2 py-0.5 rounded border backdrop-blur-sm cursor-pointer select-none ${
                isLight ? "bg-white/90 border-gray-300 text-gray-800 shadow-sm" : "bg-gray-900/70 border-gray-700/80 text-gray-300"
              }`}
            >
              {chartData?.name && (isStockMode || chartData.market === "ETF" || chartData.market === "US_ETF") ? (
                <StockNameLink
                  name={chartData.name}
                  type={
                    chartData.market === "US_ETF" || (searchCountry === "us" && searchType === "etf")
                      ? "us_etf"
                      : chartData.market === "ETF" || searchType === "etf"
                      ? "etf"
                      : "stock"
                  }
                  className={`${isLight ? "text-gray-900 hover:text-blue-600" : "text-white hover:text-blue-400"} uppercase hover:underline transition-colors inline-flex items-center gap-1 cursor-pointer`}
                  title={`${chartData.name} Screener 차트 열기 (새 창)`}
                >
                  <span>{chartData.name}</span>
                  <span className={`text-[10px] ${isLight ? "text-gray-500" : "text-gray-400"}`}>↗</span>
                </StockNameLink>
              ) : (
                <span className={`${isLight ? "text-gray-900" : "text-white"} uppercase`}>
                  {chartData?.name || (symbol ? symbol : market)}
                </span>
              )}
              {expandedPanels.main && (
                <>
                  <span className={isLight ? "text-blue-600" : "text-blue-400"}>{interval}</span>
                  <span className={`${isLight ? "text-purple-600" : "text-purple-400"} font-mono text-[11px]`}>[{priceScaleMode.toUpperCase()}]</span>
                  <span className={`${isLight ? "text-emerald-700" : "text-emerald-400"} font-bold text-[11px]`}>
                    {chartType === "hlc" ? "HLC (오닐)" : "Candle"}
                  </span>
                  <span className={isLight ? "text-gray-400" : "text-gray-500"}>|</span>
                  <span className={isLight ? "text-gray-600" : "text-gray-400"}>AVWAP & MAs</span>
                </>
              )}
              <span className="text-[9px] opacity-60">{expandedPanels.main ? "▾" : "▸"}</span>
            </div>

            {/* Picker Mode Guide Badge */}
            {isPickerMode && (
              <div className="absolute top-2 right-4 z-20 flex items-center gap-2 bg-emerald-950/90 text-emerald-300 border border-emerald-500/80 px-3 py-1 rounded-lg text-xs font-bold shadow-lg animate-pulse backdrop-blur-md">
                <span>🎯 앵커로 설정할 캔들을 클릭하세요 (또는 Shift+클릭)</span>
                <button
                  type="button"
                  onClick={() => setIsPickerMode(false)}
                  className="ml-1 text-emerald-400 hover:text-white px-1.5 py-0.5 rounded bg-emerald-900/60 text-[10px]"
                >
                  ESC 취소
                </button>
              </div>
            )}

            {/* Drawing Mode Guide Badge */}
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
                  onClick={() => setActiveDrawingTool(null)}
                  className="ml-1 text-sky-300 hover:text-white px-1.5 py-0.5 rounded bg-sky-900/60 text-[10px]"
                >
                  ESC 취소
                </button>
              </div>
            )}

            <AvwapNoteOverlays
              notes={savedDrawings.filter((d) => d.drawing_type === "note")}
              positions={notePositions}
              editingNoteId={editingNoteId}
              onSetEditingNoteId={setEditingNoteId}
              onToggleCollapse={handleToggleNoteCollapse}
              onSaveText={handleSaveNoteText}
              onDelete={handleDeleteDrawing}
            />

            <div
              data-chart-id="main"
              className={`w-full ${isPickerMode || activeDrawingTool ? "cursor-crosshair" : ""}`}
            />
          </div>

          {/* Panel HP: HP Deviation (이탈도) */}
          {showHp && (
            <div className={`w-full shrink-0 relative border-b ${panelBorderClass} ${panelBgClass}`}>
              <button
                type="button"
                onClick={() => togglePanelBadge("hp_dev")}
                title={expandedPanels.hp_dev ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                }`}
              >
                <span className="text-pink-400 font-bold">HP 이탈도</span>
                {expandedPanels.hp_dev && (
                  <span className="text-gray-400 font-mono text-[10px]">(100 = 추세 일치, &gt;100 상회, &lt;100 하회)</span>
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.hp_dev ? "▾" : "▸"}</span>
              </button>
              <div data-chart-id="hp_dev" className="w-full" />
            </div>
          )}

          {/* Panel 3: Volume & VIX Fix */}
          {(showVolume || showVixFix) && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showAmount || showRsi || showMacd || showStoc || showAtrM || showAdx ? `border-b ${panelBorderClass}` : ""}`}>
              <div className="absolute top-1.5 left-3 z-10 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => togglePanelBadge("volume")}
                  title={expandedPanels.volume ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                  className={`flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                    isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                  }`}
                >
                  <span>
                    {expandedPanels.volume
                      ? showVolume && showVixFix
                        ? `거래량 (${volRatioMode ? "MA=100" : "막대"}) & VIX Fix (초록 점선)`
                        : showVolume
                        ? `거래량 (${volRatioMode ? "MA=100" : "막대"})`
                        : "VIX Fix (초록 점선)"
                      : showVolume && showVixFix
                      ? "거래량·VIX"
                      : showVolume
                      ? "거래량"
                      : "VIX Fix"}
                  </span>
                  {expandedPanels.volume && market.toLowerCase() === "sox" && !symbol && showVolume && (
                    <span className="text-[10px] font-normal text-sky-300 bg-sky-950/70 px-1.5 py-0.5 rounded border border-sky-800/60 font-mono">
                      [프록시: SOXX ETF 거래량]
                    </span>
                  )}
                  <span className="text-[9px] opacity-60">{expandedPanels.volume ? "▾" : "▸"}</span>
                </button>
                {showVolume && (
                  <button
                    type="button"
                    onClick={toggleVolRatioMode}
                    title="클릭하여 거래량 표시 방식 전환 (MA=100 비율 / 절대값)"
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border cursor-pointer transition-all ${
                      volRatioMode
                        ? isLight
                          ? "bg-blue-50 border-blue-400 text-blue-700"
                          : "bg-blue-500/20 border-blue-500/40 text-blue-300"
                        : isLight
                        ? "bg-white/90 border-gray-300 text-gray-500 hover:text-gray-800"
                        : "bg-gray-900/60 border-gray-700 text-gray-400 hover:text-gray-200"
                    }`}
                  >
                    {volRatioMode ? "비율" : "절대"}
                  </button>
                )}
              </div>
              <div data-chart-id="volume" className="w-full" />
            </div>
          )}

          {/* Panel 4: Trading Amount (거래대금) & SMA50 */}
          {showAmount && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showRsi || showMacd || showStoc || showAtrM || showAdx ? `border-b ${panelBorderClass}` : ""}`}>
              <div className="absolute top-1.5 left-3 z-10 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => togglePanelBadge("amount")}
                  title={expandedPanels.amount ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                  className={`flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                    isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                  }`}
                >
                  <span>{amtRatioMode ? "거래대금 (MA=100)" : `거래대금 (${chartData?.amount_unit || "조원"})`}</span>
                  {expandedPanels.amount && (
                    <>
                      {market.toLowerCase() === "sox" && !symbol ? (
                        <span className="text-[10px] font-normal text-sky-300 bg-sky-950/70 px-1.5 py-0.5 rounded border border-sky-800/60 font-mono">
                          [프록시: SOXX ETF 거래대금]
                        </span>
                      ) : Boolean(
                        chartData?.amount_unit === "조$" ||
                        (!symbol && ["sp500", "nasdaq100", "dow", "dow30"].includes(market.toLowerCase()))
                      ) && (
                        <span className="text-[10px] font-normal text-amber-300 bg-amber-950/70 px-1.5 py-0.5 rounded border border-amber-800/60 font-mono">
                          [추정식: 종가(Close) × 거래량(Volume)]
                        </span>
                      )}
                      {!amtRatioMode && <span>& SMA (주황 실선)</span>}
                    </>
                  )}
                  <span className="text-[9px] opacity-60">{expandedPanels.amount ? "▾" : "▸"}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleAmtRatioMode}
                  title="클릭하여 거래대금 표시 방식 전환 (MA=100 비율 / 절대값)"
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border cursor-pointer transition-all ${
                    amtRatioMode
                      ? isLight
                        ? "bg-amber-50 border-amber-400 text-amber-700"
                        : "bg-amber-500/20 border-amber-500/40 text-amber-300"
                      : isLight
                      ? "bg-white/90 border-gray-300 text-gray-500 hover:text-gray-800"
                      : "bg-gray-900/60 border-gray-700 text-gray-400 hover:text-gray-200"
                  }`}
                >
                  {amtRatioMode ? "비율" : "절대"}
                </button>
              </div>
              <div data-chart-id="amount" className="w-full" />
            </div>
          )}

          {/* Panel: RSI (Relative Strength Index) */}
          {showRsi && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showMacd || showStoc || showAtrM || showAdx ? `border-b ${panelBorderClass}` : ""}`}>
              <button
                type="button"
                onClick={() => togglePanelBadge("rsi")}
                title={expandedPanels.rsi ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                }`}
              >
                <span className="text-amber-400 font-bold">RSI ({rsiPeriod})</span>
                {expandedPanels.rsi && (
                  <span className="text-gray-400 text-[10px] font-mono">
                    (70: 과매수, 30: 과매도, 50: 중심선)
                  </span>
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.rsi ? "▾" : "▸"}</span>
              </button>
              <div data-chart-id="rsi" className="w-full" />
            </div>
          )}

          {/* Panel 5: MACD (12, 26, 9) */}
          {showMacd && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showStoc || showAtrM || showAdx ? `border-b ${panelBorderClass}` : ""}`}>
              <button
                type="button"
                onClick={() => togglePanelBadge("macd")}
                title={expandedPanels.macd ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                }`}
              >
                <span className="text-blue-400 font-bold">MACD (12, 26, 9)</span>
                {expandedPanels.macd && (
                  <span className="text-gray-400 text-[10px] font-mono">
                    (파랑: MACD, 주황 점선: Signal, 막대: Hist)
                  </span>
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.macd ? "▾" : "▸"}</span>
              </button>
              <div data-chart-id="macd" className="w-full" />
            </div>
          )}

          {/* Panel 6: Stochastic Slow (5,3,3 / 10,6,6 / 20,12,12) */}
          {showStoc && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showAtrM ? `border-b ${panelBorderClass}` : ""}`}>
              <button
                type="button"
                onClick={() => togglePanelBadge("stoch")}
                title={expandedPanels.stoch ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                }`}
              >
                <span className="text-cyan-400 font-bold">Stochastic Slow</span>
                {expandedPanels.stoch && (
                  <span className="text-gray-400 text-[10px] font-mono">
                    (하늘: 5,3,3 / 주황: 10,6,6 / 로즈점선: 20,12,12)
                  </span>
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.stoch ? "▾" : "▸"}</span>
              </button>
              <div data-chart-id="stoch" className="w-full" />
            </div>
          )}

          {/* Panel 7: ATR% Multiple from 50MA (ATR_M) */}
          {showAtrM && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showAdx ? `border-b ${panelBorderClass}` : ""}`}>
              <button
                type="button"
                onClick={() => togglePanelBadge("atr_m")}
                title={expandedPanels.atr_m ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                }`}
              >
                <span className="text-purple-400 font-bold">ATR_M (from 50MA)</span>
                {expandedPanels.atr_m && (
                  <span className="text-gray-400 text-[10px] font-mono">
                    (7배: 과열/분할익절, 10배: 극단과열/강력익절)
                  </span>
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.atr_m ? "▾" : "▸"}</span>
              </button>
              <div data-chart-id="atr_m" className="w-full" />
            </div>
          )}

          {/* Panel 8: ADX & DMI (ADX / +DI / -DI) */}
          {showAdx && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showMacro ? `border-b ${panelBorderClass}` : ""}`}>
              <button
                type="button"
                onClick={() => togglePanelBadge("adx")}
                title={expandedPanels.adx ? "클릭하여 접기" : "클릭하여 상세 펼치기"}
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border cursor-pointer ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                }`}
              >
                <span className="text-amber-400 font-bold">ADX & DMI (14)</span>
                {expandedPanels.adx && (
                  <span className="text-gray-400 text-[10px] font-mono">
                    (노랑: ADX 추세강도, 초록: +DI 상승방향성, 빨강: -DI 하락방향성 / 20·25선)
                  </span>
                )}
                <span className="text-[9px] opacity-60">{expandedPanels.adx ? "▾" : "▸"}</span>
              </button>
              <div data-chart-id="adx" className="w-full" />
            </div>
          )}

          {/* Panel: T2108 (US: stockbee_mm_us.db, KR: stockbee_mm.db 전체) */}
          {hasT2108 && showT2108 && (
            <div className={`w-full shrink-0 relative ${panelBgClass} ${showMacro ? `border-b ${panelBorderClass}` : ""}`}>
              <div
                className={`absolute top-1.5 left-3 z-10 flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/60 border-gray-800 text-gray-400"
                }`}
              >
                <span className="text-cyan-400 font-bold">
                  T2108 ({t2108SourceMarket === "us" ? "미국" : "한국전체"} 40MA %)
                </span>
                {latestT2108 !== null && (
                  <span className="font-mono text-[10px] text-cyan-300">{latestT2108.toFixed(2)}%</span>
                )}
              </div>
              <div data-chart-id="t2108" className="w-full" />
            </div>
          )}

          {/* Panel 9: Macro (macro.db C-only LineSeries) */}
          {showMacro && (
            <div className={`w-full shrink-0 relative ${panelBgClass}`}>
              <div
                className={`absolute top-1.5 left-3 z-10 flex flex-wrap items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded border ${
                  isLight ? "bg-white/90 border-gray-300 text-gray-700 shadow-sm" : "bg-gray-900/70 border-gray-800 text-gray-300"
                }`}
              >
                {selectedMacroDefs.map((ind) => {
                  const pts = macroAlignedMap.get(ind.id);
                  const latest = pts && pts.length > 0 ? pts[pts.length - 1].value : undefined;
                  return (
                    <button
                      key={ind.id}
                      type="button"
                      onClick={() => toggleMacroId(ind.id)}
                      title={`${ind.label} 제거`}
                      style={{ color: ind.color }}
                      className="inline-flex items-center gap-1 hover:opacity-80 cursor-pointer"
                    >
                      <span>{ind.label}</span>
                      {latest !== undefined && (
                        <span className="font-mono text-[10px]">{ind.raw(latest)}</span>
                      )}
                      <span className="text-[9px] opacity-60">✕</span>
                    </button>
                  );
                })}
              </div>
              <div data-chart-id="macro" className="w-full" />
            </div>
          )}
        </div>
        )}
      </div>
        </div>
      </div>

      {/* ── Right Watchlist Sidebar / Drawer (PC inline collapsible + Mobile slide-over) ── */}
      {!isSecondaryPane && isWatchlistOpen && watchGroups && watchGroups.length > 0 && activeWatchGroup && (
        <>
          {/* Mobile backdrop */}
          <div
            data-testid="avwap-watchlist-backdrop"
            onClick={toggleWatchlistOpen}
            className="md:hidden fixed inset-0 bg-black/60 z-40"
          />
          <aside
            data-testid="avwap-watchlist-panel"
            aria-label="관심종목 목록"
            className="fixed md:static top-0 right-0 bottom-0 z-50 md:z-auto w-60 md:w-56 shrink-0 bg-gray-900 border-l border-gray-800 flex flex-col min-h-0 shadow-2xl md:shadow-none pt-14 md:pt-0"
          >
            {/* Header */}
            <div className="px-2.5 py-2 border-b border-gray-800 flex items-center justify-between gap-1.5 shrink-0">
              <span className="text-xs font-bold text-gray-100">관심종목</span>
              <div className="flex items-center gap-1">
                <div className="inline-flex items-center rounded border border-gray-700 overflow-hidden">
                  <button
                    type="button"
                    data-testid="avwap-watchlist-prev"
                    onClick={() => handleStepWatchItem(-1)}
                    title="이전 종목"
                    className="px-1.5 py-0.5 text-[10px] bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white transition-colors"
                  >
                    ◀
                  </button>
                  <button
                    type="button"
                    data-testid="avwap-watchlist-next"
                    onClick={() => handleStepWatchItem(1)}
                    title="다음 종목"
                    className="px-1.5 py-0.5 text-[10px] bg-gray-800 hover:bg-gray-700 text-gray-300 hover:text-white border-l border-gray-700 transition-colors"
                  >
                    ▶
                  </button>
                </div>
                <button
                  type="button"
                  onClick={toggleWatchlistOpen}
                  aria-label="관심종목 패널 닫기"
                  title="닫기"
                  className="p-1 rounded text-gray-400 hover:text-white hover:bg-gray-800 text-xs leading-none"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Group Selector */}
            <div className="p-2 border-b border-gray-800 shrink-0">
              <select
                aria-label="관심종목 그룹 선택"
                data-testid="avwap-watchlist-group-select"
                value={activeWatchGroup.id}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setSelectedWatchGroupId(id);
                  try {
                    localStorage.setItem("mtt_avwap_watch_group", String(id));
                  } catch {}
                }}
                className="w-full bg-gray-800 text-gray-100 border border-gray-700 rounded-md px-2 py-1 text-[11px] font-bold focus:outline-none focus:border-cyan-500"
              >
                {watchGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.items.length})
                  </option>
                ))}
              </select>
            </div>

            {/* Vertical Stock List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar divide-y divide-gray-800/60">
              {activeWatchGroup.items.map((item) => {
                const isActive =
                  !!symbol && item.code.toUpperCase() === symbol.toUpperCase();
                const targetM = item.country === "us" ? "nasdaq100" : "kospi";
                return (
                  <button
                    key={`${activeWatchGroup.id}-${item.code}`}
                    type="button"
                    disabled={!item.supported}
                    onClick={() => {
                      handleSelectWatchItem(item);
                      if (window.innerWidth < 768) {
                        setIsWatchlistOpen(false);
                      }
                    }}
                    onMouseEnter={() => {
                      if (item.supported) prefetchSoon(targetM, item.code);
                    }}
                    onMouseLeave={cancelPrefetch}
                    title={
                      !item.supported
                        ? `${item.name} (${item.code}) — 로컬 ${item.country.toUpperCase()} 시세 DB 미보유`
                        : `${item.name} (${item.code}) · ${item.country.toUpperCase()}`
                    }
                    className={`w-full text-left px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] transition-colors ${
                      !item.supported
                        ? "text-gray-600 cursor-not-allowed opacity-60"
                        : isActive
                        ? "bg-cyan-950/70 text-cyan-200 border-l-2 border-cyan-400 font-bold"
                        : "text-gray-200 hover:bg-gray-800/70 hover:text-white"
                    }`}
                  >
                    <div className="min-w-0 flex flex-col">
                      <span className={`truncate ${!item.supported ? "line-through" : ""}`}>
                        {item.name}
                      </span>
                      <span className="text-[10px] font-mono text-gray-500">
                        {item.code}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${
                        !item.supported
                          ? "bg-gray-800 text-gray-500"
                          : item.country === "us"
                          ? "bg-indigo-950/80 text-indigo-300 border border-indigo-800/60"
                          : "bg-emerald-950/80 text-emerald-300 border border-emerald-800/60"
                      }`}
                    >
                      {!item.supported ? "미보유" : item.country}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>
        </>
      )}
      </div>
    </div>
  );
}

const MemoizedAvwapChart = React.memo(AvwapChart);

export default AvwapChart;

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { useStockReturnsMeta, useStockReturnsTop } from "@/hooks/useStockReturns";
import type { HeatmapPeriod, StockHeatmapItem } from "@/lib/api";
import {
  LeaderboardPanel,
  LeaderboardRow,
  WicsIndexOverlayChart,
  WicsIndexOverlayChartHandle,
  YFitMode,
} from "./WicsIndexOverlayChart";
import { AvwapStartDatePopover } from "./AvwapStartDatePopover";
import { StockDetailModal } from "@/app/heatmap/_components/StockDetailModal";
import { getStreamlitSearchUrl } from "@/lib/streamlitUrl";

type Tf = "D" | "W" | "M";
type ChartType = "line" | "candle";
type MarketFilter = "ALL" | "KOSPI" | "KOSDAQ";
type CategoryKind = "all" | "sector" | "industry" | "theme" | "theme2";

const PERIOD_OPTIONS: Array<{ id: Exclude<HeatmapPeriod, "CUSTOM">; label: string }> = [
  { id: "5D", label: "5일" },
  { id: "1M", label: "1M" },
  { id: "3M", label: "3M" },
  { id: "6M", label: "6M" },
  { id: "12M", label: "12M" },
];

const MARKET_OPTIONS: Array<{ id: MarketFilter; label: string }> = [
  { id: "ALL", label: "전체" },
  { id: "KOSPI", label: "KOSPI" },
  { id: "KOSDAQ", label: "KOSDAQ" },
];

const CATEGORY_OPTIONS: Array<{ id: CategoryKind; label: string }> = [
  { id: "all", label: "전체" },
  { id: "sector", label: "섹터" },
  { id: "industry", label: "업종" },
  { id: "theme", label: "테마" },
  { id: "theme2", label: "테마2" },
];

const MARCAP_PRESETS: Array<{ label: string; min: number | null; max: number | null }> = [
  { label: "전체", min: null, max: null },
  { label: "1000억+", min: 1000, max: null },
  { label: "3000억+", min: 3000, max: null },
  { label: "5000억+", min: 5000, max: null },
  { label: "1조+", min: 10000, max: null },
  { label: "5조+", min: 50000, max: null },
];

const LIMIT_OPTIONS = [20, 50, 100] as const;

function ToggleGroup<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string; title?: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          title={o.title}
          onClick={() => onChange(o.id)}
          className={clsx(
            "px-2.5 py-1 text-xs font-bold rounded-md transition-all whitespace-nowrap",
            value === o.id ? "bg-gray-700 text-white shadow-sm" : "text-gray-500 hover:text-gray-300"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const StockReturnExplorer: React.FC = () => {
  const chartRef = useRef<WicsIndexOverlayChartHandle>(null);

  // Filter states
  const [period, setPeriod] = useState<HeatmapPeriod>("1M");
  const [customStartDate, setCustomStartDate] = useState<string | null>(null);
  const [showStartDatePopover, setShowStartDatePopover] = useState(false);
  const [market, setMarket] = useState<MarketFilter>("ALL");
  const [categoryKind, setCategoryKind] = useState<CategoryKind>("all");
  const [categoryValue, setCategoryValue] = useState<string>("");
  const [categorySearch, setCategorySearch] = useState<string>("");
  const [marcapMin, setMarcapMin] = useState<number | null>(null);
  const [marcapMax, setMarcapMax] = useState<number | null>(null);
  const [minInput, setMinInput] = useState("");
  const [maxInput, setMaxInput] = useState("");
  const [limit, setLimit] = useState<number>(50);

  // Chart display states (mirroring WicsIndexExplorer)
  const [tf, setTf] = useState<Tf>("D");
  const [chartType, setChartType] = useState<ChartType>("line");
  const [topN, setTopN] = useState<number>(5);
  const [showLegend, setShowLegend] = useState(true);
  const [logY, setLogY] = useState(false);
  const [yFitMode, setYFitMode] = useState<YFitMode>("focus");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [board, setBoard] = useState<LeaderboardRow[]>([]);
  const [detailLabel, setDetailLabel] = useState<string | null>(null);
  const [chartHeight, setChartHeight] = useState(500);

  useEffect(() => {
    const update = () => setChartHeight(Math.max(400, window.innerHeight - 295));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const { data: meta } = useStockReturnsMeta();

  const categoryItems = useMemo(() => {
    if (!meta || categoryKind === "all") return [];
    const list =
      categoryKind === "sector"
        ? meta.sectors
        : categoryKind === "industry"
          ? meta.industries
          : categoryKind === "theme"
            ? meta.themes
            : meta.themes2;
    const q = categorySearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => item.toLowerCase().includes(q));
  }, [meta, categoryKind, categorySearch]);

  const queryParams = useMemo(
    () => ({
      period: customStartDate ? ("CUSTOM" as const) : period,
      tf,
      limit,
      market,
      sector: categoryKind === "sector" && categoryValue ? categoryValue : undefined,
      industry: categoryKind === "industry" && categoryValue ? categoryValue : undefined,
      theme: categoryKind === "theme" && categoryValue ? categoryValue : undefined,
      theme2: categoryKind === "theme2" && categoryValue ? categoryValue : undefined,
      marcapMin,
      marcapMax,
      startDate: customStartDate ?? undefined,
      endDate: customStartDate ? (meta?.max_date ?? undefined) : undefined,
    }),
    [
      customStartDate,
      period,
      tf,
      limit,
      market,
      categoryKind,
      categoryValue,
      marcapMin,
      marcapMax,
      meta?.max_date,
    ]
  );

  const { data, isLoading, error, isFetching } = useStockReturnsTop(queryParams);

  const onToggleSelect = useCallback((label: string, multi: boolean) => {
    setSelected((prev) => {
      if (!multi) {
        if (prev.size === 1 && prev.has(label)) return new Set();
        return new Set([label]);
      }
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }, []);

  const handleCategoryKindChange = (next: CategoryKind) => {
    setCategoryKind(next);
    setCategoryValue("");
    setCategorySearch("");
    setSelected(new Set());
  };

  const handleApplyCustomMarcap = () => {
    const mn = minInput.trim() === "" ? null : Number(minInput);
    const mx = maxInput.trim() === "" ? null : Number(maxInput);
    setMarcapMin(mn !== null && Number.isFinite(mn) && mn >= 0 ? mn : null);
    setMarcapMax(mx !== null && Number.isFinite(mx) && mx > 0 ? mx : null);
  };

  const detailStock: StockHeatmapItem | null = useMemo(() => {
    if (!detailLabel || !data?.stock_meta) return null;
    const item = data.stock_meta[detailLabel];
    if (!item) return null;
    return {
      code: item.code,
      name: item.name,
      market: item.market,
      marcap: item.marcap,
      ret: item.period_return ?? null,
      rs: item.rs ?? null,
      weight: 0,
    };
  }, [detailLabel, data?.stock_meta]);

  const detailGroupName = useMemo(() => {
    if (!detailLabel || !data?.stock_meta) return null;
    const item = data.stock_meta[detailLabel];
    if (!item) return null;
    return [item.sector, item.industry].filter(Boolean).join(" · ") || null;
  }, [detailLabel, data?.stock_meta]);

  const stockSeriesCount = useMemo(() => {
    if (!data?.sectors) return 0;
    return data.sectors.filter((s) => s.WICS !== "KOSPI" && s.WICS !== "KOSDAQ").length;
  }, [data?.sectors]);

  const streamlitTarget = useMemo(() => {
    const orderedLabels = (
      board.length > 0
        ? board.map((r) => r.wics)
        : (data?.sectors ?? []).map((s) => s.WICS)
    ).filter((label) => label !== "KOSPI" && label !== "KOSDAQ");

    const selectedStocks = orderedLabels.filter((label) => selected.has(label));
    let targetLabels: string[];
    let modeLabel: string;

    if (selectedStocks.length > 0) {
      targetLabels = selectedStocks;
      modeLabel = "선택";
    } else if (topN > 0) {
      targetLabels = orderedLabels.slice(0, topN);
      modeLabel = `Top${topN}`;
    } else {
      targetLabels = orderedLabels;
      modeLabel = "전체";
    }

    const names = targetLabels.map((label) => data?.stock_meta?.[label]?.name ?? label);
    return {
      url: names.length > 0 ? getStreamlitSearchUrl(names.join(","), "stock") : "",
      count: names.length,
      modeLabel,
    };
  }, [board, data?.sectors, data?.stock_meta, selected, topN]);

  return (
    <div className="flex flex-col h-full min-h-0 gap-2.5 p-3 md:p-4 overflow-hidden">
      {/* Row 1: Stock Universe Filters (Heatmap style) */}
      <div className="flex flex-wrap items-center gap-2 bg-gray-900/60 border border-gray-800 rounded-xl px-3 py-2.5">
        {/* 기간 */}
        <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800">
          {PERIOD_OPTIONS.map((p) => {
            const active = !customStartDate && period === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setCustomStartDate(null);
                  setPeriod(p.id);
                }}
                className={clsx(
                  "px-2.5 py-1 text-xs font-bold rounded-md transition-all",
                  active ? "bg-sky-600 text-white shadow-sm" : "text-gray-500 hover:text-gray-300"
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* 시작일 지정 팝오버 */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowStartDatePopover((v) => !v)}
            className={clsx(
              "px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all",
              customStartDate
                ? "bg-emerald-700/80 text-white border-emerald-500"
                : "bg-black/30 text-gray-400 border-gray-800 hover:text-gray-200"
            )}
            title="기간 시작일 직접 지정 또는 차트 더블클릭"
          >
            {customStartDate ? `📅 ${customStartDate}` : "📅 기간지정"}
          </button>
          <AvwapStartDatePopover
            isOpen={showStartDatePopover}
            onClose={() => setShowStartDatePopover(false)}
            startDate={customStartDate ?? data?.effective_start_date ?? meta?.min_date ?? ""}
            minDate={meta?.min_date ?? ""}
            maxDate={meta?.max_date ?? ""}
            onSelectDate={(d) => {
              setCustomStartDate(d);
              setPeriod("CUSTOM");
              setShowStartDatePopover(false);
            }}
            onReset={() => {
              setCustomStartDate(null);
              setPeriod("1M");
              setShowStartDatePopover(false);
            }}
          />
        </div>

        {/* 시장 (KOSPI / KOSDAQ) */}
        <ToggleGroup
          value={market}
          onChange={(next) => {
            setMarket(next);
            setSelected(new Set());
          }}
          options={MARKET_OPTIONS}
        />

        {/* 분류 필터 (섹터 / 업종 / 테마 / 테마2) */}
        <ToggleGroup
          value={categoryKind}
          onChange={handleCategoryKindChange}
          options={CATEGORY_OPTIONS}
        />

        {categoryKind !== "all" && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
              placeholder="검색..."
              aria-label="분류 검색"
              className="w-24 px-2 py-1 text-xs rounded-md bg-black/40 border border-gray-700 text-gray-200 placeholder-gray-500 focus:outline-none focus:border-sky-500"
            />
            <select
              aria-label="세부 분류 선택"
              value={categoryValue}
              onChange={(e) => {
                setCategoryValue(e.target.value);
                setSelected(new Set());
              }}
              className="max-w-[200px] px-2 py-1 text-xs rounded-md bg-black/40 border border-gray-700 text-gray-200 focus:outline-none focus:border-sky-500"
            >
              <option value="">전체 ({categoryItems.length})</option>
              {categoryItems.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* 시가총액 필터 */}
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[11px] font-semibold text-gray-500 mr-0.5">시총</span>
          <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800">
            {MARCAP_PRESETS.map((preset) => {
              const active = marcapMin === preset.min && marcapMax === preset.max;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setMarcapMin(preset.min);
                    setMarcapMax(preset.max);
                    setMinInput(preset.min != null ? String(preset.min) : "");
                    setMaxInput(preset.max != null ? String(preset.max) : "");
                  }}
                  className={clsx(
                    "px-2 py-1 text-xs font-bold rounded-md transition-all whitespace-nowrap",
                    active ? "bg-sky-600 text-white shadow-sm" : "text-gray-500 hover:text-gray-300"
                  )}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          <input
            type="number"
            min={0}
            value={minInput}
            onChange={(e) => setMinInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleApplyCustomMarcap()}
            placeholder="최소(억)"
            aria-label="시가총액 최소(억원)"
            className="w-20 px-2 py-1 text-xs rounded-md bg-black/40 border border-gray-800 text-gray-200 placeholder-gray-600 focus:outline-none focus:border-sky-500"
          />
          <span className="text-xs text-gray-600">~</span>
          <input
            type="number"
            min={0}
            value={maxInput}
            onChange={(e) => setMaxInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleApplyCustomMarcap()}
            placeholder="최대(억)"
            aria-label="시가총액 최대(억원)"
            className="w-20 px-2 py-1 text-xs rounded-md bg-black/40 border border-gray-800 text-gray-200 placeholder-gray-600 focus:outline-none focus:border-sky-500"
          />
          <button
            type="button"
            onClick={handleApplyCustomMarcap}
            className="px-2 py-1 text-xs font-bold rounded-md bg-gray-800 hover:bg-gray-700 text-gray-300 border border-gray-700"
          >
            적용
          </button>
        </div>

        {/* 상위 N개 */}
        <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800 ml-auto">
          {LIMIT_OPTIONS.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setLimit(n)}
              className={clsx(
                "px-2 py-1 text-xs font-bold rounded-md transition-all",
                limit === n ? "bg-gray-700 text-white shadow-sm" : "text-gray-500 hover:text-gray-300"
              )}
            >
              상위{n}
            </button>
          ))}
        </div>
      </div>

      {/* Row 2: Chart Controls (identical to WicsIndexExplorer) */}
      <div className="flex flex-wrap items-center gap-2 bg-gray-900/60 border border-gray-800 rounded-xl px-3 py-2">
        <ToggleGroup
          value={tf}
          onChange={setTf}
          options={[
            { id: "D", label: "일" },
            { id: "W", label: "주" },
            { id: "M", label: "월" },
          ]}
        />
        <ToggleGroup
          value={chartType}
          onChange={setChartType}
          options={[
            { id: "line", label: "라인" },
            { id: "candle", label: "강조" },
          ]}
        />
        <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800">
          {([5, 10, 20, 50, 0] as const).map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setTopN(n)}
              className={clsx(
                "px-2.5 py-1 text-xs font-bold rounded-md transition-all",
                topN === n ? "bg-gray-700 text-white shadow-sm" : "text-gray-500 hover:text-gray-300"
              )}
            >
              {n === 0 ? "전체" : `Top${n}`}
            </button>
          ))}
        </div>
        <ToggleGroup
          value={yFitMode}
          onChange={setYFitMode}
          options={[
            { id: "focus", label: "강조맞춤", title: "TopN ∪ 선택만 Y 맞춤" },
            { id: "selected", label: "선택맞춤", title: "선택한 종목만 Y 맞춤" },
            { id: "mid", label: "중위권", title: "상위 제외 후 Y 맞춤" },
            { id: "all", label: "전체맞춤", title: "전 종목 Y 맞춤" },
          ]}
        />
        <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800">
          <button
            type="button"
            title="Y 확대"
            onClick={() => chartRef.current?.zoomY(0.8)}
            className="px-2 py-1 text-xs font-bold rounded-md text-gray-400 hover:text-white hover:bg-gray-700"
          >
            Y+
          </button>
          <button
            type="button"
            title="Y 축소"
            onClick={() => chartRef.current?.zoomY(1.25)}
            className="px-2 py-1 text-xs font-bold rounded-md text-gray-400 hover:text-white hover:bg-gray-700"
          >
            Y−
          </button>
          <button
            type="button"
            title="현재 모드로 Y 재맞춤"
            onClick={() => chartRef.current?.fitY()}
            className="px-2 py-1 text-xs font-bold rounded-md text-gray-400 hover:text-white hover:bg-gray-700"
          >
            맞춤
          </button>
        </div>
        <button
          type="button"
          onClick={() => setLogY((v) => !v)}
          className={clsx(
            "px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all",
            logY
              ? "bg-violet-700/80 text-white border-violet-500"
              : "bg-black/30 text-gray-500 border-gray-800 hover:text-gray-300"
          )}
        >
          로그Y
        </button>
        <button
          type="button"
          onClick={() => setShowLegend((v) => !v)}
          className={clsx(
            "px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all",
            showLegend
              ? "bg-gray-700 text-white border-gray-600"
              : "bg-black/30 text-gray-500 border-gray-800 hover:text-gray-300"
          )}
        >
          범례
        </button>
        {selected.size > 0 && (
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="px-2.5 py-1.5 text-xs font-bold rounded-lg border border-yellow-700/50 text-yellow-400 hover:bg-yellow-900/30"
          >
            선택 해제 ({selected.size})
          </button>
        )}
        {streamlitTarget.url && (
          <a
            href={streamlitTarget.url}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white border border-emerald-500/60 transition-colors whitespace-nowrap"
            title={`${streamlitTarget.modeLabel} ${streamlitTarget.count}개 종목 Streamlit에서 한 번에 보기`}
          >
            Streamlit {streamlitTarget.modeLabel} ({streamlitTarget.count}) ↗
          </a>
        )}
        <div className="ml-auto text-[10px] text-gray-500 font-mono text-right leading-snug">
          PC: 우측 가격축 휠=Y줌 · 더블클릭=시작일
          {isFetching && !isLoading ? " · updating…" : ""}
        </div>
      </div>

      {error && (
        <div className="text-sm text-red-400 bg-red-950/30 border border-red-900/40 rounded-xl p-4">
          종목 수익률 로드 실패: {String(error)}
        </div>
      )}

      {isLoading && (
        <div className="flex-1 flex items-center justify-center text-gray-500 text-sm animate-pulse">
          종목 수익률 상위 {limit} 로딩 중…
        </div>
      )}

      {!isLoading && data && data.sectors.length > 0 && (
        <div className="flex-1 min-h-0 flex gap-3 items-start overflow-hidden">
          <div className="flex-1 min-w-0 bg-gray-900/40 border border-gray-800 rounded-xl p-2 flex flex-col overflow-hidden">
            <WicsIndexOverlayChart
              ref={chartRef}
              sectors={data.sectors}
              chartType={chartType}
              topN={topN}
              selected={selected}
              onToggleSelect={onToggleSelect}
              showLegend={showLegend}
              onLeaderboardChange={setBoard}
              height={chartHeight}
              logY={logY}
              yFitMode={yFitMode}
              onSetStartDate={(d) => {
                setCustomStartDate(d);
                setPeriod("CUSTOM");
              }}
            />
            <p className="text-[10px] text-gray-600 px-2 pt-1 shrink-0">
              Source: stock_price.duckdb · period={data.period} · tf={data.tf} · 상위 {stockSeriesCount}종목 (필터 대상{" "}
              {data.total_filtered.toLocaleString()}종목)
              {data.effective_start_date && data.effective_end_date
                ? ` · ${data.effective_start_date} ~ ${data.effective_end_date}`
                : ""}
              {logY ? " · logY" : ""}
            </p>
          </div>
          <LeaderboardPanel
            rows={board}
            selected={selected}
            onToggle={onToggleSelect}
            onOpenStocks={(label) => setDetailLabel(label)}
            height={chartHeight}
          />
        </div>
      )}

      {!isLoading && data && data.sectors.length === 0 && (
        <div className="flex-1 flex items-center justify-center text-gray-500 text-sm px-6 text-center">
          선택한 필터 조건에 해당하는 종목이 없습니다.
        </div>
      )}

      <StockDetailModal
        isOpen={!!detailStock}
        onClose={() => setDetailLabel(null)}
        stock={detailStock}
        groupName={detailGroupName}
        periodLabel={customStartDate ? `${customStartDate}~` : period}
      />
    </div>
  );
};

"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import clsx from "clsx";
import { useWeeklyTop20Weeks, useWeeklyTop20 } from "@/hooks/useWeeklyTop20";
import { WeeklyTop20Item, WeeklyTop20Market } from "@/lib/api";
import { StockNameLink } from "@/components/StockNameLink";
import { getStreamlitBaseUrl } from "@/lib/streamlitUrl";

const TOP_10_COLORS = [
  "bg-red-900/60 border border-red-700/50 text-red-200",
  "bg-orange-900/60 border border-orange-700/50 text-orange-200",
  "bg-amber-900/60 border border-amber-700/50 text-amber-200",
  "bg-green-900/60 border border-green-700/50 text-green-200",
  "bg-emerald-900/60 border border-emerald-700/50 text-emerald-200",
  "bg-teal-900/60 border border-teal-700/50 text-teal-200",
  "bg-blue-900/60 border border-blue-700/50 text-blue-200",
  "bg-indigo-900/60 border border-indigo-700/50 text-indigo-200",
  "bg-purple-900/60 border border-purple-700/50 text-purple-200",
  "bg-rose-900/60 border border-rose-700/50 text-rose-200",
];

const DEFAULT_WEEKS_COUNT = 13; // 3개월
const RANK_LIMIT = 20;

interface SelectedStockState {
  code: string;
  name: string;
  market: string;
  week?: string;
}

interface StockAppearance {
  year_week: string;
  week_end_date: string;
  item: WeeklyTop20Item;
}

const MARKET_OPTIONS: { value: WeeklyTop20Market; label: string }[] = [
  { value: "ALL", label: "전체" },
  { value: "KOSPI", label: "KOSPI" },
  { value: "KOSDAQ", label: "KOSDAQ" },
];

const PERIOD_PRESETS = [
  { weeks: 4, label: "1개월" },
  { weeks: 13, label: "3개월" },
  { weeks: 26, label: "6개월" },
  { weeks: 52, label: "12개월" },
  { weeks: 104, label: "24개월" },
];

export const WeeklyTop20Panel: React.FC = () => {
  const { data: weeks, isLoading: weeksLoading, error: weeksError } = useWeeklyTop20Weeks();
  const [startWeek, setStartWeek] = useState<string>("");
  const [endWeek, setEndWeek] = useState<string>("");
  const [market, setMarket] = useState<WeeklyTop20Market>("ALL");
  const [indexOnly, setIndexOnly] = useState<boolean>(true);
  const [selectedStock, setSelectedStock] = useState<SelectedStockState | null>(null);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [baseColumnWidth, setBaseColumnWidth] = useState<number>(155);

  const containerRef = useRef<HTMLDivElement>(null);
  const isDownRef = useRef(false);
  const startXRef = useRef(0);
  const scrollLeftRef = useRef(0);
  const hasDraggedRef = useRef(false);
  const clickStartCoord = useRef({ x: 0, y: 0 });
  const isResizingRef = useRef(false);

  // 기본 12개월(52주) 설정
  useEffect(() => {
    if (weeks && weeks.length > 0 && !startWeek && !endWeek) {
      const latest = weeks[weeks.length - 1];
      const defaultStartIdx = Math.max(0, weeks.length - DEFAULT_WEEKS_COUNT);
      setStartWeek(weeks[defaultStartIdx]);
      setEndWeek(latest);
    }
  }, [weeks, startWeek, endWeek]);

  const { data, isLoading: rankingsLoading, error: rankingsError } = useWeeklyTop20(
    startWeek || undefined,
    endWeek || undefined,
    market,
    RANK_LIMIT,
    indexOnly
  );

  const selectableStartWeeks = useMemo(() => {
    const list = weeks || [];
    if (!endWeek) return list;
    return list.filter((w) => w <= endWeek);
  }, [weeks, endWeek]);

  const selectableEndWeeks = useMemo(() => {
    const list = weeks || [];
    if (!startWeek) return list;
    return list.filter((w) => w >= startWeek);
  }, [weeks, startWeek]);

  const activePresetWeeks = useMemo(() => {
    if (!weeks || !startWeek || !endWeek) return null;
    const endIdx = weeks.indexOf(endWeek);
    const startIdx = weeks.indexOf(startWeek);
    if (endIdx === -1 || startIdx === -1 || endIdx !== weeks.length - 1) return null;
    const span = endIdx - startIdx + 1;
    const match = PERIOD_PRESETS.find((p) => p.weeks === span);
    return match ? match.weeks : null;
  }, [weeks, startWeek, endWeek]);

  const applyPreset = (numWeeks: number) => {
    if (!weeks || weeks.length === 0) return;
    const latest = weeks[weeks.length - 1];
    const startIdx = Math.max(0, weeks.length - numWeeks);
    setStartWeek(weeks[startIdx]);
    setEndWeek(latest);
  };

  const handleStartWeekChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setStartWeek(val);
    if (endWeek && val > endWeek) setEndWeek(val);
  };

  const handleEndWeekChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    setEndWeek(val);
    if (startWeek && val < startWeek) setStartWeek(val);
  };

  const visibleWeeks = useMemo(() => data?.weeks ?? [], [data]);

  // 마지막 주(기준주) 상위 10개 종목에 고유 색상 매핑
  const stockColorMap = useMemo(() => {
    const colorMap = new Map<string, string>();
    if (visibleWeeks.length === 0) return colorMap;
    const lastWeek = visibleWeeks[visibleWeeks.length - 1];
    lastWeek.rankings.slice(0, 10).forEach((item, idx) => {
      colorMap.set(item.code, TOP_10_COLORS[idx]);
    });
    return colorMap;
  }, [visibleWeeks]);

  // 기간 내 종목별 진입 이력 및 최다 진입 TOP 요약
  const { appearancesByCode, frequentStocks } = useMemo(() => {
    const map = new Map<string, StockAppearance[]>();
    for (const w of visibleWeeks) {
      for (const item of w.rankings) {
        const arr = map.get(item.code);
        const entry: StockAppearance = {
          year_week: w.year_week,
          week_end_date: w.week_end_date,
          item,
        };
        if (arr) arr.push(entry);
        else map.set(item.code, [entry]);
      }
    }

    const frequent = Array.from(map.entries())
      .filter(([, list]) => list.length >= 2)
      .map(([code, list]) => {
        const latest = list[list.length - 1];
        const bestRank = Math.min(...list.map((e) => e.item.rank));
        return {
          code,
          name: latest.item.name,
          market: latest.item.market,
          count: list.length,
          bestRank,
          latestWeek: latest.year_week,
        };
      })
      .sort((a, b) => b.count - a.count || a.bestRank - b.bestRank || b.latestWeek.localeCompare(a.latestWeek))
      .slice(0, 15);

    return { appearancesByCode: map, frequentStocks: frequent };
  }, [visibleWeeks]);

  const selectedAppearances = useMemo(() => {
    if (!selectedStock) return [];
    return [...(appearancesByCode.get(selectedStock.code) ?? [])].reverse();
  }, [selectedStock, appearancesByCode]);

  // 데이터 로드 시 최신 주(우측 끝)로 자동 스크롤
  useEffect(() => {
    if (containerRef.current && visibleWeeks.length > 0) {
      const container = containerRef.current;
      const timer = setTimeout(() => {
        container.scrollLeft = container.scrollWidth - container.clientWidth;
      }, 80);
      return () => clearTimeout(timer);
    }
  }, [visibleWeeks]);

  const handleResizeStart = (yw: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    isResizingRef.current = true;
    const startX = e.clientX;
    const startWidth = columnWidths[yw] || baseColumnWidth;

    const handleMouseMoveWindow = (moveEvent: MouseEvent) => {
      const newWidth = Math.max(110, Math.min(360, startWidth + (moveEvent.clientX - startX)));
      setColumnWidths((prev) => ({ ...prev, [yw]: newWidth }));
    };

    const handleMouseUpWindow = () => {
      isResizingRef.current = false;
      window.removeEventListener("mousemove", handleMouseMoveWindow);
      window.removeEventListener("mouseup", handleMouseUpWindow);
    };

    window.addEventListener("mousemove", handleMouseMoveWindow);
    window.addEventListener("mouseup", handleMouseUpWindow);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isResizingRef.current) return;
    const target = e.target as HTMLElement;
    if (target.closest("select, option, button, a")) return;
    const container = containerRef.current;
    if (!container) return;

    isDownRef.current = true;
    startXRef.current = e.pageX - container.offsetLeft;
    scrollLeftRef.current = container.scrollLeft;
    clickStartCoord.current = { x: e.clientX, y: e.clientY };
    hasDraggedRef.current = false;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDownRef.current) return;
    const container = containerRef.current;
    if (!container) return;
    e.preventDefault();
    if (
      Math.abs(e.clientX - clickStartCoord.current.x) > 5 ||
      Math.abs(e.clientY - clickStartCoord.current.y) > 5
    ) {
      hasDraggedRef.current = true;
    }
    const x = e.pageX - container.offsetLeft;
    container.scrollLeft = scrollLeftRef.current - (x - startXRef.current) * 1.5;
  };

  const handleMouseUp = () => {
    isDownRef.current = false;
  };

  const toggleSelectStock = (code: string, name: string, mkt: string, week?: string) => {
    if (selectedStock && selectedStock.code === code && (!week || selectedStock.week === week)) {
      setSelectedStock(null);
    } else {
      setSelectedStock({ code, name, market: mkt, week });
    }
  };

  const getCountBadgeClass = (count: number) => {
    if (count >= 4) return "bg-amber-500/90 text-gray-950 font-extrabold";
    if (count >= 3) return "bg-emerald-500/90 text-gray-950 font-extrabold";
    if (count === 2) return "bg-sky-500/80 text-white font-bold";
    return "bg-gray-800/90 text-gray-400 font-semibold";
  };

  if (weeksError || rankingsError) {
    return (
      <div className="flex flex-col items-center justify-center p-8 bg-gray-900/40 border border-red-900/30 rounded-2xl">
        <span className="text-red-500 text-3xl mb-2">⚠️</span>
        <p className="text-gray-300 font-medium">주간 TOP 20 데이터 로드 중 에러가 발생했습니다.</p>
        <p className="text-gray-500 text-xs mt-1">
          {(weeksError || rankingsError)?.toString()}
        </p>
      </div>
    );
  }

  const activeCode = selectedStock?.code ?? null;
  const totalWeeksShown = visibleWeeks.length;

  return (
    <div className="flex flex-col h-full space-y-4 relative">
      {/* Filters & Header Controls */}
      <div className="flex flex-col bg-gray-900/60 p-4 rounded-xl border border-gray-800 gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* Period Presets */}
            <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800 shrink-0">
              {PERIOD_PRESETS.map((preset) => (
                <button
                  key={preset.weeks}
                  type="button"
                  onClick={() => applyPreset(preset.weeks)}
                  className={clsx(
                    "px-2.5 py-1 text-xs font-bold rounded-md transition-all",
                    activePresetWeeks === preset.weeks
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-gray-400 hover:text-gray-200"
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Start / End Week Selectors */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400 font-medium">시작주</span>
              {weeksLoading ? (
                <div className="h-8 w-24 bg-gray-800 rounded animate-pulse" />
              ) : (
                <select
                  aria-label="시작주"
                  value={startWeek}
                  onChange={handleStartWeekChange}
                  className="bg-gray-800 text-xs border border-gray-700 rounded px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer text-white"
                >
                  {selectableStartWeeks.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400 font-medium">종료주</span>
              {weeksLoading ? (
                <div className="h-8 w-24 bg-gray-800 rounded animate-pulse" />
              ) : (
                <select
                  aria-label="종료주"
                  value={endWeek}
                  onChange={handleEndWeekChange}
                  className="bg-gray-800 text-xs border border-gray-700 rounded px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-blue-500 cursor-pointer text-white"
                >
                  {selectableEndWeeks.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Column Width Controls */}
            <div className="flex flex-wrap items-center gap-2 bg-black/20 px-2.5 py-1 rounded-lg border border-gray-800/80">
              <span className="text-[11px] text-gray-400 font-medium whitespace-nowrap">열 너비</span>
              <input
                type="range"
                min="110"
                max="260"
                value={baseColumnWidth}
                onChange={(e) => {
                  setBaseColumnWidth(Number(e.target.value));
                  setColumnWidths({});
                }}
                aria-label="열 너비 조절"
                className="w-20 h-1 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
              />
              <span className="text-[10px] text-gray-500 font-mono w-8">{baseColumnWidth}px</span>
              <div className="flex gap-1 border-l border-gray-800 pl-2">
                {[
                  { w: 125, label: "좁게" },
                  { w: 155, label: "보통" },
                  { w: 210, label: "넓게" },
                ].map((opt) => (
                  <button
                    key={opt.w}
                    type="button"
                    onClick={() => {
                      setBaseColumnWidth(opt.w);
                      setColumnWidths({});
                    }}
                    className={clsx(
                      "px-1.5 py-0.5 text-[10px] font-bold rounded transition-colors",
                      baseColumnWidth === opt.w
                        ? "bg-blue-600 text-white"
                        : "text-gray-400 hover:bg-gray-800"
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Index & Market Filter Controls */}
          <div className="flex items-center gap-2 self-start lg:self-auto shrink-0">
            <button
              type="button"
              aria-pressed={indexOnly}
              onClick={() => setIndexOnly((prev) => !prev)}
              title="KOSPI 200 + KOSDAQ 150 대표지수 편입 종목만 집계"
              className={clsx(
                "px-3 py-1.5 text-xs font-bold rounded-lg border transition-all",
                indexOnly
                  ? "bg-blue-600/90 border-blue-500 text-white shadow-sm"
                  : "bg-black/30 border-gray-800 text-gray-500 hover:text-gray-300"
              )}
            >
              K200·KQ150
            </button>
            <div className="flex items-center bg-black/30 p-1 rounded-lg border border-gray-800">
              {MARKET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMarket(opt.value)}
                  className={clsx(
                    "px-3 py-1.5 text-xs font-bold rounded-md transition-all",
                    market === opt.value
                      ? "bg-gray-700 text-white shadow-sm"
                      : "text-gray-500 hover:text-gray-300"
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Frequent Top 20 Entrants Summary Strip */}
        {frequentStocks.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto custom-scrollbar pb-0.5">
            <span className="text-[11px] font-bold text-amber-400 whitespace-nowrap shrink-0">
              기간 내 최다 TOP20 ({totalWeeksShown}주):
            </span>
            {frequentStocks.map((st) => {
              const isSelected = activeCode === st.code;
              return (
                <button
                  key={st.code}
                  type="button"
                  onClick={() => toggleSelectStock(st.code, st.name, st.market)}
                  className={clsx(
                    "flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border whitespace-nowrap shrink-0 transition-all",
                    isSelected
                      ? "bg-yellow-500/20 border-yellow-400 text-yellow-200 ring-1 ring-yellow-400"
                      : "bg-gray-800/70 border-gray-700 text-gray-200 hover:border-gray-500"
                  )}
                  title={`${st.name} (${st.code}) · ${totalWeeksShown}주 중 ${st.count}회 TOP 20 진입 (최고 ${st.bestRank}위)`}
                >
                  <span className="font-semibold">{st.name}</span>
                  <span
                    className={clsx(
                      "px-1 py-0 rounded text-[10px] font-mono leading-tight",
                      getCountBadgeClass(st.count)
                    )}
                  >
                    {st.count}회
                  </span>
                </button>
              );
            })}
            {selectedStock && (
              <button
                type="button"
                onClick={() => setSelectedStock(null)}
                className="text-[11px] text-gray-400 hover:text-white underline whitespace-nowrap shrink-0 ml-1"
              >
                선택 해제
              </button>
            )}
          </div>
        )}
      </div>

      {/* Main Ranking Matrix */}
      <div className="flex-1 bg-gray-900/40 border border-gray-800 rounded-2xl overflow-hidden flex flex-col min-h-[540px]">
        {rankingsLoading || weeksLoading ? (
          <div className="flex-1 flex items-center justify-center text-gray-500 animate-pulse font-medium">
            주간 수익률 TOP 20 데이터를 로드하고 있습니다...
          </div>
        ) : visibleWeeks.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-gray-500 font-medium">
            표시할 데이터가 없습니다. 다른 주 범위를 선택해 보세요.
          </div>
        ) : (
          <div
            ref={containerRef}
            tabIndex={0}
            role="region"
            aria-label="주간 수익률 TOP 20 랭킹 테이블"
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            className="flex-1 overflow-auto custom-scrollbar flex cursor-grab active:cursor-grabbing focus:outline-none focus:ring-1 focus:ring-blue-500/50"
          >
            {/* Sticky Left Rank Column */}
            <div className="sticky left-0 z-20 bg-gray-900 border-r border-gray-800 flex-shrink-0 w-12 flex flex-col">
              <div
                style={{ width: "48px" }}
                className="h-12 border-b border-gray-800 flex items-center justify-center font-bold text-xs text-gray-400 bg-gray-900 sticky top-0 z-30"
              >
                순위
              </div>
              <div>
                {Array.from({ length: RANK_LIMIT }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-[40px] border-b border-gray-800/40 flex items-center justify-center text-[10px] md:text-xs font-bold text-gray-500 font-mono"
                  >
                    {idx + 1}
                  </div>
                ))}
              </div>
            </div>

            {/* Weekly Columns */}
            <div className="flex flex-1">
              {visibleWeeks.map((weekObj) => {
                const isLastWeek = weekObj.year_week === visibleWeeks[visibleWeeks.length - 1]?.year_week;
                const colW = columnWidths[weekObj.year_week] || baseColumnWidth;
                return (
                  <div
                    key={weekObj.year_week}
                    style={{ width: `${colW}px` }}
                    className={clsx(
                      "flex-shrink-0 border-r border-gray-800/80 flex flex-col relative",
                      isLastWeek && "bg-blue-950/10"
                    )}
                  >
                    {/* Week Header */}
                    <div
                      onClick={() => {
                        if (hasDraggedRef.current) return;
                        setSelectedStock(null);
                      }}
                      className={clsx(
                        "h-12 border-b border-gray-800 flex flex-col items-center justify-center px-2 font-bold text-xs bg-gray-900/90 sticky top-0 z-30 cursor-pointer hover:bg-gray-800/80 transition-colors",
                        isLastWeek ? "text-blue-400" : "text-gray-300"
                      )}
                      title={`${weekObj.week_start_date} ~ ${weekObj.week_end_date}`}
                    >
                      <a
                        href={getStreamlitBaseUrl()}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => {
                          if (hasDraggedRef.current) {
                            e.preventDefault();
                            return;
                          }
                          e.stopPropagation();
                        }}
                        title={`${weekObj.year_week} (${weekObj.week_start_date} ~ ${weekObj.week_end_date}) · Streamlit 홈 열기`}
                        className="font-mono hover:underline underline-offset-2 hover:text-white transition-colors"
                      >
                        {weekObj.year_week}
                      </a>
                      <span className="text-[9px] text-gray-500 font-mono">
                        {isLastWeek ? `${weekObj.week_end_date.slice(5)} · 기준주` : weekObj.week_end_date.slice(5)}
                      </span>
                    </div>

                    {/* Top 20 Cells */}
                    <div className="flex-1">
                      {weekObj.rankings.map((item) => {
                        const hasColor = stockColorMap.has(item.code);
                        const colorClass = hasColor
                          ? stockColorMap.get(item.code)
                          : "bg-gray-900/30 border border-gray-800/50 text-gray-200 hover:border-gray-700";
                        const isMatch = activeCode === item.code;
                        const isExactCell = isMatch && selectedStock?.week === weekObj.year_week;
                        const hasActiveSelection = activeCode !== null;
                        const isPos = item.weekly_return > 0;

                        return (
                          <div
                            key={`${weekObj.year_week}-${item.code}`}
                            onClick={() => {
                              if (hasDraggedRef.current) return;
                              toggleSelectStock(item.code, item.name, item.market, weekObj.year_week);
                            }}
                            title={`${item.name} (${item.code}) | ${weekObj.year_week} #${item.rank} | 주간 ${item.weekly_return > 0 ? "+" : ""}${item.weekly_return.toFixed(1)}% | ${totalWeeksShown}주 중 TOP 20 ${item.top20_count}회 진입`}
                            className={clsx(
                              "h-[40px] px-2 py-0.5 flex flex-col justify-center border-b border-gray-800/30 cursor-pointer select-none transition-all duration-150",
                              colorClass,
                              isMatch && "ring-2 ring-yellow-400 border-yellow-400 z-10 opacity-100",
                              isExactCell && "ring-2 ring-white border-white z-20",
                              hasActiveSelection && !isMatch && "opacity-25"
                            )}
                          >
                            <div className="flex items-center justify-between gap-1 w-full">
                              <span className="font-bold text-[11px] truncate min-w-0 flex-1">
                                {item.name}
                              </span>
                              <span
                                data-testid={`top20-count-${weekObj.year_week}-${item.code}`}
                                className={clsx(
                                  "px-1 py-0 rounded text-[9px] font-mono leading-tight shrink-0",
                                  getCountBadgeClass(item.top20_count)
                                )}
                              >
                                {item.top20_count}회
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] leading-tight">
                              <span
                                className={clsx(
                                  "font-bold font-mono",
                                  isPos ? "text-red-400" : item.weekly_return < 0 ? "text-blue-400" : "text-gray-400"
                                )}
                              >
                                {isPos ? `+${item.weekly_return.toFixed(1)}%` : `${item.weekly_return.toFixed(1)}%`}
                              </span>
                              <span className="text-[9px] text-gray-500 font-mono">
                                {item.market === "KOSPI" ? "KS" : "KQ"} #{item.rank}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                      {weekObj.rankings.length < RANK_LIMIT &&
                        Array.from({ length: RANK_LIMIT - weekObj.rankings.length }).map((_, idx) => (
                          <div
                            key={idx}
                            className="h-[40px] border-b border-gray-800/30 bg-gray-900/10"
                          />
                        ))}
                    </div>

                    {/* Column Resize Handle */}
                    <div
                      onMouseDown={(e) => handleResizeStart(weekObj.year_week, e)}
                      className="absolute right-0 top-0 bottom-0 w-1 cursor-col-resize hover:bg-blue-500/80 z-30 hover:w-1.5 transition-all"
                      title="드래그하여 너비 조절"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Floating Selected Stock History Widget */}
      {selectedStock && (
        <div className="fixed z-40 bottom-3 left-3 right-3 sm:left-auto sm:right-6 sm:bottom-6 sm:w-[420px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-gray-700 bg-gray-900/95 backdrop-blur-md shadow-2xl p-3.5 ring-1 ring-white/10">
          <div className="flex items-center justify-between gap-2 border-b border-gray-800 pb-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-bold text-white truncate">
                <StockNameLink name={selectedStock.name} />
              </span>
              <span className="text-[11px] font-mono text-gray-400 shrink-0">{selectedStock.code}</span>
              <span
                className={clsx(
                  "px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0",
                  getCountBadgeClass(selectedAppearances.length)
                )}
              >
                {totalWeeksShown}주 중 {selectedAppearances.length}회
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Link
                href={`/trend?tab=avwap&symbol=${encodeURIComponent(selectedStock.code)}&name=${encodeURIComponent(selectedStock.name)}&type=stock&country=kr`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2 py-0.5 rounded bg-indigo-600/80 hover:bg-indigo-500 text-[10px] font-bold text-white transition-colors"
              >
                AVWAP
              </Link>
              <button
                type="button"
                onClick={() => setSelectedStock(null)}
                className="px-1.5 py-0.5 rounded text-gray-400 hover:text-red-400 hover:bg-gray-800 text-xs font-mono"
                aria-label="상세 패널 닫기"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="mt-2 max-h-48 overflow-y-auto custom-scrollbar space-y-1">
            {selectedAppearances.map((app) => (
              <div
                key={app.year_week}
                className={clsx(
                  "flex items-center justify-between text-xs px-2 py-1 rounded bg-black/30 border",
                  selectedStock.week === app.year_week ? "border-blue-500/60 bg-blue-950/30" : "border-gray-800/60"
                )}
              >
                <div className="flex items-center gap-2 font-mono">
                  <span className="text-gray-200 font-semibold">{app.year_week}</span>
                  <span className="text-[10px] text-gray-500">{app.week_end_date}</span>
                </div>
                <div className="flex items-center gap-2.5 font-mono">
                  <span className="text-gray-400">#{app.item.rank}</span>
                  <span className="font-bold text-red-400">
                    {app.item.weekly_return > 0
                      ? `+${app.item.weekly_return.toFixed(1)}%`
                      : `${app.item.weekly_return.toFixed(1)}%`}
                  </span>
                  <span className="text-[10px] text-gray-400">
                    {app.item.close.toLocaleString()}원
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

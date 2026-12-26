"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import { SyncButton } from "./SyncButton";
import { buildTrendTabHref } from "../_lib/trendTabHref";

interface NavItem {
  href: string;
  label: string;
  icon: React.ReactNode;
}

const navItems: NavItem[] = [
  {
    href: "/trend",
    label: "52주 트렌드",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="w-5 h-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
      </svg>
    ),
  },
  {
    href: "/etf/heatmap",
    label: "ETF 히트맵",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="w-5 h-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="7" height="9" />
        <rect x="14" y="3" width="7" height="5" />
        <rect x="14" y="12" width="7" height="9" />
        <rect x="3" y="16" width="7" height="5" />
      </svg>
    ),
  },
  {
    href: "/heatmap",
    label: "주식 히트맵",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="w-5 h-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M3 9h18" />
        <path d="M9 21V9" />
      </svg>
    ),
  },
  {
    href: "/guide",
    label: "사용자 가이드",
    icon: (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        className="w-5 h-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
      </svg>
    ),
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [collapsed, setCollapsed] = useState(false);

  // 52주 트렌드(오버뷰)는 탭 없는 /trend에서만 활성 — 다른 탭 선택 시 원래 상태로 복귀
  const isOverviewActive = pathname.startsWith("/trend") && !searchParams.get("tab");
  const isChartActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "chart";
  const isAboveMaActive =
    pathname.startsWith("/trend") &&
    (searchParams.get("tab") === "above_ma" || searchParams.get("tab") === "market_flow");
  const isMacroActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "macro";
  const isValuationActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "valuation";
  const isForeignFlowActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "foreign_flow";
  const isWicsRankingActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "wics_ranking";
  const isWeeklyTop20Active =
    pathname.startsWith("/trend") && searchParams.get("tab") === "weekly_top20";
  const isWicsIndexActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "wics_index";
  const isStockReturnsActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "stock_returns";
  const isStockbeeMmActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "stockbee_mm";
  const isTop30Active =
    pathname.startsWith("/trend") && searchParams.get("tab") === "top30";
  const isSuperStocksActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "super_stocks";
  const isWeatherActive =
    pathname.startsWith("/trend") && (searchParams.get("tab") === "kospi_weather" || searchParams.get("tab") === "weather_20panel");
  const isAvwapActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "avwap";
  const isAvwapSugeubActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "avwap_sugeub";
  const isReturnsActive =
    pathname.startsWith("/trend") && searchParams.get("tab") === "returns";
  const isTrendUpBreadthActive =
    pathname.startsWith("/trend") &&
    (searchParams.get("tab") === "trend_up_breadth" || searchParams.get("tab") === "market_breadth");
  return (
    <aside
      className={clsx(
        "hidden md:flex flex-col bg-gray-800 border-r border-gray-700 transition-all duration-300",
        collapsed ? "w-16" : "w-56"
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-gray-700">
        {!collapsed && (
          <span className="text-white font-bold text-sm truncate">
            MTT Trend
          </span>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="p-1.5 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors"
          aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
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
            {collapsed ? (
              <polyline points="9 18 15 12 9 6" />
            ) : (
              <polyline points="15 18 9 12 15 6" />
            )}
          </svg>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto custom-scrollbar">
        {navItems.map((item) => {
          const isActive =
            item.href === "/trend"
              ? isOverviewActive
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={clsx(
                "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full",
                isActive
                  ? "bg-blue-600 text-white shadow-lg"
                  : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
              )}
              title={collapsed ? item.label : undefined}
            >
              <span className="flex-shrink-0">{item.icon}</span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </Link>
          );
        })}

        {/* 심층지표 분석 Button-styled Link */}
        <Link
          href="/trend?tab=chart"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isChartActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "심층지표 분석" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 3v18h18" />
            <path d="m19 9-5 5-4-4-3 3" />
          </svg>
          {!collapsed && <span className="truncate">심층지표 분석</span>}
        </Link>

        {/* KOSPI Weather 전기간 분석 단독 전용 탭 Button-styled Link */}
        <Link
          href="/trend?tab=kospi_weather"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isWeatherActive
              ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/20 font-bold"
              : "bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30 border border-emerald-600/30"
          )}
          title={collapsed ? "KOSPI Weather" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
          </svg>
          {!collapsed && <span className="truncate">KOSPI Weather</span>}
        </Link>

        {/* Trend-up Breadth 전용 탭 Button-styled Link */}
        <Link
          href="/trend?tab=trend_up_breadth"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isTrendUpBreadthActive
              ? "bg-blue-600 text-white shadow-lg shadow-blue-500/20 font-bold"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "Trend-up Breadth" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 3v18h18" />
            <path d="m19 7-7 7-4-4-5 5" />
          </svg>
          {!collapsed && <span className="truncate">Trend-up Breadth</span>}
        </Link>

        {/* AVWAP 차트 Button-styled Link */}
        <Link
          href={buildTrendTabHref("avwap", searchParams)}
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isAvwapActive
              ? "bg-indigo-600 text-white shadow-lg shadow-indigo-500/20 font-bold"
              : "bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600/30 border border-indigo-600/30"
          )}
          title={collapsed ? "AVWAP 차트" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 20V10" />
            <path d="M18 20V4" />
            <path d="M6 20v-4" />
          </svg>
          {!collapsed && <span className="truncate">AVWAP 차트</span>}
        </Link>

        {/* AVWAP 수급 Button-styled Link */}
        <Link
          href={buildTrendTabHref("avwap_sugeub", searchParams)}
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isAvwapSugeubActive
              ? "bg-emerald-600 text-white shadow-lg shadow-emerald-500/20 font-bold"
              : "bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30 border border-emerald-600/30"
          )}
          title={collapsed ? "AVWAP 수급" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 2v20M2 12h20" />
            <path d="m16 6-8 8" />
            <path d="m8 6 8 8" />
          </svg>
          {!collapsed && <span className="truncate">AVWAP 수급</span>}
        </Link>

        {/* 수익률 비교 Button-styled Link */}
        <Link
          href="/trend?tab=returns"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isReturnsActive
              ? "bg-blue-600 text-white shadow-lg shadow-blue-500/20 font-bold"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "수익률" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
            <polyline points="17 6 23 6 23 12" />
          </svg>
          {!collapsed && <span className="truncate">수익률</span>}
        </Link>

        {/* Above MA & 수급 Button-styled Link */}
        <Link
          href="/trend?tab=above_ma"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isAboveMaActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "Above MA & 수급" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="20" x2="18" y2="10" />
            <line x1="12" y1="20" x2="12" y2="4" />
            <line x1="6" y1="20" x2="6" y2="14" />
          </svg>
          {!collapsed && <span className="truncate">Above MA & 수급</span>}
        </Link>
        {/* 매크로 지표 Button-styled Link */}
        <Link
          href="/trend?tab=macro"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isMacroActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "매크로 지표" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
          </svg>
          {!collapsed && <span className="truncate">매크로 지표</span>}
        </Link>
        {/* PER/PBR 밴드 */}
        <Link
          href="/trend?tab=valuation"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isValuationActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "PER/PBR 밴드" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 3v18h18" />
            <path d="M7 16l4-8 4 4 4-6" />
          </svg>
          {!collapsed && <span className="truncate">PER/PBR 밴드</span>}
        </Link>
        {/* 외국인 현선물 */}
        <Link
          href="/trend?tab=foreign_flow"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isForeignFlowActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "외국인 현선물" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 3v18h18" />
            <path d="M7 16l4-8 4 4 4-6" />
          </svg>
          {!collapsed && <span className="truncate">외국인 현선물</span>}
        </Link>
        {/* WICS 랭킹 Button-styled Link */}
        <Link
          href="/trend?tab=wics_ranking"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isWicsRankingActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "WICS 랭킹" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="10" y1="6" x2="21" y2="6" />
            <line x1="10" y1="12" x2="21" y2="12" />
            <line x1="10" y1="18" x2="21" y2="18" />
            <polyline points="3 6 4 7 6 5" />
            <polyline points="3 12 4 13 6 11" />
            <polyline points="3 18 4 19 6 17" />
          </svg>
          {!collapsed && <span className="truncate">WICS 랭킹</span>}
        </Link>
        {/* 주간 TOP 20 */}
        <Link
          href="/trend?tab=weekly_top20"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isWeeklyTop20Active
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "주간 TOP 20" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M8 21h8" />
            <path d="M12 17v4" />
            <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
            <path d="M7 6H4v2a3 3 0 0 0 3 3" />
            <path d="M17 6h3v2a3 3 0 0 1-3 3" />
          </svg>
          {!collapsed && <span className="truncate">주간 TOP 20</span>}
        </Link>
        {/* WICS Index Explorer */}
        <Link
          href="/trend?tab=wics_index"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isWicsIndexActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "WICS Index" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
          </svg>
          {!collapsed && <span className="truncate">WICS Index</span>}
        </Link>

        {/* Stock Return Explorer */}
        <Link
          href="/trend?tab=stock_returns"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isStockReturnsActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "종목 수익률" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
            <polyline points="17 6 23 6 23 12" />
          </svg>
          {!collapsed && <span className="truncate">종목 수익률</span>}
        </Link>

        {/* Stockbee MM */}
        <Link
          href="/trend?tab=stockbee_mm"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isStockbeeMmActive
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "Stockbee MM" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M3 9h18" />
            <path d="M9 3v18" />
          </svg>
          {!collapsed && <span className="truncate">Stockbee MM</span>}
        </Link>

        {/* 시총 TOP 30 추적 */}
        <Link
          href="/trend?tab=top30"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isTop30Active
              ? "bg-blue-600 text-white shadow-lg"
              : "bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 border border-blue-600/30"
          )}
          title={collapsed ? "시총 TOP 30" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 3v18h18" />
            <path d="M13 7l4-4 1 1-4 4z" />
            <path d="M13 7l4 4-1 1-4-4z" />
            <path d="M7 17l4-6 2 3 4-5 2 2" />
          </svg>
          {!collapsed && <span className="truncate">시총 TOP 30</span>}
        </Link>

        {/* 역사적 주도주 (Super Stocks) */}
        <Link
          href="/trend?tab=super_stocks"
          className={clsx(
            "flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm h-10 w-full mt-2",
            isSuperStocksActive
              ? "bg-amber-600 text-white shadow-lg"
              : "bg-amber-600/20 text-amber-400 hover:bg-amber-600/30 border border-amber-600/30"
          )}
          title={collapsed ? "역사적 주도주" : undefined}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5 flex-shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
          </svg>
          {!collapsed && <span className="truncate">역사적 주도주</span>}
        </Link>

        {/* Sync Button */}
        <div className="pt-2">
          <SyncButton collapsed={collapsed} />
        </div>
      </nav>

      {/* Footer */}
      <div className="p-3 border-t border-gray-700">
        {!collapsed && (
          <p className="text-xs text-gray-500 text-center">
            52주 고점 트렌드 분석
          </p>
        )}
      </div>
    </aside>
  );
}

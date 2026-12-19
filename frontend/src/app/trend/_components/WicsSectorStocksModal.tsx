"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useStockHeatmap } from "@/hooks/useStockHeatmap";
import { StockNameLink } from "@/components/StockNameLink";
import { getStreamlitSearchUrl } from "@/lib/streamlitUrl";
import type { StockHeatmapItem } from "@/lib/api";

export interface WicsSectorStocksModalProps {
  wics: string;
  grouping?: "industry" | "theme" | "theme2";
  startDate?: string;
  endDate?: string;
  onClose: () => void;
}

type SortKey = "ret" | "marcap" | "rs";

function formatMarcap(eok: number): string {
  if (!Number.isFinite(eok)) return "-";
  if (eok >= 10000) return `${(eok / 10000).toFixed(1)}조`;
  return `${Math.round(eok).toLocaleString()}억`;
}

/**
 * Modal showing constituent stocks of a WICS sector with Screener & AVWAP chart links.
 */
export function WicsSectorStocksModal({
  wics,
  grouping = "industry",
  startDate,
  endDate,
  onClose,
}: WicsSectorStocksModalProps) {
  const [sortBy, setSortBy] = useState<SortKey>("ret");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const { data, isLoading, isError } = useStockHeatmap({
    grouping,
    period: startDate ? "CUSTOM" : "1M",
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    limit: 0,
  });

  const stocks = useMemo<StockHeatmapItem[]>(() => {
    const grp = data?.groups?.find((g) => g.name === wics);
    const list = grp?.stocks ? [...grp.stocks] : [];
    list.sort((a, b) => {
      if (sortBy === "marcap") return (b.marcap ?? 0) - (a.marcap ?? 0);
      if (sortBy === "rs") return (b.rs ?? -999) - (a.rs ?? -999);
      return (b.ret ?? -999) - (a.ret ?? -999);
    });
    return list;
  }, [data, wics, sortBy]);

  const screenerAllUrl = useMemo(() => {
    if (stocks.length === 0) return "";
    return getStreamlitSearchUrl(stocks.slice(0, 50).map((s) => s.name).join(","));
  }, [stocks]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${wics} 구성 종목`}
    >
      <div
        className="w-full max-w-3xl max-h-[82vh] flex flex-col rounded-2xl border border-gray-700 bg-gray-900 text-gray-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-gray-800 bg-gray-900/95">
          <div className="flex items-center gap-2.5">
            <h3 className="text-base font-bold text-white">{wics} 구성 종목</h3>
            <span className="text-xs px-2 py-0.5 rounded-full bg-gray-800 text-sky-400 font-semibold">
              {stocks.length}개
            </span>
            {startDate && (
              <span className="text-[11px] text-gray-400 font-mono">
                ({startDate} ~ {endDate || "최근"})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {screenerAllUrl && (
              <a
                href={screenerAllUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-700/80 hover:bg-emerald-600 text-white transition-colors"
                title="상위 50개 종목 Screener에서 한 번에 보기"
              >
                Screener 전체 ↗
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
              aria-label="닫기"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Sort controls */}
        <div className="flex items-center gap-1.5 px-5 py-2 border-b border-gray-800/80 bg-gray-950/40 text-xs">
          <span className="text-gray-500 mr-1">정렬:</span>
          {(
            [
              { id: "ret", label: "수익률순" },
              { id: "rs", label: "RS순" },
              { id: "marcap", label: "시총순" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortBy(opt.id)}
              className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                sortBy === opt.id
                  ? "bg-sky-600 text-white"
                  : "bg-gray-800 text-gray-400 hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-gray-400">종목 목록 로딩 중…</div>
          ) : isError ? (
            <div className="p-8 text-center text-sm text-rose-400">
              종목 데이터를 불러오지 못했습니다.
            </div>
          ) : stocks.length === 0 ? (
            <div className="p-8 text-center text-sm text-gray-500">
              해당 WICS 업종의 종목이 없습니다.
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-gray-900 border-b border-gray-800 text-gray-400">
                <tr>
                  <th className="text-left px-4 py-2 font-semibold">#</th>
                  <th className="text-left px-3 py-2 font-semibold">종목명 (Screener)</th>
                  <th className="text-center px-2 py-2 font-semibold">AVWAP</th>
                  <th className="text-right px-3 py-2 font-semibold">수익률</th>
                  <th className="text-right px-3 py-2 font-semibold">RS</th>
                  <th className="text-right px-3 py-2 font-semibold">MMT</th>
                  <th className="text-right px-4 py-2 font-semibold">시총</th>
                </tr>
              </thead>
              <tbody>
                {stocks.map((s, idx) => (
                  <tr
                    key={s.code}
                    className="border-b border-gray-800/50 hover:bg-gray-800/40 transition-colors"
                  >
                    <td className="px-4 py-2 text-gray-500 font-mono">{idx + 1}</td>
                    <td className="px-3 py-2 font-semibold text-gray-200">
                      <StockNameLink name={s.name} className="hover:text-sky-400 hover:underline">
                        {s.name}
                      </StockNameLink>
                      <span className="ml-1.5 text-[10px] font-mono text-gray-500">
                        {s.code}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <a
                        href={`/trend?tab=avwap&symbol=${encodeURIComponent(s.code)}&name=${encodeURIComponent(s.name)}&type=stock&country=kr`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-0.5 rounded bg-gray-800 hover:bg-sky-700 text-[11px] text-sky-400 hover:text-white border border-gray-700 transition-colors"
                        title={`${s.name} AVWAP/고지로 차트 새 창으로 열기`}
                      >
                        차트 ↗
                      </a>
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-semibold ${
                        (s.ret ?? 0) >= 0 ? "text-red-400" : "text-blue-400"
                      }`}
                    >
                      {s.ret != null
                        ? `${s.ret >= 0 ? "+" : ""}${s.ret.toFixed(1)}%`
                        : "-"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-gray-300">
                      {s.rs != null ? Math.round(s.rs) : "-"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-gray-300">
                      {s.mmt != null ? s.mmt : "-"}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-gray-400">
                      {formatMarcap(s.marcap)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

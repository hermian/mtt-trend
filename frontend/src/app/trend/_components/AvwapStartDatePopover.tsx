"use client";

import React, { useEffect, useRef } from "react";

interface AvwapStartDatePopoverProps {
  isOpen: boolean;
  onClose: () => void;
  startDate: string;
  minDate: string;
  maxDate: string;
  onSelectDate: (date: string) => void;
  onReset: () => void;
}

function subtractFromDate(baseDateStr: string, months: number): string {
  const base = baseDateStr ? new Date(`${baseDateStr}T12:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return baseDateStr;
  base.setUTCMonth(base.getUTCMonth() - months);
  return base.toISOString().slice(0, 10);
}

export const AvwapStartDatePopover = React.memo(function AvwapStartDatePopover({
  isOpen,
  onClose,
  startDate,
  minDate,
  maxDate,
  onSelectDate,
  onReset,
}: AvwapStartDatePopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const ytdDate = maxDate ? `${maxDate.slice(0, 4)}-01-01` : "";
  const presets = [
    { label: "3M", date: subtractFromDate(maxDate, 3) },
    { label: "6M", date: subtractFromDate(maxDate, 6) },
    { label: "YTD", date: ytdDate },
    { label: "1Y", date: subtractFromDate(maxDate, 12) },
    { label: "3Y", date: subtractFromDate(maxDate, 36) },
    { label: "전체", date: minDate },
  ];

  return (
    <div
      ref={popoverRef}
      data-testid="avwap-start-date-popover"
      className="absolute top-full left-3 mt-1 w-72 max-w-[calc(100vw-24px)] bg-gray-900 border border-gray-700 rounded-xl shadow-2xl p-3.5 z-50 text-xs font-sans text-gray-200 backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-gray-800 pb-2 mb-3">
        <span className="font-bold text-gray-100 text-sm">📅 차트 시작일 지정</span>
        <button
          type="button"
          onClick={onClose}
          className="text-gray-400 hover:text-white p-1 rounded hover:bg-gray-800 transition-colors"
        >
          ✕
        </button>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="avwap-start-date-input" className="text-gray-300 font-medium shrink-0">
            시작일
          </label>
          <input
            id="avwap-start-date-input"
            type="date"
            value={startDate}
            min={minDate || undefined}
            max={maxDate || undefined}
            onChange={(e) => {
              const val = e.target.value;
              if (val) {
                onSelectDate(val);
              }
            }}
            className="flex-1 bg-gray-950 border border-gray-700 rounded px-2.5 py-1.5 text-gray-100 focus:outline-none focus:border-blue-500 font-mono text-xs"
          />
        </div>

        <div>
          <span className="text-[11px] text-gray-400 block mb-1.5 font-medium">빠른 기간</span>
          <div className="grid grid-cols-6 gap-1">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  if (p.date) {
                    const clamped = minDate && p.date < minDate ? minDate : p.date;
                    onSelectDate(clamped);
                    onClose();
                  }
                }}
                className={`py-1 text-center font-mono font-bold rounded border transition-colors ${
                  startDate && startDate === (minDate && p.date < minDate ? minDate : p.date)
                    ? "bg-blue-500/20 text-blue-300 border-blue-500/50"
                    : "bg-gray-800/80 text-gray-400 border-gray-700 hover:text-gray-200 hover:bg-gray-700"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2 border-t border-gray-800 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              onReset();
              onClose();
            }}
            className="text-[11px] text-gray-400 hover:text-blue-400 transition-colors"
          >
            기본 보기 초기화
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded font-medium transition-colors"
          >
            완료
          </button>
        </div>
      </div>
    </div>
  );
});

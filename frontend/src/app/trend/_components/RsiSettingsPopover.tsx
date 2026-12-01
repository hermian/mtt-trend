"use client";

import React, { useRef, useEffect } from "react";

interface RsiSettingsPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  period: number;
  onChangePeriod: (newPeriod: number) => void;
  onResetDefaults: () => void;
}

const PRESET_PERIODS = [2, 4, 7, 9, 14, 21];

export const RsiSettingsPopover = React.memo(function RsiSettingsPopover({
  isOpen,
  onClose,
  period,
  onChangePeriod,
  onResetDefaults,
}: RsiSettingsPopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener("keydown", handleKeyDown);
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      ref={popoverRef}
      className="absolute top-full right-0 mt-2 w-72 max-w-[calc(100vw-24px)] bg-gray-900 border border-gray-700 rounded-xl shadow-2xl p-4 z-50 text-xs font-sans text-gray-200 backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-gray-800 pb-2.5 mb-3">
        <div className="flex items-center gap-1.5 font-bold text-gray-100 text-sm">
          <span>📊 RSI 설정</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-gray-400 hover:text-white p-1 rounded hover:bg-gray-800 transition-colors"
        >
          ✕
        </button>
      </div>

      <div className="space-y-3.5">
        {/* Period Direct Input */}
        <div className="flex items-center justify-between">
          <label className="text-gray-300 font-medium">기간 (Period)</label>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              min={1}
              max={100}
              value={period}
              onChange={(e) => {
                const val = Math.max(1, Math.min(100, parseInt(e.target.value) || 1));
                onChangePeriod(val);
              }}
              className="w-20 bg-gray-950 border border-gray-700 rounded px-2.5 py-1 text-right text-gray-100 focus:outline-none focus:border-amber-500 font-mono"
            />
          </div>
        </div>

        {/* Quick Presets */}
        <div>
          <span className="text-[11px] text-gray-400 block mb-1.5 font-medium">빠른 프리셋</span>
          <div className="grid grid-cols-6 gap-1">
            {PRESET_PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onChangePeriod(p)}
                className={`py-1 text-center font-mono font-bold rounded border transition-colors ${
                  period === p
                    ? "bg-amber-500/20 text-amber-400 border-amber-500/50"
                    : "bg-gray-800/80 text-gray-400 border-gray-700 hover:text-gray-200 hover:bg-gray-700"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="text-[11px] text-gray-400 bg-gray-950/60 p-2 rounded border border-gray-800 space-y-1">
          <div className="flex items-center justify-between">
            <span>• 단기 반등/과열:</span>
            <span className="text-amber-400 font-bold">RSI(4), RSI(2)</span>
          </div>
          <div className="flex items-center justify-between">
            <span>• 표준 스윙 지표:</span>
            <span className="text-gray-300 font-bold">RSI(14)</span>
          </div>
        </div>

        {/* Bottom Actions */}
        <div className="pt-2 border-t border-gray-800 flex items-center justify-between">
          <button
            type="button"
            onClick={onResetDefaults}
            className="text-[11px] text-gray-400 hover:text-amber-400 transition-colors"
          >
            기본값(4)으로 초기화
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded font-medium transition-colors"
          >
            완료
          </button>
        </div>
      </div>
    </div>
  );
});

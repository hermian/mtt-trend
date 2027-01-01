"use client";

// SPEC-MTT-016: 모바일 전용 헤더 (md:hidden)
// 좌측 햄버거(MTT Trend 메뉴) + 우측 햄버거(AVWAP 관심종목 드로어, 해당 탭 활성 시)

import { useEffect, useState } from "react";

interface MobileHeaderProps {
  onMenuOpen: () => void;
}

export function MobileHeader({ onMenuOpen }: MobileHeaderProps) {
  const [hasWatchlist, setHasWatchlist] = useState(false);

  useEffect(() => {
    const onMounted = (e: Event) => {
      const detail = (e as CustomEvent<{ mounted?: boolean }>).detail;
      setHasWatchlist(Boolean(detail?.mounted));
    };
    window.addEventListener("mtt:avwap-watchlist-mounted", onMounted);
    return () => window.removeEventListener("mtt:avwap-watchlist-mounted", onMounted);
  }, []);

  return (
    <header className="md:hidden fixed top-0 left-0 right-0 z-40 h-14 bg-gray-800 border-b border-gray-700 flex items-center justify-between px-3">
      <div className="flex items-center gap-2">
        <button
          onClick={onMenuOpen}
          aria-label="메뉴 열기"
          className="p-2 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors"
        >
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
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <span className="text-white font-bold text-sm">MTT Trend</span>
      </div>
      {hasWatchlist && (
        <button
          onClick={() => window.dispatchEvent(new Event("mtt:toggle-avwap-watchlist"))}
          aria-label="관심종목 열기"
          className="p-2 rounded-md text-cyan-300 hover:text-white hover:bg-gray-700 transition-colors"
        >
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
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
      )}
    </header>
  );
}

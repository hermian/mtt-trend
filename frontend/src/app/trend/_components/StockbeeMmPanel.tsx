"use client";

import { memo, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { api, StockbeeMmRow } from "@/lib/api";

const US_SHEET_ID = "1O6OhS7ciA8zwfycBfGPbP2fWJnR0pn2UUvFZVDP9jpE";

/** Stockbee 미국 MM 공개 시트 — 연도별 메인 gid (telegram_bot/stockbee_mm.py = 2026) */
export const STOCKBEE_MM_US_YEAR_GIDS: Record<number, number> = {
  2026: 1082103394,
  2025: 780188096,
  2024: 1146204629,
  2023: 632667710,
  2022: 1394777987,
  2021: 1981550515,
  2020: 2093835319,
  2019: 1089581064,
  2018: 280217788,
  2017: 1391207759,
  2016: 233732777,
  2015: 0,
  2014: 1622090416,
};

export function getStockbeeMmUsUrl(year: number): string {
  const gid = STOCKBEE_MM_US_YEAR_GIDS[year] ?? STOCKBEE_MM_US_YEAR_GIDS[2026];
  return `https://docs.google.com/spreadsheets/u/0/d/${US_SHEET_ID}/pubhtml/sheet?headers=false&gid=${gid}`;
}

export const STOCKBEE_MM_US_URL = getStockbeeMmUsUrl(2026);

type MarketTab = "kr_all" | "kospi" | "kosdaq" | "us";
/** "1y" = 최근 1년(한국) / 최신 연도 시트(미국) */
type Period = "1y" | number;

type CellTone =
  | "pink"
  | "lightgreen"
  | "red"
  | "green"
  | "us_pink"
  | "us_green"
  | "us_red"
  | "us_strong_green"
  | "none";

/** stockbee_mm.png / pandas styler와 동일한 CSS 색상 및 검은색 텍스트 */
const TONE_CLASS: Record<CellTone, string> = {
  none: "bg-white text-black",
  pink: "bg-[#ffc0cb] text-black",
  lightgreen: "bg-[#90ee90] text-black",
  red: "bg-[#ff0000] text-black",
  green: "bg-[#008000] text-black",
  us_pink: "bg-[#f4cccc] text-black",
  us_green: "bg-[#00ff00] text-black",
  us_red: "bg-[#e06666] text-black",
  us_strong_green: "bg-[#339966] text-black",
};

/** 미국 Stockbee 원본 Google Sheet(2026) 조건부 서식 규칙 */
function cellTonesUs(row: StockbeeMmRow): Record<string, CellTone> {
  const tones: Record<string, CellTone> = {};
  const boUp = row.bo_up ?? 0;
  const boDn = row.bo_dn ?? 0;
  const pairTone: CellTone = boDn > boUp ? "us_pink" : "us_green";
  tones.bo_up = pairTone;
  tones.bo_dn = pairTone;
  if (boUp >= 300) tones.bo_up = "us_strong_green";
  if (boDn >= 300) tones.bo_dn = "us_red";

  const r5 = row.five_d_r;
  if (r5 != null) {
    if (r5 >= 2) tones.five_d_r = "us_green";
    else if (r5 < 0.5) tones.five_d_r = "us_red";
  }

  const r10 = row.ten_d_r;
  if (r10 != null) {
    if (r10 >= 2) tones.ten_d_r = "us_green";
    else if (r10 <= 0.5) tones.ten_d_r = "us_red";
  }

  const qTone: CellTone =
    (row.q_dn_25p ?? 0) > (row.q_up_25p ?? 0) ? "us_red" : "us_green";
  tones.q_up_25p = qTone;
  tones.q_dn_25p = qTone;

  const mTone: CellTone =
    (row.m_dn_25p ?? 0) > (row.m_up_25p ?? 0) ? "us_red" : "us_green";
  tones.m_up_25p = mTone;
  tones.m_dn_25p = mTone;

  if ((row.m_up_50p ?? 0) >= 20) tones.m_up_50p = "us_red";
  if ((row.m_dn_50p ?? 0) >= 20) tones.m_dn_50p = "us_green";

  const d34Tone: CellTone =
    (row.d34_dn_13p ?? 0) > (row.d34_up_13p ?? 0) ? "us_red" : "us_green";
  tones.d34_up_13p = d34Tone;
  tones.d34_dn_13p = d34Tone;

  if ((row.t2108 ?? 0) >= 80) tones.t2108 = "us_red";
  else if ((row.t2108 ?? 100) < 20) tones.t2108 = "us_green";

  return tones;
}

/** stockbee_mm_pl.style_mm_dataframe 과 동일 규칙 */
function cellTones(row: StockbeeMmRow, strongThreshold = 150): Record<string, CellTone> {
  const tones: Record<string, CellTone> = {};
  const boUp = row.bo_up ?? 0;
  const boDn = row.bo_dn ?? 0;
  const pairTone: CellTone = boDn > boUp ? "pink" : "lightgreen";
  tones.bo_up = pairTone;
  tones.bo_dn = pairTone;
  if (boDn >= strongThreshold) tones.bo_dn = "red";
  if (boUp >= strongThreshold) tones.bo_up = "green";

  const r5 = row.five_d_r;
  if (r5 != null) {
    if (r5 >= 2) tones.five_d_r = "lightgreen";
    else if (r5 <= 0.5) tones.five_d_r = "red";
  }

  const r10 = row.ten_d_r;
  if (r10 != null) {
    if (r10 >= 2) tones.ten_d_r = "lightgreen";
    else if (r10 <= 0.5) tones.ten_d_r = "red";
  }

  const qTone: CellTone =
    (row.q_dn_25p ?? 0) > (row.q_up_25p ?? 0) ? "red" : "lightgreen";
  tones.q_up_25p = qTone;
  tones.q_dn_25p = qTone;

  const mTone: CellTone =
    (row.m_dn_25p ?? 0) > (row.m_up_25p ?? 0) ? "red" : "lightgreen";
  tones.m_up_25p = mTone;
  tones.m_dn_25p = mTone;

  if ((row.m_up_50p ?? 0) >= 10) tones.m_up_50p = "red";
  if ((row.m_dn_50p ?? 0) >= 10) tones.m_dn_50p = "lightgreen";

  const d34Tone: CellTone =
    (row.d34_dn_13p ?? 0) > (row.d34_up_13p ?? 0) * 1.2 ? "red" : "lightgreen";
  tones.d34_up_13p = d34Tone;
  tones.d34_dn_13p = d34Tone;

  if ((row.t2108 ?? 0) >= 80) tones.t2108 = "red";
  else if ((row.t2108 ?? 100) <= 20) tones.t2108 = "lightgreen";

  return tones;
}

function fmtInt(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "-";
  return Math.round(v).toString();
}

function fmt2(v: number | null | undefined): string {
  if (v == null || Number.isNaN(v)) return "-";
  return v.toFixed(2);
}

interface MmColumnDef {
  key: keyof StockbeeMmRow | "date";
  label: string;
  sub: string;
  tooltip: string;
  format: "int" | "2" | "date";
}

/** 미국 Stockbee Market Monitor 시트 기준 컬럼 순서 및 정의 */
function getColumns(market: MarketTab): MmColumnDef[] {
  const indexLabel =
    market === "us" ? "S&P 500" : market === "kosdaq" ? "KOSDAQ" : "KOSPI";
  const indexSub = market === "us" ? "S&P" : "S&P 대응";
  const indexTooltip =
    market === "us"
      ? "S&P 500 지수 종가"
      : market === "kosdaq"
        ? "KOSDAQ 지수 종가 (미국 시트 S&P 500 대응)"
        : "KOSPI 지수 종가 (미국 시트 S&P 500 대응)";

  return [
    {
      key: "date",
      label: "Date",
      sub: "날짜",
      tooltip: "거래일 (Date)",
      format: "date",
    },
    {
      key: "bo_up",
      label: "4% Plus Today",
      sub: "bo_up",
      tooltip: "Number of stocks up 4% plus today (당일 4% 이상 상승 종목 수)",
      format: "int",
    },
    {
      key: "bo_dn",
      label: "4% Down Today",
      sub: "bo_dn",
      tooltip: "Number of stocks down 4% plus today (당일 4% 이상 하락 종목 수)",
      format: "int",
    },
    {
      key: "five_d_r",
      label: "5 Day Ratio",
      sub: "5d_r",
      tooltip: "5 day ratio (5일 4% 돌파 상승/하락 누적 비율)",
      format: "2",
    },
    {
      key: "ten_d_r",
      label: "10 Day Ratio",
      sub: "10d_r",
      tooltip: "10 day ratio (10일 4% 돌파 상승/하락 누적 비율)",
      format: "2",
    },
    {
      key: "q_up_25p",
      label: "25%+ Quarter Up",
      sub: "q_up_25p",
      tooltip: "Number of stocks up 25% plus in a quarter (최근 1분기 25% 이상 상승 종목 수)",
      format: "int",
    },
    {
      key: "q_dn_25p",
      label: "25%+ Quarter Down",
      sub: "q_dn_25p",
      tooltip: "Number of stocks down 25% + in a quarter (최근 1분기 25% 이상 하락 종목 수)",
      format: "int",
    },
    {
      key: "m_up_25p",
      label: "25%+ Month Up",
      sub: "m_up_25p",
      tooltip: "Number of stocks up 25% + in a month (최근 1개월 25% 이상 상승 종목 수)",
      format: "int",
    },
    {
      key: "m_dn_25p",
      label: "25%+ Month Down",
      sub: "m_dn_25p",
      tooltip: "Number of stocks down 25% + in a month (최근 1개월 25% 이상 하락 종목 수)",
      format: "int",
    },
    {
      key: "m_up_50p",
      label: "50%+ Month Up",
      sub: "m_up_50p",
      tooltip: "Number of stocks up 50% + in a month (최근 1개월 50% 이상 상승 종목 수)",
      format: "int",
    },
    {
      key: "m_dn_50p",
      label: "50%+ Month Down",
      sub: "m_dn_50p",
      tooltip: "Number of stocks down 50% + in a month (최근 1개월 50% 이상 하락 종목 수)",
      format: "int",
    },
    {
      key: "d34_up_13p",
      label: "13%+ 34d Up",
      sub: "34d_up_13p",
      tooltip: "Number of stocks up 13% + in 34 days (최근 34일간 13% 이상 상승 종목 수)",
      format: "int",
    },
    {
      key: "d34_dn_13p",
      label: "13%+ 34d Down",
      sub: "34d_dn_13p",
      tooltip: "Number of stocks down 13% + in 34 days (최근 34일간 13% 이상 하락 종목 수)",
      format: "int",
    },
    {
      key: "stock_count",
      label: "Universe",
      sub: "주식수",
      tooltip: "Worden Common stock universe (상장 주식 수)",
      format: "int",
    },
    {
      key: "t2108",
      label: "T2108",
      sub: "40MA %",
      tooltip: "T2108 (% of stocks above 40SMA, 40일 이평선 상회 종목 비율)",
      format: "2",
    },
    {
      key: "kospi",
      label: indexLabel,
      sub: indexSub,
      tooltip: indexTooltip,
      format: "2",
    },
  ];
}

const KoreaTable = memo(function KoreaTable({
  rows,
  market,
}: {
  rows: StockbeeMmRow[];
  market: MarketTab;
}) {
  const columns = useMemo(() => getColumns(market), [market]);
  const rowsWithTones = useMemo(() => {
    return rows.map((row) => ({
      row,
      tones: market === "us" ? cellTonesUs(row) : cellTones(row),
    }));
  }, [rows, market]);

  if (rows.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-gray-300 p-12 text-center">
        <p className="text-sm text-gray-500">
          {market === "us"
            ? "데이터가 없습니다. `backend/scripts/sync_stockbee_mm_us.py` 실행으로 미국 DB를 채워야 합니다."
            : "데이터가 없습니다. marcap `job-stockbee --backfill` 후 일일 job이 DB를 채워야 합니다."}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-gray-300 bg-white shadow-sm">
      <table className="min-w-full text-xs font-sans border-collapse bg-white">
        <thead className="bg-white sticky top-0 z-10 shadow-sm">
          {/* 1단 그룹 헤더: 미국 원본 시트 분류 일치 */}
          <tr className="border-b border-gray-300 text-[11px] font-bold select-none">
            <th
              rowSpan={2}
              className="px-2.5 py-2 text-left text-black font-extrabold whitespace-nowrap border-r border-b border-gray-300 bg-gray-100 align-middle"
            >
              <div className="text-xs">Date</div>
              <div className="text-[10px] text-gray-500 font-normal">거래일</div>
            </th>
            <th
              colSpan={6}
              className="px-2 py-1.5 text-center text-cyan-950 bg-cyan-100 font-bold border-r border-b border-gray-300 tracking-tight"
            >
              Primary Breadth Indicators
            </th>
            <th
              colSpan={6}
              className="px-2 py-1.5 text-center text-yellow-950 bg-yellow-100 font-bold border-r border-b border-gray-300 tracking-tight"
            >
              Secondary Breadth Indicators
            </th>
            <th
              colSpan={3}
              className="px-2 py-1.5 text-center text-gray-800 bg-amber-50 font-bold border-b border-gray-300 tracking-tight"
            >
              Market / Breadth
            </th>
          </tr>

          {/* 2단 컬럼 헤더: 미국식 명칭 + 기존 약칭 병기 */}
          <tr className="border-b border-gray-300 bg-gray-50">
            {columns.slice(1).map((c) => (
              <th
                key={c.key}
                title={c.tooltip}
                className="px-2 py-1.5 text-right text-black font-semibold whitespace-nowrap border-r border-gray-300 last:border-r-0 hover:bg-gray-100 cursor-help transition-colors"
              >
                <div className="leading-tight text-[11px] font-bold text-gray-900">{c.label}</div>
                <div className="text-[10px] text-gray-500 font-mono font-normal leading-tight mt-0.5">{c.sub}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rowsWithTones.map(({ row, tones }) => {
            return (
              <tr key={row.date} className="border-b border-gray-200 hover:brightness-95">
                {columns.map((c) => {
                  const raw = row[c.key as keyof StockbeeMmRow];
                  const text =
                    c.format === "date"
                      ? String(raw ?? "-")
                      : c.format === "2"
                        ? fmt2(raw as number | null | undefined)
                        : fmtInt(raw as number | null | undefined);
                  const tone =
                    c.key === "date" ? "none" : tones[c.key] ?? "none";
                  return (
                    <td
                      key={c.key}
                      className={clsx(
                        "px-2.5 py-1.5 whitespace-nowrap tabular-nums border-r border-gray-200 last:border-r-0",
                        c.key === "date" ? "text-left font-bold text-black bg-white" : "text-right font-medium text-black",
                        TONE_CLASS[tone]
                      )}
                    >
                      {text}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});

const US_YEARS = Object.keys(STOCKBEE_MM_US_YEAR_GIDS)
  .map(Number)
  .sort((a, b) => b - a);

export function StockbeeMmPanel() {
  const [market, setMarket] = useState<MarketTab>("kr_all");
  const [period, setPeriod] = useState<Period>("1y");
  const [rows, setRows] = useState<StockbeeMmRow[]>([]);
  const [krYears, setKrYears] = useState<number[]>([]);
  const [usYears, setUsYears] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isKr = market !== "us";

  const yearOptions = useMemo(() => {
    if (market === "us") return usYears.length > 0 ? usYears : US_YEARS;
    return krYears.length > 0 ? krYears : US_YEARS;
  }, [market, krYears, usYears]);

  const usYear = useMemo(() => {
    if (typeof period === "number") return period;
    return (usYears.length > 0 ? usYears[0] : US_YEARS[0]) ?? 2026;
  }, [period, usYears]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const yearParam = typeof period === "number" ? period : undefined;
    const apiMarket =
      market === "us"
        ? "us"
        : market === "kospi"
          ? "kospi"
          : market === "kosdaq"
            ? "kosdaq"
            : "all";

    api
      .getStockbeeMm({ market: apiMarket, year: yearParam })
      .then((res) => {
        if (cancelled) return;
        setRows(res.data ?? []);
        if (res.years?.length) {
          if (market === "us") setUsYears(res.years);
          else setKrYears(res.years);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load Stockbee MM");
          setRows([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [market, period]);

  // 미국 탭에서 없는 연도가 선택된 경우 최신 연도로 보정
  useEffect(() => {
    if (market !== "us") return;
    if (period === "1y") return;
    if (!STOCKBEE_MM_US_YEAR_GIDS[period]) {
      setPeriod("1y");
    }
  }, [market, period]);

  return (
    <div className="w-full h-full flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-2 bg-gray-900/60 p-2 rounded-xl border border-gray-800">
          {(
            [
              { id: "kr_all" as const, label: "한국 전체" },
              { id: "kospi" as const, label: "KOSPI" },
              { id: "kosdaq" as const, label: "KOSDAQ" },
              { id: "us" as const, label: "미국" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setMarket(t.id)}
              className={clsx(
                "text-xs px-4 py-2 rounded-lg font-bold transition-all",
                market === t.id
                  ? "bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-500/20"
                  : "bg-gray-800 text-gray-400 hover:text-white"
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs text-gray-400">
          <span className="font-semibold uppercase tracking-wide">기간</span>
          <select
            value={period === "1y" ? "1y" : String(period)}
            onChange={(e) => {
              const v = e.target.value;
              setPeriod(v === "1y" ? "1y" : Number(v));
            }}
            className="bg-gray-800 text-gray-200 text-xs border border-gray-700 rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-blue-500"
          >
            <option value="1y">최근 1년</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}년
              </option>
            ))}
          </select>
        </label>

        {!loading && !error && (
          <span className="text-[11px] text-gray-500 font-mono">
            {rows.length}일
          </span>
        )}
        {!isKr && (
          <a
            href={getStockbeeMmUsUrl(usYear)}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto text-xs font-bold text-blue-400 hover:text-blue-300 bg-blue-900/20 px-3 py-1.5 rounded-lg border border-blue-900/30 transition-colors"
          >
            원본 열기 ↗
          </a>
        )}
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        {loading && (
          <p className="text-sm text-gray-500 py-12 text-center">로딩 중…</p>
        )}
        {error && (
          <p className="text-sm text-red-400 py-8 text-center">{error}</p>
        )}
        {!loading && !error && <KoreaTable rows={rows} market={market} />}
      </div>
    </div>
  );
}

"use client";

import React, { useEffect, useRef, useMemo, useState } from "react";
import {
  createChart,
  ColorType,
  CrosshairMode,
  LineSeries,
  AreaSeries,
  HistogramSeries,
  IChartApi,
  ISeriesApi,
  SeriesType,
  LineStyle,
} from "lightweight-charts";
import { useMacroData } from "@/hooks/useMacroData";
import type { MacroDataPoint } from "@/lib/api";
import {
  hpFilterSeries,
  HP_LAMBDA_DAILY,
  HP_LAMBDA_WEEKLY,
  HP_LAMBDA_MONTHLY,
} from "@/lib/hpFilter";

/** HP 장기추세·이탈도를 적용할 지수 (FinJump DSTOA005001 / DSTOA006001) */
const INDEX_HP_IDS = new Set(["sp500", "nasdaq100", "dow30", "kospi", "sox"]);

/** ISM PMI histogram: 확장(>=50) / 수축(<50) */
const ISM_EXPAND_COLOR = "#a855f7";
const ISM_CONTRACT_COLOR = "#f43f5e";

export type CategoryKey = "all" | "valuation" | "indices" | "rates" | "fx" | "commodities" | "economy" | "sentiment";

export const CATEGORIES: { key: CategoryKey; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "valuation", label: "밸류에이션" },
  { key: "indices", label: "주가지수" },
  { key: "rates", label: "금리/채권" },
  { key: "fx", label: "환율" },
  { key: "commodities", label: "원자재" },
  { key: "economy", label: "경기/경제" },
  { key: "sentiment", label: "심리/수급" },
];

const INDICATOR_CATEGORIES: Record<string, CategoryKey> = {
  sp500: "indices",
  nasdaq100: "indices",
  dow30: "indices",
  kospi: "indices",
  sox: "indices",

  us_2y: "rates",
  us_10y: "rates",
  us_10y_breakeven: "rates",
  us_30y: "rates",
  us_spread: "rates",
  kr_10y: "rates",
  fed_funds: "rates",
  bok_base: "rates",
  high_yield: "rates",

  usdkrw: "fx",
  usdjpy: "fx",
  usdcny: "fx",
  eurusd: "fx",
  dxy: "fx",

  wti: "commodities",
  brent: "commodities",
  wti_fred: "commodities",
  brent_fred: "commodities",
  copper: "commodities",
  gold: "commodities",
  silver: "commodities",

  m2: "economy",
  gdp: "economy",
  gdp_real: "economy",
  inv_gdp: "economy",
  unrate: "economy",
  cpi: "economy",
  core_cpi: "economy",
  sticky_cpi: "economy",
  ppi: "economy",
  core_ppi: "economy",
  ppi_all: "economy",
  pce: "economy",
  core_pce: "economy",
  wage_growth: "economy",
  eci: "economy",
  export_avg: "economy",
  ism_pmi: "economy",

  cnn_fgi: "sentiment",
  kr_fgi: "sentiment",
  vix: "sentiment",
  vkospi: "sentiment",
  pcr: "sentiment",
  move: "sentiment",
  vxsmh: "sentiment",
  vxn: "sentiment",
  credit_total: "sentiment",
  credit_kospi: "sentiment",
  credit_kosdaq: "sentiment",
  credit_total_pct: "sentiment",
  credit_kospi_pct: "sentiment",
  credit_kosdaq_pct: "sentiment",
  forced_sell: "sentiment",
  forced_sell_ratio: "sentiment",

  sp500_ey: "valuation",
  sp500_forward_pe: "valuation",
  sp500_forward_eps: "valuation",
  ndx_ey: "valuation",
  ndx_forward_pe: "valuation",
  fwd_dgs10: "valuation",
  risk_premium_pp: "valuation",
};

interface MacroChartProps {
  /** @deprecated 차트 높이는 컨테이너 flex 영역을 ResizeObserver로 측정합니다 */
  height?: number;
}

/** 선택 가능한 매크로 지표 정의 */
export interface IndicatorDef {
  id: keyof Omit<MacroDataPoint, "date">;
  label: string;
  color: string;
  area?: boolean;
  /** 월간 등 희소 지표 — 값 변경일만 Histogram (normalized 시 Line 폴백) */
  histogram?: boolean;
  raw: (v: number) => string;
  /** Y축 눈금자(Price Scale) 전용 포맷터 (생략 시 raw에서 수치/단위 추출 또는 scaleGroup 기본값 사용) */
  axis?: (v: number) => string;
  /** 지표 보충 설명/안내 (툴팁 및 범례용) */
  desc?: string;
  /** 같은 축을 공유할 그룹 (예: yield_pct는 동일한 % 우측 눈금자 공유) */
  scaleGroup?: string;
}

export const INDICATORS: IndicatorDef[] = [
  { id: "sp500", label: "S&P 500", color: "#38bdf8", area: true, raw: (v) => `SPX ${v.toFixed(0)}`, desc: "미국 대형주 500개 대표 지수" },
  { id: "nasdaq100", label: "NDX", color: "#22d3ee", raw: (v) => `NDX ${v.toFixed(0)}`, desc: "나스닥 100 지수 (기술주·혁신성장 중심)" },
  { id: "dow30", label: "Dow", color: "#60a5fa", raw: (v) => `DOW ${v.toFixed(0)}`, desc: "다우존스 30 산업평균지수 (우량 블루칩)" },
  { id: "kospi", label: "KOSPI", color: "#f87171", raw: (v) => `KOSPI ${v.toFixed(0)}`, desc: "한국 유가증권시장 대표 지수" },
  { id: "sox", label: "SOX", color: "#a855f7", raw: (v) => `SOX ${v.toFixed(0)}`, desc: "필라델피아 반도체 지수" },
  {
    id: "export_avg",
    label: "일평균수출",
    color: "#6366f1",
    raw: (v) => `수출 $${v.toFixed(1)}억`,
    desc: "한국 관세청 일평균 수출액 (억 달러, 주간 발표)",
  },
  {
    id: "ism_pmi",
    label: "ISM PMI",
    color: ISM_EXPAND_COLOR,
    histogram: true,
    raw: (v) => `ISM ${v.toFixed(1)}`,
    desc: "익월초 발표(전월치) → 참조월 매핑 (10월치는 11월초 발표)",
  },
  { id: "cnn_fgi", label: "CNN FGI", color: "#eab308", raw: (v) => `FGI ${v.toFixed(0)}`, desc: "CNN 공포 & 탐욕 지수 (0~100, 시장 심리)" },
  { id: "kr_fgi", label: "K FGI", color: "#f59e0b", raw: (v) => `KFGI ${v.toFixed(0)}`, desc: "한국 시장 공포 & 탐욕 지수 (0~100)" },
  { id: "high_yield", label: "HY Spread", color: "#f43f5e", raw: (v) => `HY ${v.toFixed(2)}%`, desc: "미국 하이일드 채권 스프레드 (신용 위험 프리미엄)" },
  { id: "vix", label: "VIX", color: "#a78bfa", raw: (v) => `VIX ${v.toFixed(1)}`, desc: "S&P 500 변동성 지수 (월가 공포 지수)" },
  { id: "vkospi", label: "VKOSPI", color: "#2dd4bf", raw: (v) => `VKOSPI ${v.toFixed(1)}`, desc: "코스피 200 변동성 지수 (한국 공포 지수)" },
  { id: "pcr", label: "PCR", color: "#fb923c", raw: (v) => `PCR ${v.toFixed(2)}`, desc: "풋/콜 비율 (Put/Call Ratio, 옵션 시장 심리)" },
  { id: "credit_total", label: "신용 합산", color: "#a855f7", raw: (v) => `총신용 ${v.toFixed(1)}조`, desc: "전체(코스피+코스닥) 신용융자 잔고 (조원)" },
  { id: "credit_kospi", label: "신용 KP", color: "#e879f9", raw: (v) => `KP신용 ${v.toFixed(1)}조`, desc: "코스피 신용융자 잔고 (조원, 레버리지 지표)" },
  { id: "credit_kosdaq", label: "신용 KQ", color: "#c026d3", raw: (v) => `KQ신용 ${v.toFixed(1)}조`, desc: "코스닥 신용융자 잔고 (조원, 중소형주 레버리지)" },
  { id: "credit_total_pct", label: "신용/시총", color: "#14b8a6", raw: (v) => `신용/시총 ${v.toFixed(2)}%`, desc: "전체(코스피+코스닥) 시가총액 대비 신용융자 잔고 비율 (%)" },
  { id: "credit_kospi_pct", label: "신용/시총 KP", color: "#10b981", raw: (v) => `KP신용 ${v.toFixed(2)}%`, desc: "코스피 시가총액 대비 신용융자 잔고 비율 (%)" },
  { id: "credit_kosdaq_pct", label: "신용/시총 KQ", color: "#84cc16", raw: (v) => `KQ신용 ${v.toFixed(2)}%`, desc: "코스닥 시가총액 대비 신용융자 잔고 비율 (%)" },
  { id: "forced_sell", label: "반대매매", color: "#ef4444", raw: (v) => `반대 ${v.toFixed(0)}억`, desc: "위탁매매 미수금 반대매매 금액 (억원, 일별 강제청산)" },
  { id: "forced_sell_ratio", label: "반대매매 %", color: "#fda4af", raw: (v) => `반대 ${v.toFixed(1)}%`, desc: "미수금 대비 반대매매 비중 (%)" },
  { id: "move", label: "MOVE", color: "#f472b6", raw: (v) => `MOVE ${v.toFixed(0)}`, desc: "미국 국채 변동성 지수 (채권시장 공포 지수)" },
  { id: "vxsmh", label: "VXSMH", color: "#d946ef", raw: (v) => `VXSMH ${v.toFixed(1)}`, desc: "반도체 ETF(SMH) 변동성 지수" },
  { id: "vxn", label: "VXN", color: "#38bdf8", raw: (v) => `VXN ${v.toFixed(1)}`, desc: "나스닥 100 변동성 지수" },
  { id: "us_2y", label: "US 2Y", color: "#60a5fa", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "미국 국채 2년물 금리 (단기 통화정책 기대 반영)" },
  { id: "us_10y", label: "US 10Y", color: "#818cf8", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "미국 국채 10년물 금리 (글로벌 벤치마크 장기금리)" },
  { id: "us_10y_breakeven", label: "10Y 기대인플레", color: "#ec4899", axis: (v) => `${v.toFixed(2)}%`, raw: (v) => `${v.toFixed(2)}%`, desc: "미국 10년 기대인플레이션율 (TIPS 스프레드, %)" },
  { id: "us_30y", label: "US 30Y", color: "#a5b4fc", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "미국 국채 30년물 금리 (초장기 국채)" },
  { id: "us_spread", label: "US 2-10", color: "#4ade80", axis: (v) => `${v.toFixed(2)}%`, raw: (v) => `${v.toFixed(2)}%`, desc: "미국 국채 장단기 금리차 (10년물 - 2년물 스프레드, 경기침체 선행)" },
  { id: "kr_10y", label: "KR 10Y", color: "#fbbf24", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "한국 국채 10년물 금리 (%)" },
  { id: "fed_funds", label: "Fed Funds", color: "#67e8f9", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "미국 연방기금 실효금리 (Fed 기준금리, %)" },
  { id: "bok_base", label: "BOK Base", color: "#fb7185", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "한국은행 기준금리 (%)" },
  { id: "sp500_ey", label: "S&P 선행 EY", color: "#3b82f6", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "S&P 500 12M 선행 이익수익률 (1/PER, FactSet 주간)" },
  { id: "fwd_dgs10", label: "미 국채 10년 (주간)", color: "#ef4444", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "미 국채 10년물 금리 (선행 EP 주간 매칭, %)" },
  { id: "ndx_ey", label: "나스닥 선행 EY", color: "#10b981", scaleGroup: "yield_pct", raw: (v) => `${v.toFixed(2)}%`, desc: "나스닥 100 선행 이익수익률 (dollarliquidity 주간, %)" },
  { id: "risk_premium_pp", label: "위험 프리미엄", color: "#f59e0b", raw: (v) => `${v.toFixed(2)}%p`, desc: "주식 위험프리미엄 (S&P 500 선행 EY - 미 국채 10년물, %p)" },
  { id: "sp500_forward_pe", label: "S&P 선행 PER", color: "#a855f7", raw: (v) => `${v.toFixed(1)}배`, desc: "S&P 500 12M 선행 PER (FactSet 주간)" },
  { id: "sp500_forward_eps", label: "S&P 선행 EPS", color: "#06b6d4", raw: (v) => `$${v.toFixed(2)}`, desc: "S&P 500 12M 선행 EPS ($)" },
  { id: "ndx_forward_pe", label: "나스닥 선행 PER", color: "#14b8a6", raw: (v) => `${v.toFixed(1)}배`, desc: "나스닥 100 선행 PER (dollarliquidity 주간)" },
  { id: "wti", label: "WTI", color: "#f97316", raw: (v) => `WTI $${v.toFixed(2)}`, desc: "WTI 원유 선물 가격 (배럴당 달러)" },
  { id: "brent", label: "Brent", color: "#ea580c", raw: (v) => `Brent $${v.toFixed(2)}`, desc: "브렌트유 선물 가격 (배럴당 달러)" },
  { id: "wti_fred", label: "WTI (FRED)", color: "#fdba74", raw: (v) => `WTI-F $${v.toFixed(2)}`, desc: "WTI 현물 가격 (FRED DCOILWTICO, 배럴당 달러)" },
  { id: "brent_fred", label: "Brent (FRED)", color: "#c2410c", raw: (v) => `Brent-F $${v.toFixed(2)}`, desc: "브렌트유 현물 가격 (FRED DCOILBRENTEU, 배럴당 달러)" },
  { id: "copper", label: "Copper", color: "#b45309", raw: (v) => `Copper $${v.toFixed(3)}`, desc: "구리 선물 가격 (파운드당 달러, 경기 선행 '닥터 코퍼')" },
  { id: "gold", label: "Gold", color: "#eab308", raw: (v) => `Gold $${v.toFixed(1)}`, desc: "금 선물 가격 (온스당 달러, 대표 안전자산)" },
  { id: "silver", label: "Silver", color: "#cbd5e1", raw: (v) => `Silver $${v.toFixed(2)}`, desc: "은 선물 가격 (온스당 달러, 산업재 겸 귀금속)" },
  { id: "m2", label: "US M2", color: "#06b6d4", raw: (v) => `M2 $${(v / 1000).toFixed(2)}T`, desc: "미국 광의통화 M2 (조 달러, 글로벌 유동성)" },
  { id: "gdp", label: "US GDP", color: "#8b5cf6", raw: (v) => `GDP $${(v / 1000).toFixed(2)}T`, desc: "미국 명목 GDP (조 달러, 분기)" },
  { id: "gdp_real", label: "US Real GDP", color: "#e879f9", raw: (v) => `rGDP $${(v / 1000).toFixed(2)}T`, desc: "미국 실질 GDP (조 달러, 2017년 기준, 분기)" },
  { id: "inv_gdp", label: "US I/GDP", color: "#2563eb", raw: (v) => `I/GDP ${v.toFixed(1)}%`, desc: "미국 GDP 대비 민간 국내총투자 비율 (설비·투자 활력, %)" },
  { id: "unrate", label: "실업률", color: "#14b8a6", raw: (v) => `실업률 ${v.toFixed(1)}%`, desc: "미국 비농업 실업률 (월간, %)" },
  { id: "cpi", label: "CPI", color: "#ef4444", raw: (v) => `CPI ${v.toFixed(2)}%`, desc: "미국 소비자물가지수 헤드라인 YoY % (월간)" },
  { id: "core_cpi", label: "CORE CPI", color: "#f97316", raw: (v) => `CORE ${v.toFixed(2)}%`, desc: "미국 근원 소비자물가지수 YoY % (식품·에너지 제외, 월간)" },
  { id: "sticky_cpi", label: "Sticky CPI", color: "#f59e0b", raw: (v) => `Sticky ${v.toFixed(2)}%`, desc: "미국 끈질긴 물가지수(Sticky CPI less Shelter) YoY % (주거비 제외)" },
  { id: "ppi", label: "PPI", color: "#10b981", raw: (v) => `PPI ${v.toFixed(2)}%`, desc: "미국 생산자물가지수 최종수요 YoY % (월간)" },
  { id: "core_ppi", label: "CORE PPI", color: "#06b6d4", raw: (v) => `CORE PPI ${v.toFixed(2)}%`, desc: "미국 근원 생산자물가지수 YoY % (식품·에너지 제외, 월간)" },
  { id: "ppi_all", label: "PPI (전품목)", color: "#84cc16", raw: (v) => `PPI전품목 ${v.toFixed(2)}%`, desc: "All Commodities 장기 시계열 (1947~)" },
  { id: "pce", label: "PCE", color: "#3b82f6", raw: (v) => `PCE ${v.toFixed(2)}%`, desc: "미국 개인소비지출(PCE) 물가지수 YoY % (월간)" },
  { id: "core_pce", label: "CORE PCE", color: "#8b5cf6", raw: (v) => `CORE PCE ${v.toFixed(2)}%`, desc: "Fed 공식 선호 인플레이션 지표" },
  { id: "wage_growth", label: "임금상승률", color: "#ec4899", raw: (v) => `임금 ${v.toFixed(2)}%`, desc: "민간 전업종 시간당 평균임금 YoY % (월간)" },
  { id: "eci", label: "ECI (고용비용)", color: "#6366f1", raw: (v) => `ECI ${v.toFixed(2)}%`, desc: "총보수(임금+복리후생) 고용비용지수 YoY % (Fed 중시, 분기)" },
  { id: "usdkrw", label: "USD/KRW", color: "#34d399", raw: (v) => `₩${v.toFixed(1)}`, desc: "원/달러 환율 (KRW per USD)" },
  { id: "usdjpy", label: "USD/JPY", color: "#a3e635", raw: (v) => `¥${v.toFixed(2)}`, desc: "엔/달러 환율 (JPY per USD)" },
  { id: "usdcny", label: "USD/CNY", color: "#facc15", raw: (v) => `¥${v.toFixed(3)}`, desc: "위안/달러 환율 (CNY per USD)" },
  { id: "eurusd", label: "EUR/USD", color: "#c084fc", raw: (v) => `€${v.toFixed(4)}`, desc: "유로/달러 환율 (USD per EUR)" },
  { id: "dxy", label: "DXY", color: "#94a3b8", raw: (v) => `DXY ${v.toFixed(2)}`, desc: "달러 인덱스 (주요 6개국 통화 대비 달러 가치)" },
];

const DEFAULT_SELECTED = new Set(["sp500", "high_yield", "cnn_fgi"]);

/** HY Spread 이동평균 창 (거래일) */
const HY_MA_WINDOW = 200;
/**
 * API 조회 시 표시 기간보다 앞에 붙일 캘린더 일수.
 * 200 거래일 ≈ 280캘린더 + 여유. HP 양끝 왜곡 완화에도 사용.
 */
const FETCH_WARMUP_DAYS = 320;

/** 기간 프리셋 (단일 선택, 공통 X축 시간 필터) */
type Period = string;
const PERIODS: Period[] = ["5D", "1M", "3M", "6M", "YTD", "1Y", "2Y", "5Y", "All"];

const START_DAYS: Record<string, number> = {
  "5D": 5, "1M": 30, "3M": 90, "6M": 180, "1Y": 365, "2Y": 730, "5Y": 1825,
};

/** 화면에 보여줄 기간의 시작일 */
function displayStartFor(period: Period): string | undefined {
  if (period === "All") return undefined;
  if (period === "YTD") {
    const now = new Date();
    return `${now.getFullYear()}-01-01`;
  }
  const d = new Date();
  d.setDate(d.getDate() - START_DAYS[period]);
  return d.toISOString().slice(0, 10);
}

/** MA/HP 워밍업을 포함한 API 조회 시작일 */
function fetchStartFor(period: Period): string | undefined {
  const display = displayStartFor(period);
  if (!display) return undefined;
  const d = new Date(display + "T00:00:00");
  d.setDate(d.getDate() - FETCH_WARMUP_DAYS);
  return d.toISOString().slice(0, 10);
}

function getVal(id: IndicatorDef["id"], p: MacroDataPoint): number | undefined {
  return p[id] as number | undefined;
}

interface TimePoint {
  time: string;
  value: number;
}

function sliceFrom(data: TimePoint[], fromTime?: string): TimePoint[] {
  if (!fromTime) return data;
  return data.filter((p) => p.time >= fromTime);
}

interface LegendValue {
  value: number;
  /** 실제 관측일 — 호버 시점과 다르면 범례에 as-of 날짜로 표기 */
  date: string;
}

/**
 * 특정 시점에서 선택된 지표들의 값 맵 구성 (호버/최신 범례).
 * 신용잔고·반대매매처럼 발표가 늦는 지표는 해당 시점에 값이 없으므로
 * 그 이전 마지막 관측값으로 폴백하고 실제 관측일을 함께 기록한다.
 */
function collectValuesFor(
  data: FakePoint[],
  idx: number,
  ids: IndicatorDef[],
): Record<string, LegendValue> {
  const out: Record<string, LegendValue> = {};
  ids.forEach((ind) => {
    for (let i = idx; i >= 0; i--) {
      const v = getVal(ind.id, data[i]);
      if (v != null) {
        out[ind.id] = { value: v, date: data[i].date };
        break;
      }
    }
  });
  return out;
}

/** HP 이탈도 맵 (이미 계산된 deviation 맵에서 해당 시각 값 추출) */
function collectHpDevAt(
  time: string,
  hpDevById: Map<string, Map<string, number>>,
): Record<string, number> | undefined {
  if (hpDevById.size === 0) return undefined;
  const out: Record<string, number> = {};
  hpDevById.forEach((map, id) => {
    const hit = map.get(time);
    if (hit !== undefined) out[id] = hit;
  });
  return Object.keys(out).length ? out : undefined;
}

/** raw → 표시용(정규화 시 기준=display 첫값) */
function toDisplayScale(pts: TimePoint[], base?: number): TimePoint[] {
  if (base == null || base === 0) return pts;
  return pts.map((p) => ({ time: p.time, value: (p.value / base) * 100 }));
}

function toIsmHistogramData(
  pts: TimePoint[],
): { time: string; value: number; color: string }[] {
  return pts.map((p) => ({
    time: p.time,
    value: p.value,
    color: p.value >= 50 ? ISM_EXPAND_COLOR : ISM_CONTRACT_COLOR,
  }));
}

/**
 * 시리즈에 원본·MA·HP 반영.
 * fullPts로 MA/HP를 계산한 뒤 displayStart 이후만 그려 앞구간 잘림을 막는다.
 */
function applySeriesData(
  ind: IndicatorDef,
  series: {
    main: ISeriesApi<SeriesType>;
    ma?: ISeriesApi<SeriesType>;
    hpTrend?: ISeriesApi<SeriesType>;
    hpDev?: ISeriesApi<SeriesType>;
  },
  fullPts: FakePoint[],
  displayStart: string | undefined,
  normalized: boolean,
  hpEnabled: boolean,
  timeframe: Timeframe = "daily",
  anchorTime?: string,
): TimePoint[] | undefined {
  const fullRaw = buildSeries(ind.id, fullPts);
  const useHistogram = !!ind.histogram && !normalized;
  // Histogram은 일별 ffill을 그대로 그려 인접 bar가 월 단위 블록으로 보이게 함.
  // (월 1포인트만 쓰면 일봉 축에서 bar가 하루 폭으로 너무 얇음)
  const displayRaw = sliceFrom(fullRaw, displayStart);
  let base: number | undefined;
  if (normalized && displayRaw.length) {
    if (anchorTime) {
      let candidate = displayRaw.find((p) => p.time === anchorTime);
      if (!candidate) {
        for (let i = displayRaw.length - 1; i >= 0; i--) {
          if (displayRaw[i].time <= anchorTime) {
            candidate = displayRaw[i];
            break;
          }
        }
      }
      base = candidate?.value ?? displayRaw[0].value;
    } else {
      base = displayRaw[0].value;
    }
  }

  if (useHistogram) {
    series.main.setData(toIsmHistogramData(displayRaw) as any);
  } else {
    series.main.setData(toDisplayScale(displayRaw, base) as any);
  }

  if (series.ma) {
    const maWindow = timeframe === "weekly" ? 40 : timeframe === "monthly" ? 10 : HY_MA_WINDOW;
    const maFull = movingAverage(fullRaw, maWindow);
    series.ma.setData(toDisplayScale(sliceFrom(maFull, displayStart), base) as any);
  }

  if (hpEnabled && INDEX_HP_IDS.has(ind.id) && series.hpTrend && fullRaw.length >= 4) {
    const lambda =
      timeframe === "weekly"
        ? HP_LAMBDA_WEEKLY
        : timeframe === "monthly"
        ? HP_LAMBDA_MONTHLY
        : HP_LAMBDA_DAILY;
    const { trend, deviation } = hpFilterSeries(fullRaw, lambda);
    series.hpTrend.setData(toDisplayScale(sliceFrom(trend, displayStart), base) as any);
    const displayDev = sliceFrom(deviation, displayStart);
    if (series.hpDev) series.hpDev.setData(displayDev as any);
    return displayDev;
  }
  return undefined;
}

/** 시계열 raw 변환 (정규화는 applySeriesData에서 display 기준으로 처리) */
function buildSeries(key: IndicatorDef["id"], points: FakePoint[]): TimePoint[] {
  return points
    .map((p) => ({ time: p.time, raw: getVal(key, p as MacroDataPoint) as number }))
    .filter((r) => r.raw != null && !Number.isNaN(r.raw))
    .map((r) => ({ time: r.time, value: r.raw }));
}

/** window일 이동평균 */
function movingAverage(data: TimePoint[], window: number): TimePoint[] {
  const out: TimePoint[] = [];
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    sum += data[i].value;
    if (i >= window) sum -= data[i - window].value;
    if (i >= window - 1) out.push({ time: data[i].time, value: sum / window });
  }
  return out;
}

/* 호버 범례에 실제 날짜 time을 매핑하기 위한 어댑터 */
export type FakePoint = MacroDataPoint & { time: string };

export type Timeframe = "daily" | "weekly" | "monthly";

export const TIMEFRAMES: { id: Timeframe; label: string }[] = [
  { id: "daily", label: "일" },
  { id: "weekly", label: "주" },
  { id: "monthly", label: "월" },
];

/** UTC 기준 월요일 날짜 계산 (타임존 왜곡 방지) */
export function getWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 (Sun) .. 6 (Sat)
  const diff = dt.getUTCDate() - day + (day === 0 ? -6 : 1);
  dt.setUTCDate(diff);
  return dt.toISOString().slice(0, 10);
}

/** 일/주/월 단위 리샘플링: 주/월간 마지막 거래일 관측치 기준 */
export function resampleMacroData(points: FakePoint[], timeframe: Timeframe): FakePoint[] {
  if (timeframe === "daily" || points.length === 0) return points;

  const resampled: FakePoint[] = [];
  let currentKey: string | null = null;
  let lastPoint: FakePoint | null = null;

  for (const p of points) {
    const key = timeframe === "weekly" ? getWeekKey(p.date) : p.date.slice(0, 7);
    if (key !== currentKey) {
      if (lastPoint) resampled.push(lastPoint);
      currentKey = key;
      lastPoint = { ...p };
    } else if (lastPoint) {
      const target = lastPoint as unknown as Record<string, unknown>;
      for (const [k, v] of Object.entries(p)) {
        if (v != null) target[k] = v;
      }
    }
  }
  if (lastPoint) {
    resampled.push(lastPoint);
  }
  return resampled;
}

interface HoveredData {
  time: string;
  values: Record<string, LegendValue>;
  /** HP 이탈도 (지수/추세×100), 키는 지표 id */
  hpDev?: Record<string, number>;
  /** 현재 호버 시점의 원본 데이터 포인트 */
  point?: FakePoint;
}

export const MacroChart: React.FC<MacroChartProps> = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  /** 레이아웃 폭을 받는 셸 — 차트 호스트와 분리해 ResizeObserver가 실제 가용 폭을 읽게 함 */
  const shellRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<
    Map<
      string,
      {
        main: ISeriesApi<SeriesType>;
        ma?: ISeriesApi<SeriesType>;
        hpTrend?: ISeriesApi<SeriesType>;
        hpDev?: ISeriesApi<SeriesType>;
      }
    >
  >(new Map());
  const chartDataRef = useRef<FakePoint[] | null>(null);
  const dateIndexMapRef = useRef<Map<string, number>>(new Map());
  const lastHoveredTimeRef = useRef<any>(null);
  /** MA/HP 계산용 전체(워밍업 포함) 데이터 */
  const fullDataRef = useRef<FakePoint[] | null>(null);
  /** 호버 범례용 HP 이탈도 캐시 (차트 재생성·데이터 갱신 시 갱신) */
  const hpDevCacheRef = useRef<Map<string, Map<string, number>>>(new Map());
  const displayStartRef = useRef<string | undefined>(undefined);
  const anchorRef = useRef<string | null>(null);
  const applyingRef = useRef<boolean>(false);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [anchorDate, setAnchorDate] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("Initializing...");
  const [hoveredData, setHoveredData] = useState<HoveredData | null>(null);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [selected, setSelected] = useState<Set<string>>(DEFAULT_SELECTED);
  const [period, setPeriod] = useState<Period>("2Y");
  const [timeframe, setTimeframe] = useState<Timeframe>("daily");
  const [normalized, setNormalized] = useState<boolean>(false);
  /** HP 필터 ON — 지수에 장기추세 오버레이 + 이탈 패널 (FinJump DSTOA005001/6001) */
  const [hpEnabled, setHpEnabled] = useState<boolean>(true);
  const [selectedCategory, setSelectedCategory] = useState<CategoryKey>("all");
  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(true);
  /** 셸 크기 추적 — 폭/높이가 바뀌면 차트 재생성 (고정 height prop은 컨트롤 바 확장 시 잘림) */
  const [chartWidth, setChartWidth] = useState(0);
  const [chartHeight, setChartHeight] = useState(0);

  useEffect(() => {
    const checkMobile = () => {
      const mobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      setIsMobile(mobile);
    };
    checkMobile();
  }, []);

  /* 레이아웃 폭·높이 추적 — 컨트롤 바 줄 수 변화에도 차트 영역이 남은 공간에 맞춤 */
  useEffect(() => {
    const shell = shellRef.current;
    const outer = containerRef.current;
    if (!shell) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const publish = () => {
      const rect = shell.getBoundingClientRect();
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (w >= 10) setChartWidth((prev) => (Math.abs(prev - w) <= 1 ? prev : w));
      if (h >= 10) setChartHeight((prev) => (Math.abs(prev - h) <= 1 ? prev : h));
    };
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(publish, 50);
    };
    publish();
    const ro = new ResizeObserver(schedule);
    ro.observe(shell);
    if (outer) ro.observe(outer);
    window.addEventListener("resize", schedule);
    return () => {
      if (timer) clearTimeout(timer);
      ro.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, []);

  const displayStart = useMemo(() => displayStartFor(period), [period]);
  const fetchStart = useMemo(() => fetchStartFor(period), [period]);
  const { data: chartData, isLoading, error, isFetching } = useMacroData(fetchStart);

  const fullFormattedData = useMemo<FakePoint[]>(() => {
    if (!chartData || !chartData.data) return [];
    const sorted = [...chartData.data]
      .sort((a, b) => (a.date > b.date ? 1 : -1))
      .map((p) => ({ ...p, time: p.date }));
    return resampleMacroData(sorted, timeframe);
  }, [chartData, timeframe]);

  /** 화면에 그릴 구간 (워밍업 제외) */
  const formattedData = useMemo<FakePoint[]>(() => {
    if (!displayStart) return fullFormattedData;
    return fullFormattedData.filter((p) => p.time >= displayStart);
  }, [fullFormattedData, displayStart]);

  useEffect(() => {
    displayStartRef.current = displayStart;
    if (fullFormattedData.length > 0) fullDataRef.current = fullFormattedData;
    if (formattedData.length > 0) {
      chartDataRef.current = formattedData;
      const map = new Map<string, number>();
      formattedData.forEach((p, idx) => map.set(p.time, idx));
      dateIndexMapRef.current = map;
      lastHoveredTimeRef.current = null;
    }
  }, [fullFormattedData, formattedData, displayStart]);

  const activeIndicators = useMemo(
    () => INDICATORS.filter((i) => selected.has(i.id)),
    [selected],
  );

  const activeIndicatorsRef = useRef<IndicatorDef[]>(activeIndicators);
  activeIndicatorsRef.current = activeIndicators;
  const normalizedRef = useRef<boolean>(normalized);
  normalizedRef.current = normalized;
  const hpEnabledRef = useRef<boolean>(hpEnabled);
  hpEnabledRef.current = hpEnabled;
  const timeframeRef = useRef<Timeframe>(timeframe);
  timeframeRef.current = timeframe;

  const filteredIndicators = useMemo(() => {
    if (selectedCategory === "all") return INDICATORS;
    return INDICATORS.filter((ind) => INDICATOR_CATEGORIES[ind.id] === selectedCategory);
  }, [selectedCategory]);

  const scrollToLatest = () => {
    if (!chartRef.current) return;
    try {
      anchorRef.current = null;
      setAnchorDate(null);
      chartRef.current.timeScale().fitContent();
    } catch {
      /* empty */
    }
  };

  const handlePeriodChange = (p: Period) => {
    anchorRef.current = null;
    setAnchorDate(null);
    setPeriod(p);
    setTimeout(() => scrollToLatest(), 50);
    setTimeout(() => scrollToLatest(), 300);
  };

  /* 차트 + 시리즈 재구성 (지표/정규화/폭 변경 시 재생성 → 폭 불일치 원천 제거) */
  useEffect(() => {
    const shell = shellRef.current;
    const host = hostRef.current;
    if (!shell || !host || chartWidth < 10 || chartHeight < 10) return;

    setStatus("Building Charts...");
    seriesRef.current.clear();
    host.replaceChildren();

    const initialW = chartWidth;
    const initialH = chartHeight;

    const chart = createChart(host, {
      autoSize: false,
      width: initialW,
      height: initialH,
      layout: {
        background: { type: ColorType.Solid, color: "#0f172a" },
        textColor: "#cbd5e1",
        fontFamily: "Inter, system-ui, -apple-system, sans-serif",
      },
      grid: { vertLines: { color: "#1e293b" }, horzLines: { color: "#1e293b" } },
      timeScale: {
        visible: true,
        borderColor: "#334155",
        rightOffset: 8,
        barSpacing: 6,
        timeVisible: false,
      },
      rightPriceScale: {
        borderColor: "#334155",
        scaleMargins: { top: 0.1, bottom: 0.1 },
        autoScale: true,
        visible: true,
      },
      leftPriceScale: {
        borderColor: "#334155",
        scaleMargins: { top: 0.1, bottom: 0.1 },
        autoScale: true,
        visible: true,
      },
      handleScale: isMobile
        ? { pinch: true, mouseWheel: false, axisPressedMouseMove: false }
        : { axisPressedMouseMove: true, pinch: true, mouseWheel: true },
      handleScroll: isMobile ? { horzTouchDrag: true, vertTouchDrag: false } : true,
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { labelVisible: true, color: "#64748b", width: 1, style: 1 },
        horzLine: { color: "#64748b", width: 1, style: 1 },
      },
    });
    chartRef.current = chart;

    const hpActiveIndices = hpEnabled
      ? activeIndicators.filter((i) => INDEX_HP_IDS.has(i.id))
      : [];
    const showHpPane = hpActiveIndices.length > 0;

    // 이탈도 패널 (FinJump DSTOA006001) — 지수 HP ON일 때만
    let hpDevPaneIndex = 0;
    if (showHpPane) {
      const mainPane = chart.panes()[0];
      mainPane.setStretchFactor(3);
      const devPane = chart.addPane(true);
      devPane.setStretchFactor(1);
      hpDevPaneIndex = devPane.paneIndex();
    }

    const hpDevCache = hpDevCacheRef.current;
    hpDevCache.clear();

    const publishHover = (idx: number | undefined) => {
      const arr = chartDataRef.current;
      if (idx == null || !arr || idx < 0 || idx >= arr.length) {
        setHoveredData(null);
        return;
      }
      const pt = arr[idx];
      setHoveredData({
        time: pt.date,
        values: collectValuesFor(arr, idx, activeIndicators),
        hpDev: collectHpDevAt(pt.time, hpDevCacheRef.current),
        point: pt,
      });
    };

    // 호버 시 범례 갱신
    chart.subscribeCrosshairMove((param) => {
      const arr = chartDataRef.current;
      if (!param.time || !param.point || param.point.x < 0) {
        if (lastHoveredTimeRef.current !== null) {
          lastHoveredTimeRef.current = null;
          publishHover(arr && arr.length ? arr.length - 1 : undefined);
        }
        return;
      }
      if (param.time === lastHoveredTimeRef.current) return;
      lastHoveredTimeRef.current = param.time;
      const idx = dateIndexMapRef.current.get(param.time as string);
      publishHover(idx);
    });

    // 정규화된 시리즈는 공통 % 축(right)에, raw는 각자 고유 스케일(scaleGroup 일치 시 공유)에 배치
    const groupScaleMap = new Map<string, string>();
    let overlayCounter = 2;

    activeIndicators.forEach((ind, i) => {
      let scaleId = "right";
      if (!normalized) {
        if (ind.scaleGroup) {
          if (!groupScaleMap.has(ind.scaleGroup)) {
            const assigned = i === 0 ? "right" : i === 1 ? "left" : `macro_overlay_${overlayCounter++}`;
            groupScaleMap.set(ind.scaleGroup, assigned);
          }
          scaleId = groupScaleMap.get(ind.scaleGroup)!;
        } else {
          scaleId = i === 0 ? "right" : i === 1 ? "left" : `macro_overlay_${overlayCounter++}`;
        }
      }

      const isArea = !!ind.area && !normalized; // 면적은 raw 상태에서만 가독성 있음
      const isHistogram = !!ind.histogram && !normalized;
      const formatter = normalized
        ? (v: number) => `${v.toFixed(1)}%`
        : ind.scaleGroup === "yield_pct"
          ? (v: number) => `${v.toFixed(2)}%`
          : ind.axis
            ? ind.axis
            : (v: number) => {
                const s = ind.raw(v);
                const m = s.match(/(?:[$₩¥€]|[-+]?\d).*$/);
                return m ? m[0] : s;
              };
      const commonOpts: any = {
        color: ind.color,
        lineWidth: 2,
        priceLineVisible: false,
        priceScaleId: scaleId,
        priceFormat: { type: "custom", formatter },
      };

      const main = isHistogram
        ? chart.addSeries(HistogramSeries, {
            priceLineVisible: false,
            priceScaleId: scaleId,
            priceFormat: { type: "custom", formatter },
            base: 0,
          })
        : isArea
          ? chart.addSeries(AreaSeries, {
              ...commonOpts,
              topColor: `${ind.color}40`,
              bottomColor: `${ind.color}00`,
            })
          : chart.addSeries(LineSeries, commonOpts);

      if (!normalized && scaleId !== "right") {
        chart.priceScale(scaleId).applyOptions({
          autoScale: true,
          scaleMargins: { top: 0.15, bottom: 0.15 },
        });
      }

      // ISM PMI: 확장/수축 기준선 50 (축 라벨은 차트 안을 가리므로 숨김)
      if (ind.id === "ism_pmi" && !normalized) {
        main.createPriceLine({
          price: 50,
          color: "#94a3b8",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: false,
          title: "",
        });
      }

      // KOSDAQ 신용잔고/시총 위험 기준선 2% (telegram_bot 신용공여 차트와 동일)
      if (ind.id === "credit_kosdaq_pct" && !normalized) {
        main.createPriceLine({
          price: 2,
          color: "#22c55e",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "",
        });
      }

      // CNN / K FGI 고정 0~100 범위
      if ((ind.id === "cnn_fgi" || ind.id === "kr_fgi") && !normalized) {
        main.applyOptions({
          autoscaleInfoProvider: () => ({
            priceRange: { minValue: 0, maxValue: 100 },
          }),
        });
        main.createPriceLine({
          price: 75, color: "#ef4444", lineWidth: 1, lineStyle: LineStyle.Dashed,
          axisLabelVisible: true, title: "",
        });
        main.createPriceLine({
          price: 25, color: "#3b82f6", lineWidth: 1, lineStyle: LineStyle.Dashed,
          axisLabelVisible: true, title: "",
        });
      }

      // 하이일드 스프레드 200일 이동평균 (HP 추세와 동일: 분홍 점선)
      let ma: ISeriesApi<SeriesType> | undefined;
      if (ind.id === "high_yield") {
        ma = chart.addSeries(LineSeries, {
          color: "#f472b6",
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          priceScaleId: scaleId,
          priceFormat: { type: "custom", formatter },
        });
      }

      // HP 장기추세 (FinJump DSTOA005001: 지수 + 분홍/점선 추세)
      let hpTrend: ISeriesApi<SeriesType> | undefined;
      let hpDev: ISeriesApi<SeriesType> | undefined;
      if (hpEnabled && INDEX_HP_IDS.has(ind.id)) {
        const isPrimaryHp = hpActiveIndices[0]?.id === ind.id;
        hpTrend = chart.addSeries(LineSeries, {
          // FinJump DSTOA005001 분홍 추세 — 첫 지수만 분홍, 나머지는 지표색 점선
          color: isPrimaryHp ? "#f472b6" : ind.color,
          lineWidth: isPrimaryHp ? 2 : 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          priceScaleId: scaleId,
          priceFormat: { type: "custom", formatter },
        });
        if (showHpPane) {
          hpDev = chart.addSeries(
            LineSeries,
            {
              color: ind.color,
              lineWidth: 2,
              priceLineVisible: false,
              priceScaleId: "right",
              priceFormat: {
                type: "custom",
                formatter: (v: number) => `${v.toFixed(1)}`,
              },
            },
            hpDevPaneIndex,
          );
          // 기준선 100 (추세 일치)
          if (hpActiveIndices[0]?.id === ind.id) {
            hpDev.createPriceLine({
              price: 100,
              color: "#64748b",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: false,
              title: "",
            });
          }
        }
      }

      seriesRef.current.set(ind.id, { main, ma, hpTrend, hpDev });
    });

    // 구성 직후 현재 데이터를 즉시 반영 (full로 MA/HP 계산 → display 구간만 표시)
    const fullPts = fullDataRef.current || [];
    const displayPts = chartDataRef.current || [];
    const dStart = displayStartRef.current;
    activeIndicators.forEach((ind) => {
      const series = seriesRef.current.get(ind.id);
      if (!series) return;
      const deviation = applySeriesData(ind, series, fullPts, dStart, normalized, hpEnabled, timeframe);
      if (deviation) {
        const m = new Map<string, number>();
        deviation.forEach((d) => m.set(d.time, d.value));
        hpDevCache.set(ind.id, m);
      }
    });

    setStatus("Ready");
    const last = displayPts[displayPts.length - 1];
    if (last) {
      setHoveredData({
        time: last.date,
        values: collectValuesFor(displayPts, displayPts.length - 1, activeIndicators),
        hpDev: collectHpDevAt(last.time, hpDevCacheRef.current),
        point: last,
      });
    }

    // 정규화 모드 시 화면 이동(패닝/줌) 후 가시 영역 좌측 첫 날짜(t0) 기준 100% 동적 재기준 (출발선 일치)
    const onRangeChange = () => {
      if (applyingRef.current || !normalizedRef.current) return;
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      settleTimerRef.current = setTimeout(() => {
        const c = chartRef.current;
        if (!c || applyingRef.current || !normalizedRef.current) return;
        const logical = c.timeScale().getVisibleLogicalRange();
        if (!logical) return;

        const pts = chartDataRef.current;
        if (!pts || pts.length === 0) return;

        const fromIdx = Math.max(0, Math.min(pts.length - 1, Math.round(logical.from)));
        const t0 = pts[fromIdx]?.time;
        if (!t0 || t0 === anchorRef.current) return;

        anchorRef.current = t0;
        setAnchorDate(t0);

        applyingRef.current = true;
        const currentFullPts = fullDataRef.current || [];
        const currentDStart = displayStartRef.current;
        const cache = hpDevCacheRef.current;

        activeIndicatorsRef.current.forEach((ind) => {
          const s = seriesRef.current.get(ind.id);
          if (!s) return;
          const deviation = applySeriesData(
            ind,
            s,
            currentFullPts,
            currentDStart,
            true,
            hpEnabledRef.current,
            timeframeRef.current,
            t0,
          );
          if (deviation) {
            const m = new Map<string, number>();
            deviation.forEach((d) => m.set(d.time, d.value));
            cache.set(ind.id, m);
          }
        });

        c.timeScale().setVisibleLogicalRange(logical);
        try {
          c.priceScale("right").applyOptions({ autoScale: true });
        } catch {
          /* ignore */
        }
        requestAnimationFrame(() => {
          applyingRef.current = false;
        });
      }, 150);
    };

    chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);

    setTimeout(() => scrollToLatest(), 50);
    return () => {
      if (settleTimerRef.current) clearTimeout(settleTimerRef.current);
      try {
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
      } catch {
        /* ignore */
      }
      // cleanup에서만 remove — effect 시작 시 재호출하면 disposed 차트 이중 제거로 크래시남
      chart.remove();
      if (chartRef.current === chart) chartRef.current = null;
      seriesRef.current.clear();
    };

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, normalized, isMobile, chartWidth, chartHeight, hpEnabled, displayStart, timeframe]);

  /* 데이터 갱신 시 기존 시리즈에 반영 */
  useEffect(() => {
    if (formattedData.length === 0 || seriesRef.current.size === 0) return;
    const hpDevCache = hpDevCacheRef.current;
    hpDevCache.clear();
    activeIndicators.forEach((ind) => {
      const series = seriesRef.current.get(ind.id);
      if (!series) return;
      const deviation = applySeriesData(
        ind,
        series,
        fullFormattedData,
        displayStart,
        normalized,
        hpEnabled,
        timeframe,
        anchorRef.current ?? undefined,
      );
      if (deviation) {
        const m = new Map<string, number>();
        deviation.forEach((d) => m.set(d.time, d.value));
        hpDevCache.set(ind.id, m);
      }
    });

    const last = formattedData[formattedData.length - 1];
    if (last) {
      setHoveredData({
        time: last.date,
        values: collectValuesFor(formattedData, formattedData.length - 1, activeIndicators),
        hpDev: collectHpDevAt(last.time, hpDevCache),
        point: last,
      });
    }

    setTimeout(() => scrollToLatest(), 100);
    setTimeout(() => scrollToLatest(), 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formattedData, fullFormattedData, displayStart, timeframe]);

  const toggleIndicator = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex flex-col w-full ${isMobile ? "min-h-[580px] h-[calc(100dvh-8rem)]" : "min-h-[720px] h-[750px]"} bg-slate-900 overflow-hidden border border-slate-800 rounded-xl shadow-2xl`}
    >
      {/* Control bar */}
      <div className="px-3 py-1.5 md:px-4 md:py-2 border-b border-slate-800 bg-slate-800/40 flex flex-col gap-1.5 md:gap-2 shrink-0">
        <div className="flex items-center justify-between gap-2 min-w-0 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <div className={`w-2.5 h-2.5 shrink-0 rounded-full ${isLoading || isFetching ? "bg-blue-500 animate-pulse" : error ? "bg-red-500" : "bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.8)]"}`}></div>
            <h3 className="font-bold text-slate-200 text-sm uppercase tracking-tighter truncate">
              Macro & Sentiment Analytics
            </h3>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setIsPickerOpen((v) => !v)}
              className="text-[9px] md:text-[10px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-blue-400 font-bold border border-slate-700 flex items-center gap-1 transition-all"
            >
              지표 선택 ({selected.size}) {isPickerOpen ? "▲" : "▼"}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelected(new Set(["sp500_ey", "fwd_dgs10", "ndx_ey"]));
                setNormalized(false);
                setPeriod("1Y");
                anchorRef.current = null;
                setAnchorDate(null);
                setTimeout(() => scrollToLatest(), 50);
              }}
              className="text-[9px] md:text-[10px] px-2 py-0.5 rounded bg-blue-950/70 hover:bg-blue-900/90 text-blue-300 font-bold border border-blue-600/70 flex items-center gap-1 transition-all shadow-sm"
              title="FactSet S&P 500 선행 이익수익률 vs 미 국채 10년물 vs 나스닥 100 선행 이익수익률 프리셋"
            >
              📈 선행 EY vs 국채 10Y
            </button>
            <div className="flex items-center gap-1" role="group" aria-label="Period">
              {PERIODS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handlePeriodChange(p)}
                  className={`text-[9px] px-2 py-0.5 rounded border font-bold tracking-tighter uppercase transition-all ${
                    period === p
                      ? "bg-blue-600 text-white border-blue-500"
                      : "bg-slate-700 hover:bg-slate-600 text-slate-300 border-slate-600"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
            {/* 타임프레임 (일 / 주 / 월) */}
            <div className="flex items-center gap-1" role="group" aria-label="Timeframe">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  className={`text-[9px] px-2 py-0.5 rounded border font-bold tracking-tighter transition-all ${
                    timeframe === tf.id
                      ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                      : "bg-slate-700 hover:bg-slate-600 text-slate-300 border-slate-600"
                  }`}
                  title={`${tf.label}간 단위 리샘플링`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                anchorRef.current = null;
                setAnchorDate(null);
                setNormalized((v) => !v);
              }}
              className={`text-[9px] px-2 py-0.5 rounded border font-bold tracking-tighter uppercase transition-all ${
                normalized
                  ? "bg-purple-600 text-white border-purple-500"
                  : "bg-slate-700 hover:bg-slate-600 text-slate-300 border-slate-600"
              }`}
              title="각 지표를 화면 좌측 기준=100(%)로 동적 리베이스해 공통 % 축에 겹쳐 비교 (화면 이동 시 자동 재정렬)"
            >
              {normalized ? "정규화 %" : "원본"}
            </button>
            <button
              type="button"
              onClick={() => setHpEnabled((v) => !v)}
              className={`text-[9px] px-2 py-0.5 rounded border font-bold tracking-tighter uppercase transition-all ${
                hpEnabled
                  ? "bg-pink-600 text-white border-pink-500"
                  : "bg-slate-700 hover:bg-slate-600 text-slate-300 border-slate-600"
              }`}
              title="S&P500/NDX/DOW/KOSPI/SOX에 HP 장기추세(τ)와 추세 대비 이탈(지수/추세×100) 표시"
            >
              {hpEnabled ? "HP ON" : "HP OFF"}
            </button>
            <button
              type="button"
              onClick={scrollToLatest}
              className="text-[9px] bg-slate-700 hover:bg-blue-600 text-slate-300 hover:text-white px-2 py-0.5 rounded border border-slate-600 transition-all font-bold tracking-tighter uppercase"
            >
              Sync
            </button>
          </div>
        </div>

        {/* 지표 선택 영역 (펼침 상태 시 카테고리 탭 + 최대높이 스크롤 칩 박스) */}
        {isPickerOpen && (
          <div className="flex flex-col gap-1.5 pt-1.5 border-t border-slate-800/60">
            <div className="flex items-center gap-1 flex-wrap text-[10px]">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setSelectedCategory(cat.key)}
                  className={`px-2.5 py-0.5 rounded-full font-bold transition-all ${
                    selectedCategory === cat.key
                      ? "bg-blue-600 text-white shadow-sm"
                      : "bg-slate-800 hover:bg-slate-700 text-slate-400"
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div
              className="max-h-24 md:max-h-28 overflow-y-auto custom-scrollbar flex items-center gap-1 flex-wrap p-1.5 bg-slate-950/40 rounded-lg border border-slate-800/80"
              role="group"
              aria-label="Indicators"
            >
              {filteredIndicators.map((ind) => {
                const active = selected.has(ind.id);
                return (
                  <button
                    key={ind.id}
                    type="button"
                    onClick={() => toggleIndicator(ind.id)}
                    title={ind.desc ? `${ind.label}: ${ind.desc}` : ind.label}
                    style={{
                      borderColor: active ? ind.color : "#334155",
                      color: active ? ind.color : "#94a3b8",
                      backgroundColor: active ? `${ind.color}1a` : "transparent",
                    }}
                    className="text-[9px] md:text-[10px] px-2 py-0.5 rounded border font-bold tracking-tighter uppercase transition-all shrink-0 hover:border-slate-500"
                  >
                    {ind.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Hover legend */}
      {hoveredData && activeIndicators.length > 0 && (
        <div className="px-3 py-1 md:px-4 border-b border-slate-800 bg-slate-900 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-slate-300 shrink-0">
          <span className="text-slate-400 mr-1">{hoveredData.time}</span>
          {activeIndicators.map((ind) => {
            const entry = hoveredData.values[ind.id];
            if (entry == null) return null;
            const hp = hoveredData.hpDev?.[ind.id];
            const isStale = entry.date !== hoveredData.time;
            return (
              <button
                key={ind.id}
                type="button"
                onClick={() => toggleIndicator(ind.id)}
                title={ind.desc ? `${ind.label} 해제 (${ind.desc})` : `${ind.label} 해제`}
                style={{ color: ind.color }}
                className="group inline-flex items-center gap-0.5 font-bold hover:opacity-80 transition-all cursor-pointer rounded px-1.5 py-0.5 -my-0.5 hover:bg-slate-800/80 border border-transparent hover:border-slate-700"
              >
                <span>{ind.label}:</span>
                <span className="text-slate-100">{ind.raw(entry.value)}</span>
                {isStale && (
                  <span className="text-slate-500 font-normal ml-0.5">({entry.date.slice(5)})</span>
                )}
                {ind.id === "sp500_ey" && (hoveredData.point?.sp500_forward_pe != null || hoveredData.point?.risk_premium_pp != null) && (
                  <span className="text-slate-400 font-normal ml-1">
                    {hoveredData.point?.sp500_forward_pe != null && (
                      <span>
                        (선행 PER {hoveredData.point.sp500_forward_pe.toFixed(1)}배
                        {hoveredData.point.sp500_forward_eps != null ? `, EPS $${hoveredData.point.sp500_forward_eps.toFixed(2)}` : ""})
                      </span>
                    )}
                    {hoveredData.point?.risk_premium_pp != null && (
                      <span className="text-amber-300 ml-1">
                        · ERP {hoveredData.point.risk_premium_pp >= 0 ? "+" : ""}{hoveredData.point.risk_premium_pp.toFixed(2)}%p
                      </span>
                    )}
                  </span>
                )}
                {hp != null && (
                  <span className="text-pink-300 font-normal ml-1">
                    (이탈 {hp.toFixed(1)})
                  </span>
                )}
                <span className="text-slate-500 group-hover:text-red-400 font-sans text-[10px] font-normal ml-1 transition-colors">
                  ✕
                </span>
              </button>
            );
          })}
          {activeIndicators.some((i) => i.id === "ism_pmi") && (
            <span
              className="text-purple-300 text-[9px] md:text-[10px] bg-purple-950/40 border border-purple-800/60 px-1.5 py-0.5 rounded cursor-help"
              title="ISM 제조업 PMI는 전월 실적을 익월 1영업일에 발표하므로 차트상 실제 경기 기준월(참조월 1일)로 정규화되어 표시됩니다. (현재 9월분 54.5, 10월분은 11월 초 발표)"
            >
              ℹ️ ISM: 익월초 발표(전월치) → 참조월 매핑 (10월치는 11월초 발표)
            </span>
          )}
          {activeIndicators.some((i) => i.id === "sp500_ey" || i.id === "fwd_dgs10" || i.id === "ndx_ey") && (
            <span
              className="text-blue-300 text-[9px] md:text-[10px] bg-blue-950/40 border border-blue-800/60 px-1.5 py-0.5 rounded cursor-help"
              title="자료: FactSet Earnings Insight (S&P 500 선행 PER/EPS, 주간), 미 재무부 (미 국채 10년물), dollarliquidity.com (나스닥 100 선행 PER/EY)"
            >
              ℹ️ 자료: FactSet(S&P 500 선행 PER), 미 재무부(국채 10년), dollarliquidity(나스닥 100)
            </span>
          )}
          {normalized && (
            <span className="text-purple-400 italic">
              (정규화: 기준일 {anchorDate ?? displayStart ?? "시작"}=100)
            </span>
          )}
          {hpEnabled && activeIndicators.some((i) => INDEX_HP_IDS.has(i.id)) && (
            <span className="text-pink-400/80 italic">분홍선=HP추세 · 하단=이탈(100=추세)</span>
          )}
        </div>
      )}

      {/* Main chart area — flex-1로 남은 높이만 사용 (고정 520px 제거) */}
      <div data-scroll-area className="flex-1 min-h-0 overflow-hidden bg-slate-950 flex flex-col p-2 md:p-4 relative">
        {(isLoading || (isFetching && formattedData.length === 0)) && (
          <div className="absolute inset-0 z-30 bg-slate-950/70 flex items-center justify-center text-slate-400 font-medium animate-pulse">
            차트 데이터를 불러오는 중입니다...
          </div>
        )}

        {error && !isLoading && !isFetching && (
          <div className="absolute inset-0 z-30 bg-slate-950/90 flex items-center justify-center text-red-400 font-medium">
            데이터를 불러오는 데 실패했습니다.
          </div>
        )}

        {activeIndicators.length === 0 && !isLoading && (
          <div className="absolute inset-0 z-30 bg-slate-950/90 flex items-center justify-center text-slate-400 font-medium">
            표시할 지표를 선택해 주세요.
          </div>
        )}

        <div className="relative flex-1 min-h-0 bg-slate-900 border border-slate-800/80 rounded-xl overflow-hidden shadow-inner">
          <div className="absolute top-2 left-3 z-20 pointer-events-none max-w-[90%]">
            <span className="text-[9px] md:text-[10px] font-black text-slate-500 uppercase tracking-widest line-clamp-1">
              {normalized
                ? `Normalized (${anchorDate ? `기준일 ${anchorDate}` : "% change from start"}) — 공통 % 스케일`
                : hpEnabled
                  ? "다중 스케일 + HP/200MA 분홍점선 · 하단 이탈=(지수/추세)×100"
                  : "다중 스케일 오버레이 — HY Spread 200MA(분홍 점선)"}
            </span>
          </div>
          {/* 셸이 flex로 남은 높이를 채움 → ResizeObserver가 실제 h를 차트에 전달 */}
          <div ref={shellRef} className="absolute inset-0 w-full h-full">
            <div ref={hostRef} data-chart-id="macro" className="absolute inset-0" />
          </div>
        </div>
      </div>
    </div>
  );
};
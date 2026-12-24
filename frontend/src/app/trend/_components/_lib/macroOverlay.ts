import type { MacroDataPoint } from "@/lib/api";
import type { IndicatorDef } from "../MacroChart";

export type MacroTimePoint = { time: string; value: number };

/**
 * macro.db 일별 C(종가) 전용 시계열을 AVWAP 봉 날짜축(1D/1W/1M/1Q/1Y)에 정렬.
 * 각 봉 i에 대해 다음 봉 시작일(avwapDates[i+1]) 직전까지의 마지막 유효 관측치를 사용한다.
 * - 1D: 당일 값(휴장/결측 시 직전 유효값)
 * - 1W/1M/1Q/1Y: 해당 기간 내 마지막 거래일 종가
 */
export function alignMacroSeries(
  avwapDates: string[],
  macroPoints: MacroDataPoint[],
  id: IndicatorDef["id"],
): MacroTimePoint[] {
  if (avwapDates.length === 0 || macroPoints.length === 0) return [];

  const out: MacroTimePoint[] = [];
  let j = 0;
  let lastValid: number | undefined;

  for (let i = 0; i < avwapDates.length; i++) {
    const barTime = avwapDates[i];
    const nextBarTime = i + 1 < avwapDates.length ? avwapDates[i + 1] : undefined;

    while (j < macroPoints.length) {
      const mp = macroPoints[j];
      if (nextBarTime !== undefined && mp.date >= nextBarTime) break;
      const v = mp[id] as number | undefined | null;
      if (v != null && Number.isFinite(v)) {
        lastValid = v;
      }
      j++;
    }

    if (lastValid !== undefined) {
      out.push({ time: barTime, value: lastValid });
    }
  }

  return out;
}

export function formatMacroAxisValue(ind: IndicatorDef, v: number): string {
  if (ind.scaleGroup === "yield_pct") return `${v.toFixed(2)}%`;
  if (ind.axis) return ind.axis(v);
  const s = ind.raw(v);
  const m = s.match(/(?:[$₩¥€]|[-+]?\d).*$/);
  return m ? m[0] : s;
}

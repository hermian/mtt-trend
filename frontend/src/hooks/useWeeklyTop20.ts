import { useQuery } from "@tanstack/react-query";
import { api, WeeklyTop20Market } from "@/lib/api";

export const useWeeklyTop20Weeks = () => {
  return useQuery({
    queryKey: ["weeklyTop20Weeks"],
    queryFn: () => api.getWeeklyTop20Weeks(),
  });
};

export const useWeeklyTop20 = (
  startWeek?: string,
  endWeek?: string,
  market: WeeklyTop20Market = "ALL",
  limit: number = 20
) => {
  return useQuery({
    queryKey: ["weeklyTop20", startWeek, endWeek, market, limit],
    queryFn: () => api.getWeeklyTop20(startWeek, endWeek, market, limit),
    enabled: !!startWeek && !!endWeek,
  });
};

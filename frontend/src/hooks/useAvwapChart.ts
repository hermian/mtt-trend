import { useQuery } from "@tanstack/react-query";
import { api, AvwapChartResponse, ChartDrawingResponse, KrPriceSource, StockSearchResult } from "@/lib/api";

export const useAvwapDrawings = (target: string, enabled: boolean = true) => {
  return useQuery<ChartDrawingResponse[]>({
    queryKey: ["avwapDrawings", target],
    queryFn: () => api.getAvwapDrawings(target),
    enabled: enabled && !!target,
    staleTime: 60 * 1000,
  });
};

export const useAvwapChart = (
  market: string = "kospi",
  interval: string = "1D",
  symbol?: string | null,
  enabled: boolean = true,
  source: KrPriceSource = "stock_price"
) => {
  return useQuery<AvwapChartResponse>({
    queryKey: ["avwapChart", market, interval, symbol || "", source],
    queryFn: () => api.getAvwapChartData(market, interval, symbol, source),
    enabled,
    staleTime: 60 * 1000,
  });
};

export const useStockSearch = (
  query: string,
  type: "stock" | "etf" | "all" = "stock",
  market: "kr" | "us" | "all" | string = "kr"
) => {
  return useQuery<StockSearchResult[]>({
    queryKey: ["stockSearch", query, type, market],
    queryFn: () => api.searchStocks(query, type, 10, market),
    enabled: !!query && query.trim().length >= 1,
    staleTime: 5 * 60 * 1000,
  });
};


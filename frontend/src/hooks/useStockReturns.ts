import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { api, StockReturnsTopParams } from "@/lib/api";

export const useStockReturnsMeta = () => {
  return useQuery({
    queryKey: ["stockReturnsMeta"],
    queryFn: () => api.getStockReturnsMeta(),
    staleTime: 5 * 60 * 1000,
  });
};

export const useStockReturnsTop = (params: StockReturnsTopParams) => {
  return useQuery({
    queryKey: [
      "stockReturnsTop",
      params.period ?? "1M",
      params.tf ?? "D",
      params.limit ?? 50,
      params.market ?? "ALL",
      params.sector ?? "",
      params.industry ?? "",
      params.theme ?? "",
      params.theme2 ?? "",
      params.marcapMin ?? null,
      params.marcapMax ?? null,
      params.startDate ?? "",
      params.endDate ?? "",
    ],
    queryFn: () => api.getStockReturnsTop(params),
    placeholderData: keepPreviousData,
  });
};

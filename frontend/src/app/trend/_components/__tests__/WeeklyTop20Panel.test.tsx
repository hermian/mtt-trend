import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { WeeklyTop20Panel } from "../WeeklyTop20Panel";
import * as useWeeklyTop20Hook from "@/hooks/useWeeklyTop20";
import { getStreamlitBaseUrl } from "@/lib/streamlitUrl";

vi.mock("@/hooks/useWeeklyTop20", () => ({
  useWeeklyTop20Weeks: vi.fn(),
  useWeeklyTop20: vi.fn(),
}));

describe("WeeklyTop20Panel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("defaults to 3 months (13 weeks) and renders top20_count badges", () => {
    const mockWeeks = Array.from({ length: 60 }, (_, i) => {
      const w = i + 1;
      return `2025-W${String(w).padStart(2, "0")}`;
    });

    vi.spyOn(useWeeklyTop20Hook, "useWeeklyTop20Weeks").mockReturnValue({
      data: mockWeeks,
      isLoading: false,
      error: null,
    } as any);

    const useTop20Spy = vi.spyOn(useWeeklyTop20Hook, "useWeeklyTop20").mockReturnValue({
      data: {
        market: "ALL",
        start_week: mockWeeks[47],
        end_week: mockWeeks[59],
        limit: 20,
        index_only: true,
        weeks: [
          {
            year_week: mockWeeks[58],
            week_start_date: "2026-12-07",
            week_end_date: "2026-12-11",
            rankings: [
              {
                rank: 1,
                code: "005930",
                name: "삼성전자",
                market: "KOSPI",
                weekly_return: 32.5,
                close: 80000,
                prev_close: 60377,
                trading_value: 1e12,
                top20_count: 3,
              },
            ],
          },
          {
            year_week: mockWeeks[59],
            week_start_date: "2026-12-14",
            week_end_date: "2026-12-18",
            rankings: [
              {
                rank: 1,
                code: "005930",
                name: "삼성전자",
                market: "KOSPI",
                weekly_return: 25.0,
                close: 100000,
                prev_close: 80000,
                trading_value: 1.5e12,
                top20_count: 3,
              },
            ],
          },
        ],
      },
      isLoading: false,
      error: null,
    } as any);

    render(<WeeklyTop20Panel />);

    // Default 13 weeks + indexOnly=true: index 60 - 13 = 47 .. 59
    expect(useTop20Spy).toHaveBeenCalledWith(mockWeeks[47], mockWeeks[59], "ALL", 20, true);

    // K200·KQ150 filter toggle defaults ON and toggles OFF on click
    const indexBtn = screen.getByRole("button", { name: "K200·KQ150" });
    expect(indexBtn).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(indexBtn);
    expect(indexBtn).toHaveAttribute("aria-pressed", "false");
    expect(useTop20Spy).toHaveBeenLastCalledWith(mockWeeks[47], mockWeeks[59], "ALL", 20, false);

    // Week header links to Streamlit home
    const weekLink = screen.getByRole("link", { name: mockWeeks[59] });
    expect(weekLink).toHaveAttribute("href", getStreamlitBaseUrl());

    // Count badge displayed in cells
    const badge = screen.getByTestId(`top20-count-${mockWeeks[59]}-005930`);
    expect(badge.textContent).toBe("3회");

    // Clicking cell opens floating history panel with AVWAP link carrying symbol/name/type/country
    fireEvent.click(badge);
    const avwapLink = screen.getByRole("link", { name: "AVWAP" });
    expect(avwapLink).toHaveAttribute(
      "href",
      `/trend?tab=avwap&symbol=005930&name=${encodeURIComponent("삼성전자")}&type=stock&country=kr`
    );
    expect(avwapLink).toHaveAttribute("target", "_blank");
    expect(avwapLink).toHaveAttribute("rel", "noopener noreferrer");
  });
});

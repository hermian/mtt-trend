import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ValuationBandChart } from "../ValuationBandChart";
import * as useValuationBandsModule from "@/hooks/useValuationBands";

vi.mock("lightweight-charts", () => ({
  ColorType: { Solid: "solid" },
  CrosshairMode: { Normal: 0 },
  LineSeries: "LineSeries",
  LineStyle: { Solid: 0, Dashed: 1 },
  createChart: () => ({
    addSeries: () => ({ setData: vi.fn() }),
    removeSeries: vi.fn(),
    applyOptions: vi.fn(),
    remove: vi.fn(),
    timeScale: () => ({ fitContent: vi.fn() }),
    subscribeCrosshairMove: vi.fn(),
    unsubscribeCrosshairMove: vi.fn(),
  }),
}));

describe("ValuationBandChart", () => {
  beforeEach(() => {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as any;
  });

  it("displays PBR and PER next to Close even when latest point has null fundamental values", () => {
    vi.spyOn(useValuationBandsModule, "useValuationBands").mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        index: "kospi",
        mode: "pbr",
        multiples: [0.8, 1.0, 1.2],
        data: [
          {
            date: "2026-11-30",
            close: 5221.17,
            pbr: 1.29,
            per: 8.64,
            div_yd: 1.5,
            bands: { "0.8": 3238.0, "1": 4047.4, "1.2": 4856.9 },
          },
          {
            date: "2026-12-01",
            close: 5284.58,
            pbr: null,
            per: null,
            div_yd: null,
            bands: { "0.8": null, "1": null, "1.2": null },
          },
        ],
      },
    } as any);

    render(<ValuationBandChart />);

    expect(screen.getByText("Close 5284.58")).toBeInTheDocument();
    expect(screen.getByText("PBR 1.29 (11-30)")).toBeInTheDocument();
    expect(screen.getByText("PER 8.64 (11-30)")).toBeInTheDocument();
  });

  it("displays exact PBR and PER next to Close when latest point has non-null values", () => {
    vi.spyOn(useValuationBandsModule, "useValuationBands").mockReturnValue({
      isLoading: false,
      error: null,
      data: {
        index: "kospi",
        mode: "pbr",
        multiples: [1.0],
        data: [
          {
            date: "2026-11-30",
            close: 5221.17,
            pbr: 1.29,
            per: 8.64,
            div_yd: 1.5,
            bands: { "1": 4047.4 },
          },
        ],
      },
    } as any);

    render(<ValuationBandChart />);

    expect(screen.getByText("Close 5221.17")).toBeInTheDocument();
    expect(screen.getByText("PBR 1.29")).toBeInTheDocument();
    expect(screen.getByText("PER 8.64")).toBeInTheDocument();
  });
});

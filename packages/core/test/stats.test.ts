import { describe, expect, it } from "vitest";
import { compoundedCurve, maxDrawdownPct, outcomeStats } from "../src";

describe("estadísticas de operaciones", () => {
  const stats = outcomeStats([
    { value: 10, r: 2, reason: "objetivo", bars: 4 },
    { value: -5, r: -1, reason: "stop", bars: 2 },
    { value: -5, r: -1, reason: "stop", bars: 1 },
    { value: 6, r: 1.2, reason: "tiempo", bars: 9 },
    { value: 0, r: 0, reason: "stop_movil", bars: 3 },
  ]);

  it("cuenta ganadoras, perdedoras y la tasa de acierto", () => {
    expect(stats.trades).toBe(5);
    expect(stats.wins).toBe(2);
    expect(stats.losses).toBe(2);
    expect(stats.winRatePct).toBe(40);
  });

  it("calcula el promedio, el factor de ganancia y la esperanza en R", () => {
    expect(stats.avg).toBeCloseTo(1.2, 10);
    expect(stats.avgWin).toBe(8);
    expect(stats.avgLoss).toBe(-5);
    expect(stats.profitFactor).toBeCloseTo(1.6, 10);
    expect(stats.expectancyR).toBeCloseTo(0.24, 10);
    expect(stats.sqn).not.toBeNull();
  });

  it("mide rachas, extremos, duración y motivos de cierre", () => {
    expect(stats.maxLossStreak).toBe(2);
    expect(stats.maxWinStreak).toBe(1);
    expect(stats.best).toBe(10);
    expect(stats.worst).toBe(-5);
    expect(stats.avgBars).toBeCloseTo(3.8, 10);
    expect(stats.byReason).toEqual({ objetivo: 1, stop: 2, tiempo: 1, stop_movil: 1 });
    // Qué salida paga y cuál cuesta: lo que sumó cada motivo.
    expect(stats.byReasonTotal).toEqual({ objetivo: 10, stop: -10, tiempo: 6, stop_movil: 0 });
  });

  it("sin pérdidas el factor de ganancia no se puede calcular, y sin operaciones todo queda vacío", () => {
    expect(outcomeStats([{ value: 1 }, { value: 2 }]).profitFactor).toBeNull();
    const empty = outcomeStats([]);
    expect(empty.winRatePct).toBeNull();
    expect(empty.avg).toBeNull();
    expect(empty.maxLossStreak).toBe(0);
  });
});

describe("curvas", () => {
  it("la caída máxima se mide desde el máximo anterior", () => {
    expect(maxDrawdownPct([100, 120, 90, 130, 117])).toBeCloseTo(25, 10);
    expect(maxDrawdownPct([100, 101, 102])).toBe(0);
  });

  it("reinvertir todo compone los resultados", () => {
    const curve = compoundedCurve([10, -10]);
    [100, 110, 99].forEach((value, i) => expect(curve.curve[i]).toBeCloseTo(value, 10));
    expect(curve.totalReturnPct).toBeCloseTo(-1, 10);
    expect(curve.maxDrawdownPct).toBeCloseTo(10, 10);
  });
});

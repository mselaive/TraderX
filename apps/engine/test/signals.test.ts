import type { StrategyReport, TodaySignal } from "@tradex/core";
import { describe, expect, it } from "vitest";
import { buildSignalsMessage, signalsDue } from "../src/telegram/signals";

const DAY = 86_400_000;
const MINUTE = 60_000;

function signal(overrides: Partial<TodaySignal>): TodaySignal {
  return {
    strategy: "ruptura",
    symbol: "XLMUSDT",
    baseAsset: "XLM",
    direction: "long",
    age: 0,
    signalTime: 0,
    entry: 0.2323,
    stop: 0.2047,
    target: 0.3015,
    atr: 0.0138,
    atrPct: 6,
    plan: { breakevenAfter: null, trailDistance: null, trailAfter: null, maxHoldHours: 600, targetSteps: null },
    reason: "",
    accepted: true,
    rejection: null,
    alsoAgree: [],
    ...overrides,
  };
}

const report = (signals: TodaySignal[]) =>
  ({
    signals,
    summaries: [
      {
        strategy: "ruptura",
        stats: { trades: 734, winRatePct: 43.3, avg: 1.35 },
        significance: { runs: 40, beatsRuns: 40, strategyAvgPct: 1.35, randomAvgPct: { p5: -1.4, p50: -0.3, p95: 0.9 }, randomTrades: 700 },
      },
    ],
  }) as unknown as StrategyReport;

describe("señales al cierre del día", () => {
  it("toca una vez por día, unos minutos después del cierre de las 00:00 UTC", () => {
    const day = Date.UTC(2026, 8, 30) / DAY;
    expect(signalsDue(day * DAY + 2 * MINUTE, day - 1)).toBe(false);
    expect(signalsDue(day * DAY + 6 * MINUTE, day - 1)).toBe(true);
    expect(signalsDue(day * DAY + 6 * MINUTE, day)).toBe(false);
    // Si el bot arrancó tarde, igual revisa las del cierre de hoy.
    expect(signalsDue(day * DAY + 14 * 60 * MINUTE, null)).toBe(true);
  });

  it("cuenta sólo las señales nuevas de este cierre que pasaron los filtros, con su historial", () => {
    const text = buildSignalsMessage(
      report([
        signal({}),
        signal({ baseAsset: "HBAR", symbol: "HBARUSDT", accepted: false, rejection: "descartada" }),
        signal({ baseAsset: "ALGO", symbol: "ALGOUSDT", age: 1 }),
      ]),
      "http://localhost:3000",
    )!;
    expect(text).toContain("Una estrategia probada dio una señal nueva");
    expect(text).toContain("<b>XLM</b> Long · Ruptura de 20 días");
    expect(text).toContain("gana 2,5 veces lo que arriesga");
    expect(text).toContain("acertó 43% de 734 operaciones, +1,35% por operación; le gana al azar en 40 de 40 sorteos");
    expect(text).not.toContain("HBAR");
    expect(text).not.toContain("ALGO");
  });

  it("con la certeza agrupada por semana, muestra esa en vez de los sorteos", () => {
    const withConfidence = report([signal({})]);
    withConfidence.summaries[0]!.significance = { ...withConfidence.summaries[0]!.significance!, confidencePct: 93.5, periods: 151 };
    const text = buildSignalsMessage(withConfidence, "http://localhost:3000")!;
    expect(text).toContain("le gana al azar en 94 de cada 100 casos (contando juntas las operaciones de una misma semana)");
    expect(text).not.toContain("sorteos");
  });

  it("sin señales nuevas no hay mensaje", () => {
    expect(buildSignalsMessage(report([signal({ accepted: false })]), "http://localhost:3000")).toBeNull();
    expect(buildSignalsMessage(report([]), "http://localhost:3000")).toBeNull();
  });
});

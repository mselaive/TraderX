import { describe, expect, it } from "vitest";
import { TAKER_FEE_RATE, evaluateIdea, ideaOutcomeKey, isFinalOutcome, scoreSources, type Candle, type IdeaToEvaluate } from "../src";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 8, 29, 10);
const fees = TAKER_FEE_RATE * 2 * 100;

/** Vela de una hora que empieza `h` horas después de publicar la idea. */
function hour(h: number, open: number, high: number, low: number, close: number): Candle {
  return { openTime: T0 + h * HOUR, closeTime: T0 + (h + 1) * HOUR - 1, open, high, low, close, volume: 1, quoteVolume: 1 };
}

const long: IdeaToEvaluate = { direction: "long", entryLow: 99, entryHigh: 101, stop: 95, target: 110, createdAt: T0, holdHours: 48 };

describe("resultado de una idea publicada", () => {
  it("entra en la zona y toca el objetivo", () => {
    const outcome = evaluateIdea(long, [hour(0, 100, 101, 99.5, 100.5), hour(1, 100.5, 111, 100, 109)], T0 + 5 * HOUR);
    expect(outcome.status).toBe("objetivo");
    expect(outcome.entryPrice).toBe(100);
    expect(outcome.exitPrice).toBe(110);
    expect(outcome.resultPct).toBeCloseTo(10 - fees, 10);
    expect(outcome.maxFavorablePct).toBeCloseTo(11, 10);
  });

  it("si el precio nunca llega a la zona, vence sin entrar (y antes de las 24 horas sigue pendiente)", () => {
    const away = [hour(0, 105, 106, 104, 105), hour(1, 105, 107, 104, 106)];
    expect(evaluateIdea(long, away, T0 + 2 * HOUR).status).toBe("pendiente");
    const expired = evaluateIdea(long, away, T0 + 30 * HOUR);
    expect(expired.status).toBe("expirada");
    expect(expired.resultPct).toBeNull();
    expect(isFinalOutcome(expired.status)).toBe(true);
  });

  it("entra en el borde de la zona que tocó y, si en la misma vela toca stop y objetivo, cuenta el stop", () => {
    const outcome = evaluateIdea(long, [hour(0, 104, 104, 100.5, 103), hour(1, 103, 112, 94, 100)], T0 + 5 * HOUR);
    expect(outcome.entryPrice).toBe(101);
    expect(outcome.status).toBe("stop");
    expect(outcome.exitPrice).toBe(95);
  });

  it("en un Long, si el precio baja de la zona entra a ese mejor precio; si ya pasó el stop, la idea se descarta", () => {
    const better = evaluateIdea(long, [hour(0, 98, 99, 97, 98.5), hour(1, 98.5, 111, 98, 110)], T0 + 5 * HOUR);
    expect(better.entryPrice).toBe(98);
    expect(better.status).toBe("objetivo");
    const broken = evaluateIdea(long, [hour(0, 94, 96, 93, 95)], T0 + 5 * HOUR);
    expect(broken.status).toBe("expirada");
    expect(broken.entryPrice).toBeNull();
  });

  it("se cierra al cumplirse el plazo desde la entrada", () => {
    const quick = { ...long, holdHours: 2 };
    const outcome = evaluateIdea(quick, [hour(0, 100, 101, 99.5, 100.5), hour(1, 100.5, 103, 100, 102), hour(2, 102, 104, 101, 103)], T0 + 9 * HOUR);
    expect(outcome.status).toBe("expirada");
    expect(outcome.exitPrice).toBe(102);
    expect(outcome.resultPct).toBeCloseTo(2 - fees, 10);
  });

  it("mientras no pasa nada queda activa con el resultado de ahora", () => {
    const outcome = evaluateIdea(long, [hour(0, 100, 101, 99.5, 100.5), hour(1, 100.5, 104, 100, 103)], T0 + 3 * HOUR);
    expect(outcome.status).toBe("activa");
    expect(outcome.resultPct).toBeCloseTo(3 - fees, 10);
  });

  it("resume cuánto acertó cada fuente sin contar dos veces la misma idea", () => {
    const scores = scoreSources([
      { source: "ruptura", key: "a", status: "objetivo", resultPct: 8 },
      { source: "ruptura", key: "a", status: "objetivo", resultPct: 8 },
      { source: "ruptura", key: "b", status: "stop", resultPct: -4 },
      { source: "ruptura", key: "c", status: "activa", resultPct: 1 },
      { source: "manual", key: "d", status: "expirada", resultPct: null },
      { source: "manual", key: "e", status: "expirada", resultPct: 2 },
    ]);
    expect(scores).toEqual([
      { source: "ruptura", ideas: 3, entered: 3, open: 1, closed: 2, wins: 1, winRatePct: 50, avgResultPct: 2 },
      { source: "manual", ideas: 2, entered: 1, open: 0, closed: 1, wins: 1, winRatePct: 100, avgResultPct: 2 },
    ]);
  });

  it("si una idea se repite, cuenta la primera publicación", () => {
    const scores = scoreSources([
      { source: "ruptura", key: "a", status: "stop", resultPct: -4 },
      { source: "ruptura", key: "a", status: "objetivo", resultPct: 8 },
    ]);
    expect(scores[0]).toMatchObject({ ideas: 1, closed: 1, wins: 0, avgResultPct: -4 });
  });

  it("la misma señal de una estrategia en dos briefings (o vigente al día siguiente) es una sola idea", () => {
    const day = 86_400_000;
    const lastCandle = Date.UTC(2026, 8, 28, 23, 59, 59, 999);
    const meta = (age: number, to = lastCandle) => ({ id: "ruptura", origin: "propia", age, period: { from: 0, to } });
    const at = (hours: number) => Date.UTC(2026, 8, 29) + hours * HOUR;
    const morning = ideaOutcomeKey({ symbol: "HBARUSDT", direction: "long", createdAt: at(3), strategyMeta: meta(0) });
    // Otro briefing el mismo día, y al día siguiente con la señal de ayer todavía vigente (edad 1).
    expect(ideaOutcomeKey({ symbol: "HBARUSDT", direction: "long", createdAt: at(9), strategyMeta: meta(0) })).toBe(morning);
    expect(ideaOutcomeKey({ symbol: "HBARUSDT", direction: "long", createdAt: at(27), strategyMeta: meta(1, lastCandle + day) })).toBe(morning);
    // Una señal nueva al día siguiente es otra idea.
    expect(ideaOutcomeKey({ symbol: "HBARUSDT", direction: "long", createdAt: at(27), strategyMeta: meta(0, lastCandle + day) })).not.toBe(morning);
    // Las ideas de un análisis se agrupan por moneda, dirección y día.
    const manual = ideaOutcomeKey({ symbol: "SOLUSDT", direction: "short", createdAt: at(5), strategyMeta: null });
    expect(ideaOutcomeKey({ symbol: "SOLUSDT", direction: "short", createdAt: at(8), strategyMeta: null })).toBe(manual);
    expect(ideaOutcomeKey({ symbol: "SOLUSDT", direction: "long", createdAt: at(8), strategyMeta: null })).not.toBe(manual);
  });

  it("un short gana cuando baja", () => {
    const short: IdeaToEvaluate = { direction: "short", entryLow: 99, entryHigh: 101, stop: 105, target: 90, createdAt: T0, holdHours: 48 };
    const outcome = evaluateIdea(short, [hour(0, 100, 101, 99, 99.5), hour(1, 99.5, 100, 89, 90)], T0 + 5 * HOUR);
    expect(outcome.status).toBe("objetivo");
    expect(outcome.resultPct).toBeCloseTo(10 - fees, 10);
  });
});

import { describe, expect, it } from "vitest";
import {
  STRATEGIES,
  backtestStrategy,
  buildStrategyContext,
  entryAcceptance,
  randomEntryBacktest,
  shuffleTrades,
  summarizeSignificance,
  type Candle,
} from "../src";

const DAY = 86_400_000;

/** Un mercado inventado con tramos de tendencia y de rango (siempre el mismo con la misma semilla). */
function syntheticMarket(length: number, seed: number): Candle[] {
  let state = seed >>> 0;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const candles: Candle[] = [];
  let price = 100;
  let drift = 0;
  for (let i = 0; i < length; i++) {
    if (i % 60 === 0) drift = (next() - 0.5) * 0.012;
    const open = price;
    const close = Math.max(1, open * (1 + drift + (next() - 0.5) * 0.06));
    const high = Math.max(open, close) * (1 + next() * 0.02);
    const low = Math.min(open, close) * (1 - next() * 0.02);
    const quoteVolume = 1_000_000 * (0.5 + next() * (next() > 0.93 ? 4 : 1));
    candles.push({ openTime: i * DAY, closeTime: (i + 1) * DAY - 1, open, high, low, close, volume: quoteVolume / close, quoteVolume });
    price = close;
  }
  return candles;
}

describe("¿suerte o señal?", () => {
  const candles = syntheticMarket(1200, 11);
  const ctx = buildStrategyContext(candles);
  const reference = backtestStrategy("TESTUSDT", candles, "cruce-medias", { context: ctx }).trades;
  const random = (seed: number) => randomEntryBacktest("TESTUSDT", candles, "cruce-medias", ctx, reference, seed);

  it("entra al azar una cantidad parecida de veces, y siempre igual con la misma semilla", () => {
    expect(reference.length).toBeGreaterThan(3);
    expect(random(1)).toEqual(random(1));
    expect(random(1)).not.toEqual(random(2));
    const counts = Array.from({ length: 20 }, (_, seed) => random(seed).length);
    const average = counts.reduce((sum, c) => sum + c, 0) / counts.length;
    expect(average).toBeGreaterThan(reference.length * 0.5);
    expect(average).toBeLessThan(reference.length * 2);
  });

  it("usa las mismas salidas que la estrategia", () => {
    const maxBars = STRATEGIES["cruce-medias"].exits.maxBars;
    for (const trade of random(3)) {
      expect(trade.bars).toBeLessThanOrEqual(maxBars + 1);
      // El stop inicial queda del lado correcto, como en la estrategia.
      if (trade.direction === "long") expect(trade.stop).toBeLessThan(trade.entryPrice);
      else expect(trade.stop).toBeGreaterThan(trade.entryPrice);
    }
  });

  it("con una estrategia que sólo acepta algunos días (objetivo en la media), igual entra una cantidad parecida", () => {
    const reference = backtestStrategy("TESTUSDT", candles, "rebote-bandas", { context: ctx }).trades;
    expect(reference.length).toBeGreaterThan(5);
    const acceptance = entryAcceptance("rebote-bandas", candles, ctx);
    // Hay días que no acepta: si no se compensara, al azar entraría muchas menos veces.
    expect(acceptance.long.filter(Boolean).length).toBeLessThan(candles.length / 2);
    const counts = Array.from({ length: 20 }, (_, seed) =>
      randomEntryBacktest("TESTUSDT", candles, "rebote-bandas", ctx, reference, seed, {}, acceptance).length,
    );
    const average = counts.reduce((sum, c) => sum + c, 0) / counts.length;
    expect(average).toBeGreaterThan(reference.length * 0.6);
    expect(average).toBeLessThan(reference.length * 1.6);
  });

  it("con la bandera, entra cualquier día y con objetivos del tamaño de los mástiles de la estrategia", () => {
    const reference = backtestStrategy("TESTUSDT", candles, "bandera", { context: ctx }).trades;
    expect(reference.length).toBeGreaterThan(3);
    const stopAtr = STRATEGIES.bandera.exits.stopAtr;
    const inAtr = (t: { entryPrice: number; stop: number; target: number }) => Math.abs(t.target - t.entryPrice) / (Math.abs(t.entryPrice - t.stop) / stopAtr);
    const sizes = reference.map(inAtr);
    // Un día sin bandera no tiene mástil: igual se puede entrar (casi todos los días).
    const acceptance = entryAcceptance("bandera", candles, ctx);
    expect(acceptance.long.filter(Boolean).length).toBeGreaterThan(candles.length * 0.7);
    const trades = Array.from({ length: 10 }, (_, seed) => randomEntryBacktest("TESTUSDT", candles, "bandera", ctx, reference, seed, {}, acceptance)).flat();
    expect(trades.length).toBeGreaterThan(reference.length * 5);
    for (const trade of trades) {
      const size = inAtr(trade);
      expect(sizes.some((s) => Math.abs(s - size) < 1e-6)).toBe(true);
    }
  });

  it("sin operaciones de la estrategia no hay con qué comparar", () => {
    expect(randomEntryBacktest("TESTUSDT", candles, "cruce-medias", ctx, [], 1)).toEqual([]);
  });

  it("resume los sorteos: el rango y en cuántos gana la estrategia", () => {
    const runs = [0.1, 0.2, 0.3, 0.4, 0.5, -0.1, 0, 0.6, 0.7, 1.2].map((avgPct) => ({ avgPct, trades: 50 }));
    const result = summarizeSignificance(0.65, runs)!;
    expect(result).toMatchObject({ runs: 10, beatsRuns: 8, randomTrades: 50, strategyAvgPct: 0.65 });
    expect(result.randomAvgPct.p5).toBe(-0.1);
    expect(result.randomAvgPct.p95).toBe(1.2);
    expect(summarizeSignificance(0.5, [])).toBeNull();
    // Un sorteo sin operaciones no cuenta.
    expect(summarizeSignificance(0.5, [{ avgPct: Number.NaN, trades: 0 }])).toBeNull();
    // Sin las operaciones de la estrategia no se mide la certeza agrupada.
    expect(result.confidencePct).toBeUndefined();
  });

  it("con las operaciones, la certeza cuenta juntas las que entran la misma semana", () => {
    const runs = Array.from({ length: 40 }, () => ({ avgPct: 0, trades: 40 }));
    const WEEK = 7 * DAY;
    // Cuatro semanas, diez operaciones cada una que ganan o pierden lo mismo (como diez monedas que se mueven juntas).
    const weekly = [3, 2, -1, 4];
    const bunched = weekly.flatMap((r, w) => Array.from({ length: 10 }, (_, k) => ({ entryTime: w * WEEK + k * 1000, returnPct: r })));
    const clustered = summarizeSignificance(2, runs, bunched)!;
    expect(clustered.periods).toBe(4);
    // Las mismas ganancias repartidas en 40 semanas distintas: ahora sí son 40 pruebas.
    const spread = weekly.flatMap((r, w) => Array.from({ length: 10 }, (_, k) => ({ entryTime: (w * 10 + k) * WEEK, returnPct: r })));
    const independent = summarizeSignificance(2, runs, spread)!;
    expect(independent.periods).toBe(40);
    expect(clustered.confidencePct!).toBeLessThan(independent.confidencePct! - 5);
    expect(independent.confidencePct!).toBeGreaterThan(99);
    // Los sorteos no ven la diferencia: en los dos casos la estrategia le gana a los 40.
    expect(clustered.beatsRuns).toBe(40);
    expect(independent.beatsRuns).toBe(40);
  });
});

describe("qué aguantar: las mismas operaciones en otro orden", () => {
  it("la racha real y las posibles nunca pasan la cantidad de pérdidas", () => {
    const result = shuffleTrades([-1, -1, -1, 5, 5, -1, 2], { runs: 500, seed: 3 })!;
    expect(result.lossStreak.actual).toBe(3);
    // Hay 4 pérdidas: ningún orden da una racha de más de 4.
    expect(result.lossStreak.p95).toBeLessThanOrEqual(4);
    expect(result.lossStreak.p50).toBeGreaterThanOrEqual(1);
    expect(result.drawdownPct.p95).toBeGreaterThanOrEqual(result.drawdownPct.p50);
  });

  it("mide la caída con una parte del portafolio en cada operación", () => {
    // Tres pérdidas de 10% seguidas con 1/5 del portafolio: 0,98³.
    const result = shuffleTrades([-10, -10, -10, 20], { runs: 10 })!;
    expect(result.drawdownPct.actual).toBeCloseTo((1 - 0.98 ** 3) * 100, 8);
    expect(result.stakeFraction).toBe(0.2);
  });

  it("siempre da lo mismo con la misma semilla, y sin operaciones no hay nada que barajar", () => {
    const returns = [3, -2, 4, -1, -1, 2, -3, 5];
    expect(shuffleTrades(returns, { seed: 9 })).toEqual(shuffleTrades(returns, { seed: 9 }));
    expect(shuffleTrades([1])).toBeNull();
  });
});

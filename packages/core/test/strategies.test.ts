import { describe, expect, it } from "vitest";
import {
  STRATEGIES,
  STRATEGY_IDS,
  STRATEGY_WARMUP,
  adx,
  backtestStrategy,
  btcRegime,
  buildStrategyContext,
  rollingMax,
  rollingMin,
  scaledExits,
  strategyExitPlan,
  strategyLevels,
  strategySignal,
  withMarket,
  type Candle,
} from "../src";

const DAY = 86_400_000;

/** Generador pseudoaleatorio con semilla, para que la prueba dé siempre lo mismo. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Un mercado inventado: tramos de tendencia y de rango, con volumen variable. */
function syntheticMarket(length: number, seed: number): Candle[] {
  const next = random(seed);
  const candles: Candle[] = [];
  let price = 100;
  let drift = 0;
  for (let i = 0; i < length; i++) {
    if (i % 60 === 0) drift = (next() - 0.5) * 0.012;
    const open = price;
    const move = drift + (next() - 0.5) * 0.06;
    const close = Math.max(1, open * (1 + move));
    const high = Math.max(open, close) * (1 + next() * 0.02);
    const low = Math.min(open, close) * (1 - next() * 0.02);
    const quoteVolume = 1_000_000 * (0.5 + next() * (next() > 0.93 ? 4 : 1));
    candles.push({ openTime: i * DAY, closeTime: (i + 1) * DAY - 1, open, high, low, close, volume: quoteVolume / close, quoteVolume });
    price = close;
  }
  return candles;
}

describe("indicadores nuevos", () => {
  it("el ADX es alto en una tendencia limpia y +DI supera a −DI si sube", () => {
    const up: Candle[] = Array.from({ length: 80 }, (_, i) => {
      const base = 100 + i * 2;
      return { openTime: i * DAY, closeTime: (i + 1) * DAY - 1, open: base, high: base + 2.5, low: base - 0.5, close: base + 2, volume: 1, quoteVolume: 1 };
    });
    const series = adx(up, 14);
    expect(series.adx[27]).toBeGreaterThan(0);
    expect(series.adx.at(-1)!).toBeGreaterThan(50);
    expect(series.plusDi.at(-1)!).toBeGreaterThan(series.minusDi.at(-1)!);
    expect(Number.isNaN(series.adx[26]!)).toBe(true);
  });

  it("máximos y mínimos móviles incluyen el valor actual", () => {
    expect(rollingMax([1, 5, 2, 4, 3], 3)).toEqual([Number.NaN, Number.NaN, 5, 5, 4]);
    expect(rollingMin([1, 5, 2, 4, 3], 3)).toEqual([Number.NaN, Number.NaN, 1, 2, 2]);
  });
});

describe("estrategias con reglas", () => {
  const candles = syntheticMarket(700, 7);
  const full = buildStrategyContext(candles);

  it("ninguna estrategia mira el futuro: la señal de un día es la misma con o sin los días siguientes", () => {
    // Igual que el lookahead-analysis de freqtrade: se recalcula todo cortando la historia en
    // cada día y se compara la señal con la calculada sobre la historia completa.
    for (let i = STRATEGY_WARMUP; i < candles.length; i += 3) {
      const truncated = buildStrategyContext(candles.slice(0, i + 1));
      for (const id of STRATEGY_IDS) {
        expect(strategySignal(id, truncated, i), `${id} en la vela ${i}`).toBe(strategySignal(id, full, i));
      }
    }
  });

  it("todas dan señales en un mercado con tendencias y rangos", () => {
    for (const id of STRATEGY_IDS) {
      const signals = candles.map((_, i) => strategySignal(id, full, i)).filter(Boolean);
      expect(signals.length, id).toBeGreaterThan(0);
    }
  });

  it("no hay señales antes de tener historia suficiente", () => {
    for (const id of STRATEGY_IDS) expect(strategySignal(id, full, STRATEGY_WARMUP - 1)).toBeNull();
  });

  it("la bandera pone el objetivo a un mástil de la entrada (y sin bandera no hay niveles)", () => {
    // Base plana, mástil de 99 a 120, pausa entre 116 y 119,5 y hoy cierra en 121, sobre la pausa.
    const rows: Array<[number, number, number, number]> = [
      ...Array.from({ length: 240 }, () => [100, 101, 99, 100] as [number, number, number, number]),
      [100, 104, 99.5, 103.5],
      [103.5, 108, 103, 107.5],
      [107.5, 112, 107, 111.5],
      [111.5, 116, 111, 115.5],
      [115.5, 120, 115, 119.5],
      [119.5, 119.5, 117, 118],
      [118, 118.5, 116, 117],
      [117, 118, 116.5, 117.5],
      [117.5, 121.5, 117.2, 121],
    ];
    const flagCandles: Candle[] = rows.map(([open, high, low, close], i) => ({ openTime: i * DAY, closeTime: (i + 1) * DAY - 1, open, high, low, close, volume: 1, quoteVolume: 1 }));
    const ctx = buildStrategyContext(flagCandles);
    const i = flagCandles.length - 1;
    expect(strategySignal("bandera", ctx, i)).toBe("long");
    expect(strategySignal("bandera", ctx, i - 1)).toBeNull();
    const levels = strategyLevels("bandera", ctx, i, "long", 121)!;
    expect(levels.target).toBeCloseTo(121 + 21, 10);
    expect(levels.stop).toBeCloseTo(121 - 1.5 * ctx.atr14[i]!, 10);
    expect(strategyLevels("bandera", ctx, i - 1, "long", 118)).toBeNull();
    const farther = scaledExits(STRATEGIES.bandera.exits, 1, 1.25);
    expect(farther.target).toEqual({ kind: "mastil", factor: 1.25 });
    expect(strategyLevels("bandera", ctx, i, "long", 121, farther)!.target).toBeCloseTo(121 + 1.25 * 21, 10);
  });

  it("la ruptura necesita cerrar sobre el máximo de 20 días con volumen alto", () => {
    const flat: Candle[] = Array.from({ length: 260 }, (_, i) => {
      const wobble = i % 2 === 0 ? 1 : -1;
      return { openTime: i * DAY, closeTime: (i + 1) * DAY - 1, open: 100, high: 101 + wobble * 0.2, low: 99, close: 100 + wobble * 0.3, volume: 1, quoteVolume: 1000 };
    });
    const breakout = (volume: number): Candle[] => [
      ...flat,
      { openTime: 260 * DAY, closeTime: 261 * DAY - 1, open: 100, high: 106, low: 99.8, close: 105, volume: 1, quoteVolume: volume },
    ];
    const withVolume = breakout(2000);
    expect(strategySignal("ruptura", buildStrategyContext(withVolume), 260)).toBe("long");
    expect(strategySignal("ruptura", buildStrategyContext(breakout(1200)), 260)).toBeNull();
  });

  it("los niveles salen de las reglas de la estrategia", () => {
    const i = candles.length - 1;
    const levels = strategyLevels("retroceso", full, i, "long", 100)!;
    expect(levels.stop).toBeCloseTo(100 - 1.5 * full.atr14[i]!, 10);
    expect(levels.target).toBeCloseTo(100 + 3 * full.atr14[i]!, 10);
    const plan = strategyExitPlan("retroceso", levels);
    expect(plan.breakevenAfter).toBeCloseTo(levels.risk, 10);
    expect(plan.maxHoldHours).toBe(STRATEGIES.retroceso.exits.maxBars * 24);
    const short = strategyLevels("cruce-medias", full, i, "short", 100)!;
    expect(short.stop).toBeGreaterThan(100);
    expect(short.target).toBeLessThan(100);
  });

  it("la prueba de sensibilidad escala el stop y el objetivo, pero no un objetivo en la media", () => {
    const i = candles.length - 1;
    const wider = scaledExits(STRATEGIES.retroceso.exits, 1.25, 0.75);
    expect(wider.stopAtr).toBeCloseTo(1.5 * 1.25, 10);
    expect(wider.target).toEqual({ kind: "atr", atr: 3 * 0.75 });
    expect(wider.maxBars).toBe(STRATEGIES.retroceso.exits.maxBars);
    const levels = strategyLevels("retroceso", full, i, "long", 100, wider)!;
    expect(levels.stop).toBeCloseTo(100 - 1.5 * 1.25 * full.atr14[i]!, 10);
    expect(levels.target).toBeCloseTo(100 + 3 * 0.75 * full.atr14[i]!, 10);
    expect(scaledExits(STRATEGIES["rebote-bandas"].exits, 0.75, 1.25).target).toEqual({ kind: "media" });
  });

  it("la prueba con otras reglas de salida usa esas reglas (y con las suyas da lo mismo que sin indicarlas)", () => {
    const own = backtestStrategy("SOLUSDT", candles, "ruptura");
    const same = backtestStrategy("SOLUSDT", candles, "ruptura", { exits: STRATEGIES.ruptura.exits, context: full });
    expect(same.trades).toEqual(own.trades);
    const tight = backtestStrategy("SOLUSDT", candles, "ruptura", { exits: scaledExits(STRATEGIES.ruptura.exits, 0.75, 1), context: full });
    for (const [a, b] of own.trades.map((t, k) => [t, tight.trades[k]] as const)) {
      if (!b || a.entryTime !== b.entryTime) break;
      // Mismo punto de entrada, stop un 25 % más cerca.
      expect(Math.abs(b.entryPrice - b.stop)).toBeCloseTo(0.75 * Math.abs(a.entryPrice - a.stop), 8);
    }
  });

  it("el filtro de BTC mira sólo hasta ese día y deja pasar las señales a favor del mercado", () => {
    const btc = syntheticMarket(700, 11);
    const regime = btcRegime(btc);
    // Sin dato mientras la EMA de 200 días no tiene historia.
    expect(regime.has(btc[198]!.openTime)).toBe(false);
    expect(regime.has(btc[199]!.openTime)).toBe(true);
    // El régimen de un día es el mismo con o sin los días siguientes (no mira el futuro).
    const truncated = btcRegime(btc.slice(0, 400));
    for (let i = 199; i < 400; i++) expect(truncated.get(btc[i]!.openTime)).toBe(regime.get(btc[i]!.openTime));
    expect(new Set(regime.values())).toEqual(new Set(["alcista", "bajista"]));

    const allow = (direction: "long" | "short", day: number) => withMarket(regime, direction, day);
    for (const id of STRATEGY_IDS) {
      const all = backtestStrategy("SOLUSDT", candles, id, { context: full });
      const filtered = backtestStrategy("SOLUSDT", candles, id, { context: full, allow });
      for (const t of filtered.trades) expect(withMarket(regime, t.direction, t.signalTime), `${id} ${t.signalTime}`).toBe(true);
      // Con el filtro nunca hay más señales que sin él.
      const signalsWith = candles.filter((c, i) => strategySignal(id, full, i) !== null && allow(strategySignal(id, full, i)!, c.openTime)).length;
      const signalsWithout = candles.filter((_, i) => strategySignal(id, full, i) !== null).length;
      expect(signalsWith).toBeLessThanOrEqual(signalsWithout);
      if (all.trades.some((t) => !withMarket(regime, t.direction, t.signalTime))) expect(filtered.trades).not.toEqual(all.trades);
    }
    // Un día sin dato deja pasar la señal.
    expect(withMarket(new Map(), "short", 0)).toBe(true);
  });

  it("la prueba con el pasado sólo usa operaciones completas y respeta el plazo máximo", () => {
    for (const id of STRATEGY_IDS) {
      const { trades } = backtestStrategy("SOLUSDT", candles, id);
      for (const t of trades) {
        expect(t.entryTime).toBeGreaterThan(t.signalTime);
        expect(t.exitTime).toBeGreaterThanOrEqual(t.entryTime);
        expect(t.bars).toBeLessThanOrEqual(STRATEGIES[id].exits.maxBars);
        expect(Number.isFinite(t.returnPct)).toBe(true);
      }
    }
  });
});

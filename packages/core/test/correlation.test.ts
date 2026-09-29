import { describe, expect, it } from "vitest";
import { alignedReturns, betaTo, correlatedPositions, correlation } from "../src";

const DAY = 86_400_000;

/** Cierres diarios desde rendimientos dados (empieza en 100). */
function closes(returns: readonly number[], start = 0): Array<{ t: number; close: number }> {
  let price = 100;
  const out = [{ t: start, close: price }];
  returns.forEach((r, i) => {
    price *= Math.exp(r);
    out.push({ t: start + (i + 1) * DAY, close: price });
  });
  return out;
}

/** Rendimientos inventados con semilla. */
function noise(n: number, seed: number): number[] {
  let state = seed >>> 0;
  return Array.from({ length: n }, () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 2 ** 32 - 0.5) * 0.08;
  });
}

describe("correlación entre posiciones", () => {
  const market = noise(90, 1);
  const own = noise(90, 2);
  // Una moneda que sigue al mercado casi igual y otra que va por su cuenta.
  const follower = market.map((r, i) => r * 1.3 + own[i]! * 0.2);
  const loner = noise(90, 3);

  it("mide la correlación de los rendimientos diarios de las fechas que tienen las dos", () => {
    expect(correlation(market, market)).toBeCloseTo(1, 10);
    expect(correlation(market, market.map((r) => -r))).toBeCloseTo(-1, 10);
    expect(correlation(market, follower)!).toBeGreaterThan(0.9);
    expect(Math.abs(correlation(market, loner)!)).toBeLessThan(0.3);
    // Pocos datos o una serie quieta: no hay correlación que medir.
    expect(correlation(market.slice(0, 10), follower.slice(0, 10))).toBeNull();
    expect(correlation(market, market.map(() => 0))).toBeNull();
    // Sólo cuentan las fechas comunes: una serie que empieza después se alinea por fecha.
    const [x, y] = alignedReturns(closes(market), closes(follower.slice(30), 30 * DAY));
    // 61 fechas en común (del día 30 al 90): 60 rendimientos.
    expect(x).toHaveLength(60);
    expect(y).toHaveLength(60);
    expect(correlation(x, y)!).toBeGreaterThan(0.9);
  });

  it("la beta dice cuánto se mueve una moneda cuando BTC se mueve 1 %", () => {
    // La que sigue al mercado se mueve 1,3 veces (más un poco de ruido propio).
    const result = betaTo(closes(market), closes(follower))!;
    expect(result.beta).toBeGreaterThan(1.2);
    expect(result.beta).toBeLessThan(1.4);
    expect(result.correlation).toBeGreaterThan(0.9);
    // Contra sí mismo, exactamente 1.
    expect(betaTo(closes(market), closes(market))!.beta).toBeCloseTo(1, 10);
    expect(betaTo(closes(market.slice(0, 5)), closes(follower.slice(0, 5)))).toBeNull();
  });

  it("dos longs que se mueven juntos suman riesgo; un long y un short así se cubren", () => {
    const trade = { symbol: "SOLUSDT", direction: "long" as const, closes: closes(follower) };
    const found = correlatedPositions(trade, [
      { symbol: "BTCUSDT", direction: "long", closes: closes(market) },
      { symbol: "ETHUSDT", direction: "short", closes: closes(market) },
      { symbol: "XMRUSDT", direction: "long", closes: closes(loner) },
      { symbol: "SOLUSDT", direction: "long", closes: closes(follower) },
    ]);
    expect(found.map((p) => [p.symbol, p.effect])).toEqual([
      ["SOLUSDT", "suma"],
      ["BTCUSDT", "suma"],
      ["ETHUSDT", "cubre"],
    ]);
    expect(found[1]!.correlation).toBeGreaterThan(0.9);
  });
});

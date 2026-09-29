import { describe, expect, it } from "vitest";
import { drawdownPeriods, riskOfRuin } from "../src";

const DAY = 86_400_000;

describe("riesgo de ruina", () => {
  it("con sólo pérdidas siempre cae; con sólo ganancias, nunca", () => {
    const losses = Array.from({ length: 30 }, () => -1);
    const ruined = riskOfRuin(losses, 5, { runs: 200 })!;
    // 100 pérdidas de 5 %: el portafolio queda en 0,95^100 (cae más de 99 %).
    expect(ruined.drawdownOdds).toEqual([
      { drawdownPct: 30, probabilityPct: 100 },
      { drawdownPct: 50, probabilityPct: 100 },
    ]);
    expect(ruined.medianReturnPct).toBeCloseTo((0.95 ** 100 - 1) * 100, 8);
    const wins = riskOfRuin(Array.from({ length: 30 }, () => 1), 5, { runs: 200 })!;
    expect(wins.drawdownOdds.every((o) => o.probabilityPct === 0)).toBe(true);
    expect(riskOfRuin(losses.slice(0, 10), 1)).toBeNull();
  });

  it("arriesgar más por operación sube la probabilidad de una caída grande", () => {
    // Una estrategia que gana 2R el 40 % de las veces y pierde 1R el resto (esperanza +0,2R).
    const results = Array.from({ length: 200 }, (_, i) => (i % 5 < 2 ? 2 : -1));
    const odds = [0.5, 1, 2, 5].map((risk) => riskOfRuin(results, risk, { runs: 1000, block: 1 })!.drawdownOdds[0]!.probabilityPct);
    for (let i = 1; i < odds.length; i++) expect(odds[i]).toBeGreaterThanOrEqual(odds[i - 1]!);
    expect(odds[0]).toBe(0);
    expect(odds.at(-1)!).toBeGreaterThan(10);
  });

  it("sortear tramos seguidos mantiene juntas las rachas malas", () => {
    // Pierde 8 seguidas y después gana 8 seguidas: con tramos, las rachas quedan enteras.
    const clustered = Array.from({ length: 160 }, (_, i) => (Math.floor(i / 8) % 2 === 0 ? -1 : 1.3));
    const loose = riskOfRuin(clustered, 5, { runs: 2000, block: 1 })!.drawdownOdds[0]!.probabilityPct;
    const blocks = riskOfRuin(clustered, 5, { runs: 2000, block: 10 })!.drawdownOdds[0]!.probabilityPct;
    expect(blocks).toBeGreaterThan(loose);
  });
});

describe("peores caídas", () => {
  it("encuentra cada caída, su fondo y cuándo se recuperó (o que todavía no)", () => {
    const curve = [100, 120, 90, 110, 125, 100, 110].map((equity, i) => ({ t: i * DAY, equity }));
    const periods = drawdownPeriods(curve);
    expect(periods).toHaveLength(2);
    // 120 → 90 (−25 %), y volvió al máximo el día 4 (125).
    expect(periods[0]).toEqual({ start: DAY, valley: 2 * DAY, end: 4 * DAY, depthPct: expect.closeTo(25, 10) });
    // 125 → 100 (−20 %): todavía no se recupera.
    expect(periods[1]).toEqual({ start: 4 * DAY, valley: 5 * DAY, end: null, depthPct: expect.closeTo(20, 10) });
    expect(drawdownPeriods([])).toEqual([]);
  });
});

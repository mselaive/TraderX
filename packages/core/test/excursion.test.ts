import { describe, expect, it } from "vitest";
import { summarizeExcursions, tradeExcursion } from "../src";

describe("cuánto llegó a ganar y a perder (MFE y MAE)", () => {
  it("mide en R desde la entrada, para longs y shorts", () => {
    // Long a 100 con stop en 95 (1R = 5): llegó a 112 (+2,4R), bajó a 97 (−0,6R) y cerró en 104 (+0,8R).
    expect(tradeExcursion({ direction: "long", entry: 100, initialStop: 95, exit: 104, maxPrice: 112, minPrice: 97 })).toEqual({
      mfeR: expect.closeTo(2.4, 10),
      maeR: expect.closeTo(-0.6, 10),
      resultR: expect.closeTo(0.8, 10),
    });
    // Short a 100 con stop en 104 (1R = 4): bajó a 96 (+1R), subió a 104 y cerró por stop (−1R).
    expect(tradeExcursion({ direction: "short", entry: 100, initialStop: 104, exit: 104, maxPrice: 104, minPrice: 96 })).toEqual({
      mfeR: 1,
      maeR: -1,
      resultR: -1,
    });
    // Nunca fue ganando: el MFE es 0.
    expect(tradeExcursion({ direction: "long", entry: 100, initialStop: 95, exit: 95, maxPrice: 99, minPrice: 95 })!.mfeR).toBe(0);
    expect(tradeExcursion({ direction: "long", entry: 100, initialStop: null, exit: 95, maxPrice: 99, minPrice: 95 })).toBeNull();
    // Un cierre a mano no pasa por la revisión: su precio de salida cuenta como tocado.
    expect(tradeExcursion({ direction: "long", entry: 100, initialStop: 95, exit: 110, maxPrice: 101, minPrice: 99 })!.mfeR).toBeCloseTo(2, 10);
    // Con toma parcial: la mitad a 105 (+1R) y el resto en la entrada (0R) suman +0,5R.
    expect(
      tradeExcursion({ direction: "long", entry: 100, initialStop: 95, exit: 100, maxPrice: 106, minPrice: 99, partial: { price: 105, fraction: 0.5 } })!.resultR,
    ).toBeCloseTo(0.5, 10);
  });

  it("resume: las perdedoras que llegaron a 1R y cuánto se llevan las ganadoras", () => {
    const summary = summarizeExcursions([
      { mfeR: 2.4, maeR: -0.6, resultR: 0.8 },
      { mfeR: 1.2, maeR: -1, resultR: -1 },
      { mfeR: 0.3, maeR: -1, resultR: -1 },
      { mfeR: 3, maeR: -0.2, resultR: 3 },
    ])!;
    expect(summary.trades).toBe(4);
    expect(summary.losers).toBe(2);
    expect(summary.losersReached1R).toBe(1);
    // Ganadoras: se llevaron 0,8 + 3 de 2,4 + 3 que llegaron a ganar.
    expect(summary.winnersCapturePct).toBeCloseTo((3.8 / 5.4) * 100, 10);
    expect(summary.avgMfeR).toBeCloseTo((2.4 + 1.2 + 0.3 + 3) / 4, 10);
    expect(summarizeExcursions([])).toBeNull();
  });
});

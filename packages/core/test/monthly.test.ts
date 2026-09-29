import { describe, expect, it } from "vitest";
import { bestMonthDependence, monthlyReturns, yearlyFromMonths } from "../src";

const at = (year: number, month: number, day: number) => Date.UTC(year, month, day);

describe("resultado de cada mes", () => {
  it("mide cada mes contra el cierre del anterior y el primero contra el capital inicial", () => {
    const months = monthlyReturns(
      [
        { t: at(2025, 0, 10), equity: 10_500 },
        { t: at(2025, 0, 28), equity: 11_000 },
        { t: at(2025, 1, 15), equity: 9_900 },
      ],
      10_000,
    );
    expect(months).toHaveLength(2);
    expect(months[0]).toMatchObject({ year: 2025, month: 0 });
    expect(months[0]!.returnPct).toBeCloseTo(10, 10);
    expect(months[1]!.returnPct).toBeCloseTo(-10, 10);
  });

  it("un mes sin movimientos cuenta como 0 %, sin huecos", () => {
    const months = monthlyReturns([
      { t: at(2025, 10, 5), equity: 100 },
      { t: at(2026, 1, 5), equity: 120 },
    ]);
    expect(months.map((m) => [m.year, m.month])).toEqual([
      [2025, 10],
      [2025, 11],
      [2026, 0],
      [2026, 1],
    ]);
    expect(months[1]!.returnPct).toBe(0);
    expect(months[3]!.returnPct).toBeCloseTo(20, 10);
  });

  it("el año compone sus meses", () => {
    const years = yearlyFromMonths([
      { year: 2025, month: 0, returnPct: 10 },
      { year: 2025, month: 1, returnPct: -10 },
      { year: 2026, month: 0, returnPct: 5 },
    ]);
    expect(years[0]!.returnPct).toBeCloseTo((1.1 * 0.9 - 1) * 100, 10);
    expect(years[1]).toEqual({ year: 2026, returnPct: expect.closeTo(5, 10) });
    expect(monthlyReturns([])).toEqual([]);
  });

  it("dice cuánto quedaría sin el mejor mes", () => {
    // +48,7 % en total gracias a un solo mes de +70 %: sin él, habría perdido.
    const dependence = bestMonthDependence([
      { year: 2026, month: 7, returnPct: -12.5 },
      { year: 2026, month: 8, returnPct: 70 },
    ])!;
    expect(dependence.best.month).toBe(8);
    expect(dependence.totalPct).toBeCloseTo((0.875 * 1.7 - 1) * 100, 10);
    expect(dependence.withoutBestPct).toBeCloseTo(-12.5, 10);
    expect(bestMonthDependence([])).toBeNull();
  });
});

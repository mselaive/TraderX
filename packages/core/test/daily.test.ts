import { describe, expect, it } from "vitest";
import { dailyResults, localDay, shiftDay } from "../src";

describe("días locales", () => {
  it("usa el día de la zona horaria del jugador", () => {
    const t = Date.UTC(2026, 8, 29, 2, 0); // 29 de septiembre, 02:00 UTC = 28 de septiembre, 23:00 en Chile
    expect(localDay(t, "UTC")).toBe("2026-09-29");
    expect(localDay(t, "America/Santiago")).toBe("2026-09-28");
  });

  it("avanza y retrocede días de calendario, también entre meses", () => {
    expect(shiftDay("2026-10-01", -1)).toBe("2026-09-30");
    expect(shiftDay("2026-09-29", 3)).toBe("2026-10-02");
  });
});

describe("resultado día por día", () => {
  it("cada día parte donde terminó el anterior y hoy termina en el valor de ahora", () => {
    const days = dailyResults({
      today: "2026-09-29",
      days: 3,
      endOfDay: [
        { day: "2026-09-26", equity: 10_000 },
        { day: "2026-09-27", equity: 10_100 },
        { day: "2026-09-29", equity: 10_040 },
      ],
      trades: [
        { day: "2026-09-27", pnl: 120 },
        { day: "2026-09-27", pnl: -20 },
        { day: "2026-09-29", pnl: -10 },
      ],
      initial: 10_000,
      current: 10_050,
    });
    expect(days.map((d) => d.day)).toEqual(["2026-09-27", "2026-09-28", "2026-09-29"]);
    expect(days[0]).toMatchObject({ start: 10_000, end: 10_100, change: 100, closed: 2, wins: 1, realized: 100 });
    expect(days[0]!.changePct).toBeCloseTo(1, 10);
    // Sin fotos del balance ese día: se arrastra el valor anterior.
    expect(days[1]).toMatchObject({ start: 10_100, end: 10_100, change: 0, closed: 0 });
    expect(days[2]).toMatchObject({ start: 10_100, end: 10_050, change: -50, closed: 1, wins: 0, realized: -10 });
  });

  it("si faltan fotos justo antes de la ventana, parte del último valor conocido y no del capital inicial", () => {
    const days = dailyResults({ today: "2026-09-29", days: 2, endOfDay: [], trades: [], baseline: 12_000, initial: 10_000, current: 12_050 });
    expect(days.map((d) => d.change)).toEqual([0, 50]);
  });

  it("si no hay nada antes de la ventana, parte del capital inicial", () => {
    const days = dailyResults({ today: "2026-09-29", days: 2, endOfDay: [], trades: [], initial: 10_000, current: 10_250 });
    expect(days.map((d) => d.change)).toEqual([0, 250]);
    expect(days[1]!.changePct).toBeCloseTo(2.5, 10);
  });
});

import { describe, expect, it } from "vitest";
import { weeklyDue } from "../src/telegram/weekly";

describe("resumen de la semana por Telegram", () => {
  it("toca el domingo desde las 20:00 en la hora de cada uno, una sola vez", () => {
    // Domingo 4 de octubre de 2026 a las 20:30 en Chile (UTC−3): las 23:30 UTC.
    const sunday = new Date(Date.UTC(2026, 9, 4, 23, 30));
    expect(weeklyDue("America/Santiago", null, sunday)).toBe(true);
    // A las 19:00 todavía no.
    expect(weeklyDue("America/Santiago", null, new Date(Date.UTC(2026, 9, 4, 22, 0)))).toBe(false);
    // Si ya salió hoy (20:05), no otra vez; si salió el domingo anterior, sí.
    expect(weeklyDue("America/Santiago", new Date(Date.UTC(2026, 9, 4, 23, 5)).toISOString(), sunday)).toBe(false);
    expect(weeklyDue("America/Santiago", new Date(Date.UTC(2026, 8, 27, 23, 5)).toISOString(), sunday)).toBe(true);
    // Un lunes, no (aunque sean las 20:30).
    expect(weeklyDue("America/Santiago", null, new Date(Date.UTC(2026, 9, 5, 23, 30)))).toBe(false);
    // Es la hora de cada uno: a esa misma hora en Madrid ya es lunes.
    expect(weeklyDue("Europe/Madrid", null, sunday)).toBe(false);
  });
});

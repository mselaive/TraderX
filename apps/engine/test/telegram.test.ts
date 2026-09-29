import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BinanceError } from "@tradex/portfolio";
import { alertMessage, createAlertFromText } from "../src/telegram/alerts";
import { lockLine, recentLine } from "../src/telegram/commands";
import { briefingDue, localClock } from "../src/telegram/schedule";

// Santiago está en UTC-3 a fines de septiembre: las 10:00 locales son las 13:00 UTC.
const santiago = { briefing_hour: 10, timezone: "America/Santiago", telegram_last_briefing_at: null };
const at = (iso: string) => new Date(iso);

describe("horario del briefing de Telegram", () => {
  it("calcula la hora local y la medianoche de la zona horaria", () => {
    const clock = localClock("America/Santiago", at("2026-09-29T13:00:00Z"));
    expect(clock.hour).toBe(10);
    expect(clock.midnight.toISOString()).toBe("2026-09-29T03:00:00.000Z");
  });

  it("lo manda a su hora si hay un briefing de hoy", () => {
    expect(briefingDue(santiago, "2026-09-29T03:50:00Z", at("2026-09-29T12:59:00Z"))).toBe(false);
    expect(briefingDue(santiago, "2026-09-29T03:50:00Z", at("2026-09-29T13:00:00Z"))).toBe(true);
  });

  it("no manda un briefing viejo con la fecha de hoy", () => {
    expect(briefingDue(santiago, "2026-09-28T04:54:00Z", at("2026-09-29T13:00:00Z"))).toBe(false);
  });

  it("si el bot estuvo apagado a esa hora, lo manda apenas vuelve", () => {
    const profile = { ...santiago, telegram_last_briefing_at: "2026-09-28T13:00:00Z" };
    expect(briefingDue(profile, "2026-09-29T03:50:00Z", at("2026-09-29T18:00:00Z"))).toBe(true);
  });

  it("uno por día, y nunca el mismo briefing dos veces", () => {
    const sentToday = { ...santiago, telegram_last_briefing_at: "2026-09-29T13:01:00Z" };
    expect(briefingDue(sentToday, "2026-09-29T03:50:00Z", at("2026-09-29T18:00:00Z"))).toBe(false);
    // Salió ayer a las 17:00 y se mandó a las 17:05: hoy a las 10:00 todavía es reciente, pero ya lo tiene.
    const sentYesterday = { ...santiago, telegram_last_briefing_at: "2026-09-28T20:05:00Z" };
    expect(briefingDue(sentYesterday, "2026-09-28T20:00:00Z", at("2026-09-29T13:00:00Z"))).toBe(false);
  });

  it("respeta la zona horaria de cada usuario y espera si todavía no hay briefing", () => {
    const utc = { briefing_hour: 8, timezone: "UTC", telegram_last_briefing_at: null };
    expect(briefingDue(utc, "2026-09-29T03:50:00Z", at("2026-09-29T08:30:00Z"))).toBe(true);
    expect(briefingDue(utc, null, at("2026-09-29T08:30:00Z"))).toBe(false);
  });
});

describe("líneas de los mensajes", () => {
  const day = (date: string, start: number, end: number) => ({
    day: date,
    start,
    end,
    change: end - start,
    changePct: ((end - start) / start) * 100,
    closed: 0,
    wins: 0,
    realized: 0,
  });

  it("ayer y los últimos días en una línea", () => {
    const days = [day("2026-09-27", 10_000, 10_000), day("2026-09-28", 10_000, 9_978.54), day("2026-09-29", 9_978.54, 9_986.96)];
    expect(recentLine(days)).toBe("Ayer −21,46 US$ (−0,21%) · 3 días −13,04 US$ · día por día: /semana");
    expect(recentLine(days.slice(-1))).toBeNull();
  });

  it("un freno de seguridad en una línea, con la hora del jugador", () => {
    const lock = { kind: "racha_stops" as const, symbol: null, until: Date.UTC(2026, 8, 30, 13, 0), title: "Pausa por racha de stops", detail: "" };
    expect(lockLine(lock, "America/Santiago")).toBe("🧯 Pausa por racha de stops hasta el mié 30, 10:00");
  });

  it("el máximo de operaciones abiertas no tiene hora: dice hasta cuándo en palabras", () => {
    const lock = {
      kind: "maximo_abiertas" as const,
      symbol: null,
      until: null,
      untilText: "hasta que tengas menos de 5 abiertas",
      title: "Máximo de operaciones abiertas",
      detail: "",
    };
    expect(lockLine(lock, "America/Santiago")).toBe("🧯 Máximo de operaciones abiertas: hasta que tengas menos de 5 abiertas");
  });
});

describe("alertas de precio por Telegram", () => {
  const profile = { user_id: "u1", timezone: "America/Santiago" } as Parameters<typeof createAlertFromText>[1];
  /** Una base de mentira que guarda lo que se inserta (o devuelve un error). */
  const fakeDb = (error: { code: string; message: string } | null = null) => {
    const inserted: unknown[] = [];
    const db = { from: () => ({ insert: async (row: unknown) => (inserted.push(row), { error }) }) } as unknown as SupabaseClient;
    return { db, inserted };
  };
  /** El precio de ahora de mentira: una moneda que no está da el error de Binance para símbolos que no existen. */
  const prices = (map: Record<string, number>) => async (symbol: string) => {
    const price = map[symbol];
    if (price === undefined) throw new BinanceError(400, "/fapi/v1/premiumIndex");
    return price;
  };

  it("crea la alerta hacia donde tiene que ir el precio", async () => {
    const { db, inserted } = fakeDb();
    const reply = await createAlertFromText(db, profile, " SOL 125 comprar si rompe", prices({ SOLUSDT: 119.3 }));
    expect(reply).toContain("te aviso cuando <b>SOL</b> suba a <b>125,00</b>");
    expect(inserted).toEqual([{ user_id: "u1", symbol: "SOLUSDT", direction: "sube", price: 125, note: "comprar si rompe" }]);
  });

  it("entiende 84.000 como ochenta y cuatro mil si BTC está cerca de eso", async () => {
    const { db, inserted } = fakeDb();
    await createAlertFromText(db, profile, "BTC 84.000", prices({ BTCUSDT: 83_200 }));
    expect(inserted).toEqual([{ user_id: "u1", symbol: "BTCUSDT", direction: "sube", price: 84_000, note: null }]);
  });

  it("explica qué falta, si no encuentra la moneda o si el precio parece un error", async () => {
    const { db, inserted } = fakeDb();
    expect(await createAlertFromText(db, profile, "", prices({}))).toContain("/alerta SOL 125");
    expect(await createAlertFromText(db, profile, "NOEXISTE 5", prices({}))).toContain("No encontré NOEXISTE");
    expect(await createAlertFromText(db, profile, "SOL 12500", prices({ SOLUSDT: 119.3 }))).toContain("demasiado lejos");
    // Binance sin responder no es lo mismo que una moneda que no existe.
    const down = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await createAlertFromText(db, profile, "SOL 125", down)).toContain("Binance no responde");
    expect(inserted).toEqual([]);
  });

  it("con el máximo de alertas, repite lo que dice la base", async () => {
    const { db } = fakeDb({ code: "P0001", message: "Ya tienes 20 alertas activas: borra alguna para crear otra." });
    expect(await createAlertFromText(db, profile, "SOL 125", prices({ SOLUSDT: 119.3 }))).toBe("Ya tienes 20 alertas activas: borra alguna para crear otra.");
  });

  it("el aviso dice a qué precio llegó y la nota", () => {
    const text = alertMessage({ symbol: "SOLUSDT", direction: "baja", price: 110, note: "zona de compra" }, 109.8);
    expect(text).toContain("<b>SOL bajó a 110,00</b> (ahora 109,80)");
    expect(text).toContain("Tu nota: <i>zona de compra</i>");
  });
});

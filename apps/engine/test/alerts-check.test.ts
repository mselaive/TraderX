import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Binance de mentira: el precio de ahora y las velas de 1 minuto que se piden.
const market = vi.hoisted(() => ({ mark: 0, candles: [] as Array<{ openTime: number; high: number; low: number }> }));
vi.mock("@tradex/portfolio", async (original) => ({
  ...(await original<typeof import("@tradex/portfolio")>()),
  getMarkPrices: async (symbols: readonly string[]) => new Map(symbols.map((s) => [s, market.mark])),
  getPriceCandles: async (_symbol: string, start: number, now: number) => market.candles.filter((c) => c.openTime >= start && c.openTime <= now),
}));

const { checkPriceAlerts } = await import("../src/telegram/alerts");

const MINUTE = 60_000;
const at = (d: number, h: number, m: number, s = 0) => Date.UTC(2026, 8, d, h, m, s);

interface Row {
  id: string;
  user_id: string;
  symbol: string;
  direction: "sube" | "baja";
  price: number;
  note: string | null;
  created_at: string;
  checked_at: string | null;
  triggered_at?: string | null;
}

/** Una base de mentira con lo justo que usa la revisión de alertas. */
function fakeDb(rows: Row[], chats: Record<string, number | null>) {
  const db = {
    from(table: string) {
      if (table === "trader_profiles") {
        return {
          select: () => ({ eq: (_: string, userId: string) => ({ maybeSingle: async () => ({ data: { telegram_chat_id: chats[userId] ?? null }, error: null }) }) }),
        };
      }
      return {
        select: () => ({
          is: () => ({ order: () => ({ range: async (from: number, to: number) => ({ data: rows.filter((r) => !r.triggered_at).slice(from, to + 1), error: null }) }) }),
        }),
        update: (values: { triggered_at?: string; checked_at?: string }) => ({
          eq: (_: string, id: string) => ({
            is: () => ({
              select: async () => {
                const row = rows.find((r) => r.id === id && !r.triggered_at);
                if (!row) return { data: [], error: null };
                row.triggered_at = values.triggered_at;
                return { data: [{ id }], error: null };
              },
            }),
          }),
          in: (_: string, ids: string[]) => ({
            is: async () => {
              for (const row of rows) if (ids.includes(row.id) && !row.triggered_at) row.checked_at = values.checked_at ?? row.checked_at;
              return { error: null };
            },
          }),
        }),
      };
    },
  };
  return db as unknown as SupabaseClient;
}

describe("revisión de las alertas de precio", () => {
  beforeEach(() => {
    market.mark = 0;
    market.candles = [];
  });

  it("una alerta creada después no se cumple con precios de antes de crearla", async () => {
    // A (SOL a 150) se revisó por última vez el lunes a las 22:00 y el bot se apagó. El martes a las
    // 09:00 SOL tocó 131 y volvió a 119. A las 12:00 se creó B (SOL a 125).
    market.candles = [{ openTime: at(29, 9, 0), high: 131, low: 118 }];
    market.mark = 119;
    const rows: Row[] = [
      { id: "a", user_id: "u1", symbol: "SOLUSDT", direction: "sube", price: 150, note: null, created_at: new Date(at(28, 20, 0)).toISOString(), checked_at: new Date(at(28, 22, 0)).toISOString() },
      { id: "b", user_id: "u1", symbol: "SOLUSDT", direction: "sube", price: 125, note: null, created_at: new Date(at(29, 12, 0)).toISOString(), checked_at: null },
    ];
    const sent: string[] = [];
    const result = await checkPriceAlerts(fakeDb(rows, { u1: 7 }), async (_, html) => void sent.push(html), at(29, 12, 30));
    expect(result).toEqual({ checked: 2, triggered: 0 });
    expect(sent).toEqual([]);
  });

  it("una mecha justo después de revisar cuenta, aunque el precio ya haya vuelto", async () => {
    // Revisó a las 10:35:20; SOL tocó 125,4 a las 10:35:40 y a las 10:36:10 está en 124.
    market.candles = [{ openTime: at(29, 10, 35), high: 125.4, low: 123.8 }];
    market.mark = 124;
    const rows: Row[] = [
      { id: "c", user_id: "u1", symbol: "SOLUSDT", direction: "sube", price: 125, note: "rompe", created_at: new Date(at(29, 10, 0)).toISOString(), checked_at: new Date(at(29, 10, 35, 20)).toISOString() },
    ];
    const sent: string[] = [];
    const result = await checkPriceAlerts(fakeDb(rows, { u1: 7 }), async (_, html) => void sent.push(html), at(29, 10, 36, 10));
    expect(result.triggered).toBe(1);
    expect(sent[0]).toContain("SOL subió a 125,00");
  });

  it("avisa a quien tiene Telegram vinculado y sin chat sólo la marca como cumplida", async () => {
    market.mark = 109;
    const rows: Row[] = [
      { id: "d", user_id: "u1", symbol: "SOLUSDT", direction: "baja", price: 110, note: null, created_at: new Date(at(29, 10, 0)).toISOString(), checked_at: new Date(at(29, 10, 5)).toISOString() },
      { id: "e", user_id: "u2", symbol: "SOLUSDT", direction: "baja", price: 110, note: null, created_at: new Date(at(29, 10, 0)).toISOString(), checked_at: new Date(at(29, 10, 5)).toISOString() },
    ];
    const chats: number[] = [];
    const result = await checkPriceAlerts(fakeDb(rows, { u1: 7, u2: null }), async (chat) => void chats.push(chat), at(29, 10, 6));
    expect(result.triggered).toBe(2);
    expect(chats).toEqual([7]);
    expect(rows.every((r) => r.triggered_at)).toBe(true);
  });
});

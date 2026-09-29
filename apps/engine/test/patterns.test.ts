import type { PatternReport, PatternStat } from "@tradex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { briefingPatternLines, buildPatterns, latestPatterns } from "../src/telegram/patterns";

const DAY = 86_400_000;
const horizon = (days: number, avgPct: number, baseAvgPct: number, hit: number, beats: number) => ({
  days,
  occurrences: 138,
  hitRatePct: hit,
  avgPct,
  baseHitRatePct: 52,
  baseAvgPct,
  beatsRandomPct: beats,
});
const stat = (id: PatternStat["id"], verdict: PatternStat["verdict"], occurrences = 138): PatternStat => ({
  id,
  occurrences,
  horizons: [1, 3, 5, 10].map((d) => horizon(d, 1.52, -0.74, 69, 99)),
  halves: [horizon(5, 1, 0, 60, 80), horizon(5, 2, 0, 70, 99)],
  verdict,
});

const report: PatternReport = {
  study: {
    coins: 28,
    days: 35662,
    from: 0,
    to: 1000 * DAY,
    splitTime: 500 * DAY,
    mainHorizon: 5,
    stats: [stat("estrella_atardecer", "le_gana"), stat("bandera_alcista", "le_gana", 288), stat("doji", "azar", 2062), stat("tres_cuervos", "pocos", 20)],
  },
  recent: [
    { symbol: "HBARUSDT", baseAsset: "HBAR", id: "bandera_alcista", direction: "long", time: Date.UTC(2026, 8, 28), close: 0.122, age: 0, sincePct: 0 },
    { symbol: "XLMUSDT", baseAsset: "XLM", id: "bandera_alcista", direction: "long", time: Date.UTC(2026, 8, 28), close: 0.23, age: 0, sincePct: 0 },
    { symbol: "ETHUSDT", baseAsset: "ETH", id: "doji", direction: "long", time: Date.UTC(2026, 8, 28), close: 2687, age: 0, sincePct: 0 },
    { symbol: "SOLUSDT", baseAsset: "SOL", id: "estrella_atardecer", direction: "short", time: Date.UTC(2026, 8, 26), close: 120, age: 2, sincePct: 1.5 },
  ],
};

/** Una base de datos de mentira que devuelve el reporte guardado. */
function fakeDb(patterns: unknown): SupabaseClient {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    limit: () => query,
    maybeSingle: async () => ({ data: patterns === undefined ? null : { patterns }, error: null }),
  };
  return { from: () => query } as unknown as SupabaseClient;
}

describe("patrones en Telegram", () => {
  it("en el briefing, sólo los de la última vela que le ganan al azar, juntos por patrón", () => {
    expect(briefingPatternLines(report)).toEqual(["📐 <b>Patrones que le ganan al azar</b> (en la última vela): bandera alcista en HBAR y XLM"]);
    // La estrella de SOL es de hace dos días y el doji no se distingue del azar: no salen.
    expect(briefingPatternLines({ ...report, recent: report.recent.slice(2) })).toEqual([]);
    expect(briefingPatternLines(null)).toEqual([]);
  });

  it("/patrones: los que le ganan al azar con sus números, los demás agrupados y los de los últimos días", async () => {
    const [message] = await buildPatterns(fakeDb(report), "https://tradex.test");
    const html = message!.html ?? "";
    expect(html).toContain("<b>Estrella del atardecer</b> (anticipa bajada): a una semana, +1,52% en promedio hacia ahí (al azar −0,74%)");
    expect(html).toContain("➖ No se distinguen del azar: Doji");
    expect(html).toContain("❔ Muy pocas veces para saber: Tres cuervos negros");
    // Primero los que funcionan; los viejos con cuánto se movieron desde entonces.
    expect(html.indexOf("<b>HBAR</b>")).toBeLessThan(html.indexOf("<b>ETH</b>"));
    expect(html).toContain("<b>SOL</b> · Estrella del atardecer 🔴 · 26 sept · desde entonces +1,5%");
    expect(html).toContain('href="https://tradex.test/panel/patrones"');
  });

  it("el briefing lee los patrones de su misma foto del mercado", async () => {
    expect(await latestPatterns(fakeDb(report), "foto-1")).toEqual(report);
    expect(await latestPatterns(fakeDb(undefined), "foto-1")).toBeNull();
  });

  it("sin prueba de patrones (o con otra forma), lo dice", async () => {
    const [empty] = await buildPatterns(fakeDb(undefined), "https://tradex.test");
    expect(empty!.html).toContain("Todavía no hay una prueba de los patrones");
    const [broken] = await buildPatterns(fakeDb({ study: {} }), "https://tradex.test");
    expect(broken!.html).toContain("Todavía no hay una prueba de los patrones");
  });
});

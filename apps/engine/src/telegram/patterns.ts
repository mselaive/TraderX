import { PATTERNS, RECENT_PATTERN_DAYS, isPatternId, type PatternId, type PatternReport, type PatternVerdict } from "@tradex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { escapeHtml as h } from "./api";
import type { OutgoingMessage } from "./briefing";

// Los patrones de velas y banderas en Telegram: /patrones (cuáles le ganan al azar y los de los
// últimos días) y una línea en el briefing cuando la última vela trae uno de los que funcionan.

const nf = (min: number, max: number) => new Intl.NumberFormat("es", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" });
const pct = (v: number, d = 2) => {
  const rounded = Number(v.toFixed(d));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${nf(d, d).format(Math.abs(rounded))}%`;
};
const dayMonth = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" });
const list = (items: readonly string[]) => new Intl.ListFormat("es", { type: "conjunction" }).format(items);

const VERDICT_ICON: Record<PatternVerdict, string> = { le_gana: "✅", inconstante: "⚠️", azar: "➖", peor: "❌", pocos: "❔" };

/**
 * Los patrones de la prueba de una foto del mercado, o de la más reciente (null si todavía no hay o
 * si es de antes de los patrones).
 */
export async function latestPatterns(db: SupabaseClient, snapshotId?: string): Promise<PatternReport | null> {
  const query = db.from("strategy_reports").select("patterns");
  const { data } = snapshotId
    ? await query.eq("snapshot_id", snapshotId).maybeSingle()
    : await query.order("generated_at", { ascending: false }).limit(1).maybeSingle();
  const report = (data as { patterns: PatternReport | null } | null)?.patterns;
  if (!report || !Array.isArray(report.study?.stats) || !Array.isArray(report.recent)) return null;
  return {
    study: { ...report.study, stats: report.study.stats.filter((s) => isPatternId(s.id)) },
    recent: report.recent.filter((p) => isPatternId(p.id)),
  };
}

/** Para el briefing: los patrones de la última vela que le ganan al azar (vacío si no hay). */
export function briefingPatternLines(report: PatternReport | null): string[] {
  if (!report) return [];
  const verdicts = new Map(report.study.stats.map((s) => [s.id, s.verdict]));
  const fresh = report.recent.filter((p) => p.age === 0 && verdicts.get(p.id) === "le_gana");
  if (fresh.length === 0) return [];
  const byPattern = new Map<PatternId, string[]>();
  for (const p of fresh) byPattern.set(p.id, [...(byPattern.get(p.id) ?? []), p.baseAsset]);
  const parts = [...byPattern.entries()].map(([id, coins]) => `${PATTERNS[id].name.toLowerCase()} en ${list(coins.map(h))}`);
  return [`📐 <b>Patrones que le ganan al azar</b> (en la última vela): ${parts.join(" · ")}`];
}

/** /patrones: cuáles le ganan al azar y los de los últimos días. */
export async function buildPatterns(db: SupabaseClient, siteUrl: string): Promise<OutgoingMessage[]> {
  const report = await latestPatterns(db);
  if (!report) return [{ html: "Todavía no hay una prueba de los patrones. Aparece con el próximo briefing." }];
  const { study, recent } = report;
  const lines = [
    "<b>📐 Patrones de velas y banderas</b>",
    `Probados en ${study.coins} monedas (${nf(0, 0).format(study.days)} días): ¿el precio fue hacia donde anticipaban más que en días al azar?`,
    "",
  ];
  const winners = study.stats.filter((s) => s.verdict === "le_gana");
  if (winners.length > 0) {
    lines.push("✅ <b>Le ganan al azar</b>");
    for (const s of winners) {
      const main = s.horizons.find((x) => x.days === study.mainHorizon);
      if (!main) continue;
      const bias = PATTERNS[s.id].bias === "alcista" ? "subida" : PATTERNS[s.id].bias === "bajista" ? "bajada" : "giro";
      lines.push(
        `• <b>${h(PATTERNS[s.id].name)}</b> (anticipa ${bias}): a una semana, ${pct(main.avgPct)} en promedio hacia ahí (al azar ${pct(main.baseAvgPct ?? 0)}) · acertó el ${nf(0, 0).format(main.hitRatePct)}% (al azar ${nf(0, 0).format(main.baseHitRatePct ?? 0)}%) · ${nf(0, 0).format(s.occurrences)} veces`,
      );
    }
  } else {
    lines.push("Ningún patrón le gana al azar con claridad.");
  }
  const group = (verdict: PatternVerdict, title: string) => {
    const names = study.stats.filter((s) => s.verdict === verdict).map((s) => h(PATTERNS[s.id].name));
    if (names.length > 0) lines.push(`${VERDICT_ICON[verdict]} ${title}: ${list(names)}`);
  };
  group("inconstante", "Ganaron en el total, no en las dos mitades del historial");
  group("peor", "Les va peor que al azar");
  group("azar", "No se distinguen del azar");
  group("pocos", "Muy pocas veces para saber");

  lines.push("", `<b>Últimos ${RECENT_PATTERN_DAYS} días</b>`);
  if (recent.length === 0) lines.push("No hubo patrones.");
  const verdicts = new Map(study.stats.map((s) => [s.id, s.verdict]));
  const order: PatternVerdict[] = ["le_gana", "inconstante", "azar", "peor", "pocos"];
  const sorted = [...recent].sort((a, b) => order.indexOf(verdicts.get(a.id) ?? "pocos") - order.indexOf(verdicts.get(b.id) ?? "pocos") || a.age - b.age);
  for (const p of sorted.slice(0, 12)) {
    const verdict = verdicts.get(p.id) ?? "pocos";
    lines.push(
      `${VERDICT_ICON[verdict]} <b>${h(p.baseAsset)}</b> · ${h(PATTERNS[p.id].name)} ${p.direction === "long" ? "🟢" : "🔴"} · ${dayMonth.format(p.time)}${p.age > 0 ? ` · desde entonces ${pct(p.sincePct, 1)}` : ""}`,
    );
  }
  if (sorted.length > 12) lines.push(`… y ${sorted.length - 12} más.`);
  lines.push("", `👉 <a href="${h(siteUrl)}/panel/patrones">Ver los gráficos y cómo se mide</a>`);
  return [{ html: lines.join("\n") }];
}

import "server-only";
import { ideaOutcomeKey, scoreSources, type OutcomeItem, type OutcomeStatus, type SourceScore } from "@tradex/core";
import { createClient } from "@/lib/supabase/server";

// Cómo les fue a las ideas publicadas, evaluadas con el precio real por el motor (idea_outcomes).

const DAY = 86_400_000;

/** De dónde salió una idea: la estrategia que la propone, o quién hizo el análisis de ese día. */
function ideaSource(strategyMeta: unknown, models: unknown): string {
  const meta = strategyMeta as { id?: string; origin?: string } | null;
  if (meta?.origin === "propia" && typeof meta.id === "string") return meta.id;
  const ideas = typeof models === "object" && models !== null ? (models as Record<string, unknown>).ideas : null;
  const value = typeof ideas === "string" ? ideas : "";
  if (value.startsWith("manual:")) return "manual";
  if (value === "" || value.startsWith("reglas")) return "reglas";
  return "ia";
}

type Row = {
  symbol: string;
  direction: string;
  strategy_meta: unknown;
  created_at: string;
  briefing: { snapshot: { models: unknown } };
  outcome: { status: OutcomeStatus; result_pct: number | null } | Array<{ status: OutcomeStatus; result_pct: number | null }> | null;
};

/** Cuánto acertó cada fuente de ideas en los últimos días (sin contar dos veces una idea repetida en dos modos o briefings). */
export async function getIdeaScorecard(days = 45): Promise<SourceScore[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ideas")
    .select(
      "symbol, direction, strategy_meta, created_at, briefing:briefings!inner(snapshot:market_snapshots!inner(models)), outcome:idea_outcomes(status, result_pct)",
    )
    .gte("created_at", new Date(Date.now() - days * DAY).toISOString())
    // Las más nuevas primero (la base entrega hasta 1.000 filas); después se dan vuelta, porque
    // si una idea se repite cuenta su primera publicación.
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`No se pudieron leer los resultados de las ideas: ${error.message}`);
  const items: OutcomeItem[] = [];
  for (const row of [...(data ?? [])].reverse() as unknown as Row[]) {
    const outcome = Array.isArray(row.outcome) ? row.outcome[0] : row.outcome;
    if (!outcome) continue;
    items.push({
      source: ideaSource(row.strategy_meta, row.briefing.snapshot.models),
      key: ideaOutcomeKey({ symbol: row.symbol, direction: row.direction, createdAt: new Date(row.created_at).getTime(), strategyMeta: row.strategy_meta }),
      status: outcome.status,
      resultPct: outcome.result_pct === null ? null : Number(outcome.result_pct),
    });
  }
  return scoreSources(items);
}

export interface IdeaOutcomeView {
  status: OutcomeStatus;
  resultPct: number | null;
  enteredAt: string | null;
  entryPrice: number | null;
  closedAt: string | null;
  exitPrice: number | null;
  maxFavorablePct: number | null;
  maxAdversePct: number | null;
  evaluatedAt: string;
}

/** Estado y resultado de varias ideas de una vez (para las tarjetas). */
export async function getOutcomesFor(ideaIds: string[]): Promise<Map<string, { status: OutcomeStatus; resultPct: number | null }>> {
  if (ideaIds.length === 0) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("idea_outcomes").select("idea_id, status, result_pct").in("idea_id", ideaIds);
  return new Map(
    (data ?? []).map((row) => [row.idea_id, { status: row.status as OutcomeStatus, resultPct: row.result_pct === null ? null : Number(row.result_pct) }]),
  );
}

/** El resultado de una idea, si el motor ya la evaluó. */
export async function getIdeaOutcome(ideaId: string): Promise<IdeaOutcomeView | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("idea_outcomes").select("*").eq("idea_id", ideaId).maybeSingle();
  if (!data) return null;
  const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));
  return {
    status: data.status as OutcomeStatus,
    resultPct: num(data.result_pct),
    enteredAt: data.entered_at,
    entryPrice: num(data.entry_price),
    closedAt: data.closed_at,
    exitPrice: num(data.exit_price),
    maxFavorablePct: num(data.max_favorable_pct),
    maxAdversePct: num(data.max_adverse_pct),
    evaluatedAt: data.evaluated_at,
  };
}

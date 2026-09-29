import {
  HORIZON_HOURS,
  evaluateIdea,
  ideaOutcomeKey,
  isFinalOutcome,
  scoreSources,
  type Candle,
  type Horizon,
  type OutcomeItem,
  type OutcomeStatus,
  type SourceScore,
} from "@tradex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getKlinesFrom } from "../market/binance";

// Evalúa las ideas publicadas con el precio real (velas de una hora) y guarda cómo les fue en
// idea_outcomes. Las que ya terminaron (objetivo, stop o plazo) no se vuelven a revisar.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface IdeaRow {
  id: string;
  symbol: string;
  direction: "long" | "short";
  entry_low: number;
  entry_high: number;
  stop: number;
  target_1: number;
  horizon: Horizon;
  strategy_meta: { plan?: { maxHoldHours?: number | null } } | null;
  created_at: string;
}

export interface OutcomeRun {
  evaluated: number;
  finished: number;
  byStatus: Partial<Record<OutcomeStatus, number>>;
}

/** Velas de una hora desde `from` hasta ahora (varias llamadas si hace falta). */
async function hourlySince(symbol: string, from: number): Promise<Candle[]> {
  const candles: Candle[] = [];
  let start = from;
  for (let page = 0; page < 4; page++) {
    const batch = await getKlinesFrom(symbol, "1h", start, 1000);
    candles.push(...batch);
    if (batch.length < 1000) break;
    start = batch.at(-1)!.openTime + HOUR;
  }
  return candles;
}

/** De dónde salió una idea: la estrategia que la propone, o quién hizo el análisis de ese día. */
export function ideaSource(strategyMeta: unknown, models: unknown): string {
  const meta = strategyMeta as { id?: string; origin?: string } | null;
  if (meta?.origin === "propia" && typeof meta.id === "string") return meta.id;
  const ideas = typeof models === "object" && models !== null ? (models as Record<string, unknown>).ideas : null;
  const value = typeof ideas === "string" ? ideas : "";
  if (value.startsWith("manual:")) return "manual";
  if (value === "" || value.startsWith("reglas")) return "reglas";
  return "ia";
}

/** Cuánto acertó cada fuente de ideas en los últimos días (con los resultados ya guardados). */
export async function outcomeScorecard(db: SupabaseClient, days = 45): Promise<SourceScore[]> {
  const { data, error } = await db
    .from("ideas")
    .select("id, symbol, direction, strategy_meta, created_at, briefing:briefings!inner(snapshot:market_snapshots!inner(models)), outcome:idea_outcomes(status, result_pct)")
    .gte("created_at", new Date(Date.now() - days * DAY).toISOString())
    // Las más nuevas primero (la base entrega hasta 1.000 filas); después se dan vuelta, porque
    // si una idea se repite cuenta su primera publicación.
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`No se pudieron leer los resultados: ${error.message}`);
  const items: OutcomeItem[] = [];
  for (const row of [...(data ?? [])].reverse() as unknown as Array<{
    id: string;
    symbol: string;
    direction: string;
    strategy_meta: unknown;
    created_at: string;
    briefing: { snapshot: { models: unknown } };
    outcome: { status: OutcomeStatus; result_pct: number | null } | Array<{ status: OutcomeStatus; result_pct: number | null }> | null;
  }>) {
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

export async function evaluateOutcomes(db: SupabaseClient, options: { days?: number; log?: (message: string) => void } = {}): Promise<OutcomeRun> {
  const days = options.days ?? 45;
  const log = options.log ?? (() => {});
  const now = Date.now();
  const { data, error } = await db
    .from("ideas")
    .select("id, symbol, direction, entry_low, entry_high, stop, target_1, horizon, strategy_meta, created_at")
    .gte("created_at", new Date(now - days * DAY).toISOString())
    // Las más nuevas primero: si hubiera más de las que entrega la base, quedan fuera las más viejas.
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`No se pudieron leer las ideas: ${error.message}`);
  const ideas = (data ?? []) as IdeaRow[];
  const run: OutcomeRun = { evaluated: 0, finished: 0, byStatus: {} };
  if (ideas.length === 0) return run;

  // Las que ya terminaron no se revisan de nuevo.
  const finished = new Set<string>();
  for (let i = 0; i < ideas.length; i += 200) {
    const { data: rows } = await db
      .from("idea_outcomes")
      .select("idea_id, status")
      .in(
        "idea_id",
        ideas.slice(i, i + 200).map((idea) => idea.id),
      );
    for (const row of (rows ?? []) as Array<{ idea_id: string; status: OutcomeStatus }>) {
      if (isFinalOutcome(row.status)) finished.add(row.idea_id);
    }
  }
  const pending = ideas.filter((idea) => !finished.has(idea.id));
  const bySymbol = new Map<string, IdeaRow[]>();
  for (const idea of pending) bySymbol.set(idea.symbol, [...(bySymbol.get(idea.symbol) ?? []), idea]);

  const rows: Array<Record<string, unknown>> = [];
  for (const [symbol, list] of bySymbol) {
    const from = Math.min(...list.map((idea) => new Date(idea.created_at).getTime())) - HOUR;
    let candles: Candle[];
    try {
      candles = await hourlySince(symbol, from);
    } catch (err) {
      log(`${symbol}: sin velas para evaluar (${err instanceof Error ? err.message : String(err)})`);
      continue;
    }
    for (const idea of list) {
      const outcome = evaluateIdea(
        {
          direction: idea.direction,
          entryLow: Number(idea.entry_low),
          entryHigh: Number(idea.entry_high),
          stop: Number(idea.stop),
          target: Number(idea.target_1),
          createdAt: new Date(idea.created_at).getTime(),
          holdHours: Number(idea.strategy_meta?.plan?.maxHoldHours) || HORIZON_HOURS[idea.horizon],
        },
        candles,
        now,
      );
      run.evaluated++;
      run.byStatus[outcome.status] = (run.byStatus[outcome.status] ?? 0) + 1;
      if (isFinalOutcome(outcome.status)) run.finished++;
      const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
      const round = (value: number | null) => (value === null ? null : Number(value.toFixed(4)));
      rows.push({
        idea_id: idea.id,
        status: outcome.status,
        max_favorable_pct: round(outcome.maxFavorablePct),
        max_adverse_pct: round(outcome.maxAdversePct),
        result_pct: round(outcome.resultPct),
        entered_at: iso(outcome.enteredAt),
        entry_price: outcome.entryPrice,
        closed_at: iso(outcome.closedAt),
        exit_price: outcome.exitPrice,
        evaluated_at: new Date(now).toISOString(),
      });
    }
  }
  for (let i = 0; i < rows.length; i += 200) {
    const { error: upsertError } = await db.from("idea_outcomes").upsert(rows.slice(i, i + 200), { onConflict: "idea_id" });
    if (upsertError) throw new Error(`No se pudieron guardar los resultados: ${upsertError.message}`);
  }
  return run;
}

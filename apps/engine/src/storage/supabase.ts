import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";
import type { BriefingResult } from "../pipeline/briefing";
import type { StrategyReport } from "../pipeline/strategies";

/** Cliente con la clave secreta: salta las reglas de seguridad (RLS). Sólo se usa en el motor. */
export function serviceClient(): SupabaseClient {
  if (!config.supabaseUrl || !config.supabaseSecretKey) {
    throw new Error("Falta configurar Supabase en .env (NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SECRET_KEY). Prueba: npm run db:env");
  }
  return createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`No se pudo guardar ${what}: ${result.error.message}`);
  return result.data;
}

/** Días que se guardan las pruebas por moneda (con sus operaciones): pesan bastante. */
const STRATEGY_RUNS_KEPT_DAYS = 14;

/** Guarda la prueba de las estrategias de una foto del mercado y borra las pruebas viejas por moneda. */
async function saveStrategyReport(db: SupabaseClient, snapshotId: string, report: StrategyReport): Promise<void> {
  check(
    await db.from("strategy_reports").insert({
      snapshot_id: snapshotId,
      generated_at: report.generatedAt,
      period_from: new Date(report.from).toISOString(),
      period_to: new Date(report.to).toISOString(),
      coins: report.coins,
      summaries: report.summaries,
      signals: report.signals,
      filtered: report.filtered,
      patterns: report.patterns ?? null,
    }),
    "la prueba de las estrategias",
  );
  const rows = report.runs.map((run) => ({
    snapshot_id: snapshotId,
    strategy: run.strategy,
    symbol: run.symbol,
    base_asset: run.baseAsset,
    candles: run.candles,
    period_from: new Date(run.from).toISOString(),
    period_to: new Date(run.to).toISOString(),
    stats: run.stats,
    last_year: run.lastYear,
    compounded: run.compounded,
    buy_hold_pct: Number(run.buyHoldPct.toFixed(4)),
    years: run.years,
    evidence: run.evidence,
    trades: run.trades,
    open_trade: run.open,
  }));
  for (let i = 0; i < rows.length; i += 50) {
    check(await db.from("strategy_runs").insert(rows.slice(i, i + 50)), "las pruebas por moneda");
  }
  const cutoff = new Date(Date.now() - STRATEGY_RUNS_KEPT_DAYS * 86_400_000).toISOString();
  check(await db.from("strategy_runs").delete().lt("created_at", cutoff), "las pruebas antiguas");
}

/** Guarda el briefing completo. Devuelve el id de la foto del mercado. */
export async function saveBriefing(result: BriefingResult): Promise<string> {
  const db = serviceClient();
  const { snapshot } = result;
  // La prueba de las estrategias va en sus propias tablas, no dentro de la foto del mercado.
  const { strategies, ...data } = snapshot;

  const snapshotRow = check(
    await db
      .from("market_snapshots")
      .insert({
        taken_at: snapshot.takenAt,
        fear_greed: snapshot.fearGreed,
        global_market: snapshot.global,
        recap: result.recap,
        data,
        prompt_version: result.promptVersion,
        models: result.models,
        cost_usd: Number(result.costUsd.toFixed(4)),
        warnings: result.warnings,
      })
      .select("id")
      .single(),
    "la foto del mercado",
  ) as { id: string };
  const snapshotId = snapshotRow.id;
  if (strategies) await saveStrategyReport(db, snapshotId, strategies);

  const assetsBySymbol = new Map(snapshot.assets.map((a) => [a.symbol, a]));
  check(
    await db.from("asset_analyses").insert(
      result.analyses.map(({ symbol, analysis }) => {
        const asset = assetsBySymbol.get(symbol)!;
        return {
          snapshot_id: snapshotId,
          symbol,
          rank: asset.rank,
          price: asset.lastPrice,
          metrics: { daily: asset.daily, h4: asset.h4, derivatives: asset.derivatives, news: asset.news },
          technical: analysis.technical,
          fundamental: analysis.fundamental,
          event_risk: analysis.eventRisk,
        };
      }),
    ),
    "los análisis",
  );

  for (const briefing of result.briefings) {
    const briefingRow = check(
      await db
        .from("briefings")
        .insert({ snapshot_id: snapshotId, mode: briefing.mode, market_note: briefing.marketNote })
        .select("id")
        .single(),
      `el briefing ${briefing.mode}`,
    ) as { id: string };

    if (briefing.ideas.length === 0) continue;
    check(
      await db.from("ideas").insert(
        briefing.ideas.map((idea) => ({
          briefing_id: briefingRow.id,
          symbol: idea.symbol,
          direction: idea.direction,
          entry_low: idea.entryLow,
          entry_high: idea.entryHigh,
          stop: idea.stop,
          target_1: idea.target1,
          target_2: idea.target2,
          leverage: idea.leverage,
          horizon: idea.horizon,
          confidence: idea.confidence,
          confidence_by_mode: idea.confidenceByMode,
          technical_alignment: idea.technicalAlignment,
          fundamental_alignment: idea.fundamentalAlignment,
          thesis: idea.thesis,
          technical_reason: idea.technicalReason,
          fundamental_reason: idea.fundamentalReason,
          invalidation: idea.invalidation,
          atr_pct: idea.atrPct,
          liquidity_rank: idea.liquidityRank,
          event_risk: idea.eventRisk,
          funding_rate: idea.fundingRate,
          risk_score: idea.risk.score,
          risk_level: idea.risk.level,
          risk: idea.risk,
          lessons: idea.lessons,
          strategy: idea.strategy?.id ?? null,
          strategy_meta: idea.strategy,
        })),
      ),
      `las ideas del modo ${briefing.mode}`,
    );
  }

  if (result.aiCalls.length > 0) {
    check(
      await db.from("ai_runs").insert(
        result.aiCalls.map((call) => ({
          snapshot_id: snapshotId,
          label: call.label,
          model: call.model,
          prompt_version: call.promptVersion,
          ok: call.ok,
          error: call.error,
          input_tokens: call.inputTokens,
          output_tokens: call.outputTokens,
          cache_read_tokens: call.cacheReadTokens,
          cache_write_tokens: call.cacheWriteTokens,
          cost_usd: Number(call.costUsd.toFixed(6)),
          latency_ms: call.latencyMs,
          started_at: call.startedAt,
        })),
      ),
      "el registro de uso de la IA",
    );
  }

  return snapshotId;
}

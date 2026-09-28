import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";
import type { BriefingResult } from "../pipeline/briefing";

function client(): SupabaseClient {
  // La clave secreta salta las reglas de seguridad (RLS): sólo se usa aquí, en el servidor.
  return createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`No se pudo guardar ${what}: ${result.error.message}`);
  return result.data;
}

/** Guarda el briefing completo. Devuelve el id de la foto del mercado. */
export async function saveBriefing(result: BriefingResult): Promise<string> {
  const db = client();
  const { snapshot } = result;

  const snapshotRow = check(
    await db
      .from("market_snapshots")
      .insert({
        taken_at: snapshot.takenAt,
        fear_greed: snapshot.fearGreed,
        global_market: snapshot.global,
        recap: result.recap,
        data: snapshot,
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

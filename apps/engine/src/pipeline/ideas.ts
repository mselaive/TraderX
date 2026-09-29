import {
  alignmentScore,
  assessRisk,
  buildLessons,
  entryMid,
  modeConfidence,
  validateIdeaGeometry,
  type AnalysisMode,
  type AssetAnalysis,
  type IdeaDraft,
  type RiskAssessment,
} from "@tradex/core";
import type { AssetSnapshot } from "../market/snapshot";
import type { StrategyIdeaDraft, StrategyIdeaMeta } from "./strategies";

/** Una idea propuesta por la IA, por una persona o por una estrategia (con su respaldo). */
export type DraftWithStrategy = IdeaDraft & { strategy?: StrategyIdeaMeta | null };

export interface BriefingIdea extends IdeaDraft {
  /** La estrategia que la propone o la respalda, con su prueba con el pasado. */
  strategy: StrategyIdeaMeta | null;
  entry: number;
  suggestedLeverage: number;
  atrPct: number;
  liquidityRank: number;
  technicalAlignment: number;
  fundamentalAlignment: number;
  confidenceByMode: number;
  eventRisk: boolean;
  fundingRate: number | null;
  risk: RiskAssessment;
  lessons: string[];
}

export interface RejectedIdea {
  idea: IdeaDraft;
  reasons: string[];
}

export interface ModeBriefing {
  mode: AnalysisMode;
  marketNote: string;
  ideas: BriefingIdea[];
  rejected: RejectedIdea[];
}

export interface AnalyzedAsset {
  asset: AssetSnapshot;
  analysis: AssetAnalysis;
}

// Si la entrada propuesta está a más de 3 días normales del precio actual, la idea
// no sirve para hoy.
const MAX_ENTRY_DISTANCE_ATRS = 3;

/**
 * Convierte las ideas propuestas por la IA en ideas del briefing: las valida, ajusta el
 * apalancamiento al máximo permitido y les calcula el riesgo y las lecciones con código.
 */
export function buildModeBriefing(
  mode: AnalysisMode,
  marketNote: string,
  drafts: readonly DraftWithStrategy[],
  bySymbol: ReadonlyMap<string, AnalyzedAsset>,
  maxLeverage: number,
): ModeBriefing {
  const ideas: BriefingIdea[] = [];
  const rejected: RejectedIdea[] = [];

  for (const draft of drafts) {
    const source = bySymbol.get(draft.symbol);
    if (!source) {
      rejected.push({ idea: draft, reasons: [`${draft.symbol} no está entre las monedas analizadas`] });
      continue;
    }
    const reasons = validateIdeaGeometry(draft);
    const { asset, analysis } = source;
    const entry = entryMid(draft);
    const atrPct = asset.daily.atrPct;
    const distanceAtrs = ((Math.abs(entry - asset.lastPrice) / asset.lastPrice) * 100) / atrPct;
    if (distanceAtrs > MAX_ENTRY_DISTANCE_ATRS) reasons.push("La entrada está demasiado lejos del precio actual");
    if (reasons.length > 0) {
      rejected.push({ idea: draft, reasons });
      continue;
    }

    const leverage = Math.min(maxLeverage, Math.max(1, Math.round(draft.leverage)));
    const strategy = draft.strategy ?? null;
    // En una idea propia de una estrategia, lo técnico es la estrategia y su evidencia.
    const technicalAlignment =
      strategy?.origin === "propia"
        ? alignmentScore(draft.direction === "long" ? "alcista" : "bajista", draft.confidence, draft.direction)
        : alignmentScore(analysis.technical.bias, analysis.technical.confidence, draft.direction);
    const fundamentalAlignment = alignmentScore(
      analysis.fundamental.bias,
      analysis.fundamental.confidence,
      draft.direction,
    );
    const risk = assessRisk({
      symbol: draft.symbol,
      direction: draft.direction,
      entry,
      stop: draft.stop,
      target: draft.target1,
      leverage,
      atrPct,
      liquidityRank: asset.rank,
      mode,
      technicalAlignment,
      fundamentalAlignment,
      eventRisk: analysis.eventRisk,
      fundingRate: asset.derivatives.fundingRate,
    });

    ideas.push({
      ...draft,
      strategy,
      leverage,
      suggestedLeverage: draft.leverage,
      confidence: Math.min(100, Math.max(0, Math.round(draft.confidence))),
      entry,
      atrPct,
      liquidityRank: asset.rank,
      technicalAlignment,
      fundamentalAlignment,
      confidenceByMode: Math.round(modeConfidence(mode, technicalAlignment, fundamentalAlignment)),
      eventRisk: analysis.eventRisk,
      fundingRate: asset.derivatives.fundingRate,
      risk,
      lessons: buildLessons(risk, leverage, atrPct),
    });
  }

  ideas.sort((a, b) => a.risk.score - b.risk.score);
  return { mode, marketNote, ideas, rejected };
}

const sameIdea = (a: IdeaDraft, b: IdeaDraft) => a.symbol === b.symbol && a.direction === b.direction;

/** A las ideas de un análisis les agrega el respaldo de la estrategia que dice lo mismo, si hay una. */
export function withStrategySupport(drafts: readonly IdeaDraft[], strategies: readonly StrategyIdeaDraft[]): DraftWithStrategy[] {
  return drafts.map((draft) => {
    const match = strategies.find((s) => sameIdea(s, draft));
    return match ? { ...draft, strategy: { ...match.strategy, origin: "respaldo" as const } } : draft;
  });
}

/**
 * Modo técnico: las ideas de las estrategias (probadas con el pasado) y, de las del análisis,
 * sólo las de monedas donde ninguna estrategia da señal.
 */
export function technicalDrafts(strategies: readonly StrategyIdeaDraft[], others: readonly IdeaDraft[]): DraftWithStrategy[] {
  const covered = new Set(strategies.map((s) => s.symbol));
  return [...strategies, ...others.filter((d) => !covered.has(d.symbol))];
}

/**
 * Modo "Ambos": las ideas del análisis (con el respaldo de una estrategia si coincide) y las de
 * las estrategias que las noticias no contradicen. Lo fundamental decide si la señal técnica se toma.
 */
export function hybridDrafts(
  strategies: readonly StrategyIdeaDraft[],
  others: readonly IdeaDraft[],
  bySymbol: ReadonlyMap<string, AnalyzedAsset>,
): DraftWithStrategy[] {
  const covered = new Set(others.map((d) => d.symbol));
  const confirmed: DraftWithStrategy[] = [];
  for (const draft of strategies) {
    if (covered.has(draft.symbol)) continue;
    const fundamental = bySymbol.get(draft.symbol)?.analysis.fundamental;
    if (!fundamental) continue;
    const against = fundamental.bias !== "neutral" && (fundamental.bias === "alcista") !== (draft.direction === "long");
    if (against && fundamental.confidence >= 50) continue;
    const reason =
      fundamental.bias === "neutral" || fundamental.confidence === 0
        ? "Las noticias no dicen nada en contra de la señal."
        : `${against ? "Las noticias no la apoyan del todo" : "Las noticias acompañan"}: ${fundamental.summary}`;
    confirmed.push({ ...draft, fundamentalReason: reason });
  }
  return [...withStrategySupport(others, strategies), ...confirmed];
}

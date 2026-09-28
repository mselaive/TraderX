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

export interface BriefingIdea extends IdeaDraft {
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
  drafts: readonly IdeaDraft[],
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
    const technicalAlignment = alignmentScore(analysis.technical.bias, analysis.technical.confidence, draft.direction);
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

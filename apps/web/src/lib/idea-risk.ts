import { assessRisk, type AnalysisMode } from "@tradex/core";
import type { IdeaRow } from "@/lib/data";

// El mismo cálculo de riesgo que hace el motor, para recalcularlo con otro apalancamiento.

export function ideaEntry(idea: Pick<IdeaRow, "entry_low" | "entry_high">): number {
  return (Number(idea.entry_low) + Number(idea.entry_high)) / 2;
}

export function riskAt(idea: IdeaRow, mode: AnalysisMode, leverage: number) {
  return assessRisk({
    symbol: idea.symbol,
    direction: idea.direction,
    entry: ideaEntry(idea),
    stop: Number(idea.stop),
    target: Number(idea.target_1),
    leverage,
    atrPct: Number(idea.atr_pct),
    liquidityRank: idea.liquidity_rank,
    mode,
    technicalAlignment: Number(idea.technical_alignment),
    fundamentalAlignment: Number(idea.fundamental_alignment),
    eventRisk: idea.event_risk,
    fundingRate: idea.funding_rate === null ? null : Number(idea.funding_rate),
  });
}

/** Distancia porcentual (siempre positiva) entre dos precios. */
export function distancePct(from: number, to: number): number {
  return Math.abs((to - from) / from) * 100;
}

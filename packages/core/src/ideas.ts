import type { AnalysisMode, Bias, Direction } from "./types";

export interface IdeaGeometry {
  direction: Direction;
  entryLow: number;
  entryHigh: number;
  stop: number;
  target1: number;
}

export function entryMid(idea: Pick<IdeaGeometry, "entryLow" | "entryHigh">): number {
  return (idea.entryLow + idea.entryHigh) / 2;
}

/** Revisa que la entrada, el stop y el objetivo estén en el lado correcto. Devuelve los errores encontrados. */
export function validateIdeaGeometry(idea: IdeaGeometry): string[] {
  const errors: string[] = [];
  const { direction, entryLow, entryHigh, stop, target1 } = idea;
  if (![entryLow, entryHigh, stop, target1].every((v) => Number.isFinite(v) && v > 0)) {
    errors.push("Todos los precios deben ser números mayores que 0");
    return errors;
  }
  if (entryHigh < entryLow) errors.push("La zona de entrada está invertida");
  if (direction === "long") {
    if (stop >= entryLow) errors.push("En un long el stop debe quedar bajo la entrada");
    if (target1 <= entryHigh) errors.push("En un long el objetivo debe quedar sobre la entrada");
  } else {
    if (stop <= entryHigh) errors.push("En un short el stop debe quedar sobre la entrada");
    if (target1 >= entryLow) errors.push("En un short el objetivo debe quedar bajo la entrada");
  }
  return errors;
}

/** Relación riesgo/beneficio: cuánto puedes ganar por cada unidad que arriesgas. */
export function riskReward(entry: number, stop: number, target: number): number | null {
  const risk = Math.abs(entry - stop);
  if (risk === 0) return null;
  return Math.abs(target - entry) / risk;
}

/** Porcentaje mínimo de aciertos para no perder dinero con una relación riesgo/beneficio dada. */
export function breakevenWinRatePct(rr: number): number {
  return (1 / (1 + rr)) * 100;
}

/**
 * Traduce el sesgo de un analista a qué tanto apoya una dirección (0 a 100).
 * 50 es neutral; más de 50 apoya la idea y menos de 50 la contradice.
 */
export function alignmentScore(bias: Bias, confidence: number, direction: Direction): number {
  const c = Math.min(100, Math.max(0, confidence));
  if (bias === "neutral") return 50;
  const favors = (bias === "alcista") === (direction === "long");
  return favors ? 50 + c / 2 : 50 - c / 2;
}

/** Confianza combinada según el modo elegido por el usuario. */
export function modeConfidence(
  mode: AnalysisMode,
  technical: number,
  fundamental: number,
  technicalWeight = 0.5,
): number {
  if (mode === "tecnico") return technical;
  if (mode === "fundamental") return fundamental;
  const w = Math.min(1, Math.max(0, technicalWeight));
  return technical * w + fundamental * (1 - w);
}

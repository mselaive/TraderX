import { fmt } from "./format";
import { breakevenWinRatePct } from "./ideas";
import type { RiskAssessment } from "./risk";

// Lecciones generadas con plantillas a partir de números ya calculados.
// No usan IA: son baratas, instantáneas y siempre correctas.

export function buildLessons(risk: RiskAssessment, leverage: number, atrPct: number): string[] {
  const lessons: string[] = [];
  const m = risk.metrics;

  if (leverage > 1 && m.liquidationDistancePct !== null) {
    lessons.push(
      `Con ${leverage}x, un día normal en contra (${fmt(atrPct)}%) te cuesta ${fmt(m.badDayMarginLossPct)}% del margen, y la liquidación llega con un movimiento de ${fmt(m.liquidationDistancePct)}%.`,
    );
  } else if (leverage <= 1) {
    lessons.push("Sin apalancamiento, un mal día duele pero no te saca del juego.");
  }

  if (risk.flags.some((f) => f.key === "colchon_corto")) {
    lessons.push(
      "Con este apalancamiento, menos de dos días normales en contra te liquidan. Aunque la idea sea buena, el tamaño de la apuesta la vuelve peligrosa.",
    );
  }

  if (risk.flags.some((f) => f.key === "volatilidad_extrema")) {
    lessons.push(
      `Esta moneda se mueve ±${fmt(atrPct)}% en un día normal. Aunque no uses apalancamiento, un stop a un día y medio de distancia significa perder cerca de ${fmt(atrPct * 1.5, 0)}% de lo que pongas.`,
    );
  }

  if (risk.flags.some((f) => f.key === "stop_tras_liquidacion")) {
    lessons.push("Tu stop nunca se va a ejecutar porque el exchange te liquida antes. Baja el apalancamiento o acerca el stop.");
  }

  if (m.riskReward !== null) {
    lessons.push(
      `Con una relación riesgo/beneficio de ${fmt(m.riskReward)}, necesitas acertar al menos ${fmt(breakevenWinRatePct(m.riskReward), 0)}% de las veces para no perder dinero.`,
    );
  }

  if (leverage > 1 && m.fundingPerDayPct !== null && Math.abs(m.fundingPerDayPct) >= 0.05) {
    lessons.push(
      m.fundingPerDayPct > 0
        ? `El funding te cobra cerca de ${fmt(m.fundingPerDayPct, 2)}% del margen por día mientras la posición siga abierta.`
        : `El funding te paga cerca de ${fmt(-m.fundingPerDayPct, 2)}% del margen por día mientras la posición siga abierta.`,
    );
  }

  if (risk.factors.some((f) => f.key === "evento")) {
    lessons.push("Los eventos como el IPC o la Fed pueden mover el mercado varios puntos en minutos y saltarse tu stop.");
  }

  if (risk.factors.some((f) => f.key === "conflicto")) {
    lessons.push("Cuando el técnico y el fundamental no coinciden, conviene entrar con menos tamaño o esperar confirmación.");
  }

  return lessons;
}

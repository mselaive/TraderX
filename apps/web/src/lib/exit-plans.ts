import { standardTargetSteps, targetAt, type Direction, type OutcomeStats } from "@tradex/core";
import { formatNumber, formatPrice, formatSignedPct } from "@/lib/format";

// El objetivo que se acerca con el tiempo, en palabras: sirve para el planificador, la página
// de la estrategia y las posiciones abiertas.

const HOUR = 3_600_000;

export interface ShrinkingVerdict {
  tone: "bull" | "bear" | "neutral";
  text: string;
}

/** Qué le pasó a una estrategia en la prueba con el pasado al acercar el objetivo con el tiempo. */
export function shrinkingVerdict(
  name: string,
  base: OutcomeStats,
  variant: OutcomeStats,
  explainWins = true,
  portfolios?: { base: number; variant: number },
): ShrinkingVerdict {
  const verdict = perTradeVerdict(name, base, variant, explainWins);
  // Con plazas limitadas, el portafolio puede ir al revés que el promedio por operación (por ejemplo,
  // operaciones más cortas dejan lugar para otras señales): entonces no es ni bueno ni malo.
  if (portfolios && verdict.tone !== "neutral") {
    const gap = portfolios.variant - portfolios.base;
    if (verdict.tone === "bull" ? gap <= -PORTFOLIO_GAP : gap >= PORTFOLIO_GAP) {
      return {
        tone: "neutral",
        text: `${verdict.text} Pero como portafolio de 10.000 US$ le fue ${gap > 0 ? "mejor" : "peor"} (${formatSignedPct(portfolios.variant, 0)} contra ${formatSignedPct(portfolios.base, 0)}): con 5 lugares, cuántas operaciones caben también cuenta.`,
      };
    }
  }
  return verdict;
}

/** Desde cuántos puntos de diferencia el portafolio cuenta como distinto (los sorteos mueven unos pocos). */
const PORTFOLIO_GAP = 5;

/** El resultado del portafolio de la estrategia y el de una variante, si están los dos. */
export function portfolioPair(
  base: { totalReturnPct: number } | undefined,
  variant: { totalReturnPct: number } | undefined,
): { base: number; variant: number } | undefined {
  return base && variant ? { base: base.totalReturnPct, variant: variant.totalReturnPct } : undefined;
}

function perTradeVerdict(name: string, base: OutcomeStats, variant: OutcomeStats, explainWins: boolean): ShrinkingVerdict {
  if (base.avg === null || variant.avg === null || variant.trades < 15) {
    return { tone: "neutral", text: `${name} todavía no tiene operaciones suficientes para comparar.` };
  }
  const diff = variant.avg - base.avg;
  const numbers = `${formatSignedPct(variant.avg)} por operación contra ${formatSignedPct(base.avg)} sin ella`;
  if (Math.abs(diff) < 0.05) return { tone: "neutral", text: `En la prueba con el pasado, a ${name} casi no le cambia el resultado: ${numbers}.` };
  if (diff > 0) return { tone: "bull", text: `En la prueba con el pasado, a ${name} le fue mejor con esta opción: ${numbers}.` };
  const moreWins = explainWins && variant.winRatePct !== null && base.winRatePct !== null && variant.winRatePct > base.winRatePct;
  return {
    tone: "bear",
    text: `En la prueba con el pasado, a ${name} le fue peor con esta opción: ${numbers}.${
      moreWins ? " Acierta más seguido, pero recorta las operaciones grandes que pagan las pérdidas." : ""
    }`,
  };
}

/** Los escalones estándar para un plazo en días, con sus precios (para explicarlos antes de abrir). */
export function describeTargetSteps(direction: Direction, entry: number, target: number, maxDays: number): string {
  const steps = standardTargetSteps(maxDays * 24);
  const [half, zero] = steps.map((step) => ({
    days: Math.round(step.afterHours / 24),
    price: targetAt(direction, entry, target, steps, step.afterHours),
  }));
  return `A los ${formatNumber(half!.days, 0)} días alcanza con llegar a ${formatPrice(half!.price)} (la mitad del camino al objetivo) y a los ${formatNumber(zero!.days, 0)} días, con salir sin pérdida (${formatPrice(zero!.price)}).`;
}

/** El próximo escalón que todavía no se aplica a una posición abierta (null si no queda ninguno). */
export function nextTargetStep(
  position: { direction: Direction; entryPrice: number; target: number; initialTarget: number; openedAt: number },
  steps: ReadonlyArray<{ afterHours: number; fraction: number }>,
): { at: number; target: number } | null {
  const long = position.direction === "long";
  for (const step of steps) {
    // Con el mismo redondeo que usa el simulador al guardarlo, para no mostrar un escalón ya aplicado.
    const next = Number(targetAt(position.direction, position.entryPrice, position.initialTarget, steps, step.afterHours).toPrecision(10));
    if (long ? next < position.target : next > position.target) return { at: position.openedAt + step.afterHours * HOUR, target: next };
  }
  return null;
}

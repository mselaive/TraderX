import { STRATEGIES, type PortfolioProtections, type StrategySummary } from "@tradex/core";

// Qué dice la prueba de los frenos de seguridad en el portafolio simulado de una estrategia. Se
// compara cada sorteo consigo mismo (con y sin frenos): así el efecto de los frenos no se mezcla
// con el del desempate, que mueve el resultado varios puntos.

export type ProtectionsEffectKind =
  | "ayudaron"
  | "mejor"
  | "menos_caida"
  | "seguro"
  | "mas_riesgo"
  | "no_ayudaron"
  | "mas_caida"
  | "sin_cambio"
  | "mixto";

export interface ProtectionsVerdict {
  kind: ProtectionsEffectKind;
  tone: "bull" | "bear" | "neutral";
  text: string;
}

/** Una mayoría clara: al menos 3 de cada 4 sorteos. */
const clear = (count: number, runs: number) => runs > 0 && count >= Math.ceil(runs * 0.75);

/** Menos de esto (en puntos del resultado total y de la peor caída) es casi lo mismo. */
const SMALL_RETURN_GAP = 2;
const SMALL_DRAWDOWN_GAP = 1;

export function protectionsVerdict(base: { totalReturnPct: number; maxDrawdownPct: number }, braked: PortfolioProtections): ProtectionsVerdict {
  const { runs, betterReturnRuns: better, worseReturnRuns: worse, lowerDrawdownRuns: lower, higherDrawdownRuns: higher } = braked;
  // La diferencia de cada sorteo consigo mismo (los reportes viejos sólo tienen los del medio).
  const returnGap = braked.medianReturnGapPct ?? braked.totalReturnPct - base.totalReturnPct;
  const drawdownGap = braked.medianDrawdownGapPct ?? braked.maxDrawdownPct - base.maxDrawdownPct;
  if (Math.abs(returnGap) < SMALL_RETURN_GAP && Math.abs(drawdownGap) < SMALL_DRAWDOWN_GAP) {
    return {
      kind: "sin_cambio",
      tone: "neutral",
      text:
        braked.blocked === 0
          ? "En la prueba, los frenos casi nunca se activaron con esta estrategia: el resultado es prácticamente el mismo."
          : "Con esta estrategia los frenos casi no cambian el resultado ni la peor caída.",
    };
  }
  // Cada eje por separado: 1 si los frenos lo mejoran en una mayoría clara de sorteos, −1 si lo empeoran.
  const gain = clear(better, runs) ? 1 : clear(worse, runs) ? -1 : 0;
  const safety = clear(lower, runs) ? 1 : clear(higher, runs) ? -1 : 0;
  const skipped = "Las pausas dejaron fuera operaciones que después ganaban.";

  if (gain === 1 && safety === 1) {
    return {
      kind: "ayudaron",
      tone: "bull",
      text: `Los frenos ayudaron: comparando cada sorteo consigo mismo, terminó mejor en ${better} de ${runs} y con una caída menor en ${lower} de ${runs}.`,
    };
  }
  if (gain === 1 && safety === 0) {
    return { kind: "mejor", tone: "bull", text: `Terminó mejor con los frenos en ${better} de ${runs} sorteos; la peor caída no cambió de forma pareja.` };
  }
  if (gain === 1) {
    return {
      kind: "mas_riesgo",
      tone: "neutral",
      text: `Con los frenos terminó mejor en ${better} de ${runs} sorteos, pero con una caída mayor en ${higher} de ${runs}: más ganancia a cambio de más riesgo.`,
    };
  }
  if (gain === -1 && safety === 1) {
    return {
      kind: "seguro",
      tone: "neutral",
      text: `Los frenos bajaron la peor caída en ${lower} de ${runs} sorteos, pero a costa de ganancia: terminó peor en ${worse} de ${runs}. Funcionan como un seguro que se paga.`,
    };
  }
  if (gain === -1) {
    return {
      kind: "no_ayudaron",
      tone: "bear",
      text:
        safety === -1
          ? `Con esta estrategia los frenos no ayudaron: terminó peor en ${worse} de ${runs} sorteos y con una caída mayor en ${higher} de ${runs}. ${skipped}`
          : `Con esta estrategia los frenos no ayudaron: terminó peor en ${worse} de ${runs} sorteos sin bajar la caída de forma pareja. ${skipped}`,
    };
  }
  if (safety === 1) {
    return {
      kind: "menos_caida",
      tone: "bull",
      text: `Los frenos bajaron la peor caída en ${lower} de ${runs} sorteos sin cambiar la ganancia de forma pareja (mejor en ${better}, peor en ${worse}).`,
    };
  }
  if (safety === -1) {
    return {
      kind: "mas_caida",
      tone: "bear",
      text: `Con esta estrategia los frenos no ayudaron: la peor caída fue mayor en ${higher} de ${runs} sorteos, sin mejorar la ganancia de forma pareja (mejor en ${better}, peor en ${worse}).`,
    };
  }
  return {
    kind: "mixto",
    tone: "neutral",
    text: `Con esta estrategia los frenos no cambian nada claro: terminó mejor en ${better} de ${runs} sorteos y peor en ${worse}.`,
  };
}

/** En una frase, qué hicieron los frenos por defecto en todas las estrategias probadas (null sin datos). */
export function protectionsOverview(summaries: readonly StrategySummary[]): string | null {
  const verdicts = summaries.flatMap((s) =>
    s.portfolio?.protections ? [{ name: STRATEGIES[s.strategy].name, kind: protectionsVerdict(s.portfolio, s.portfolio.protections).kind }] : [],
  );
  if (verdicts.length === 0) return null;
  const names = (kinds: ProtectionsEffectKind[]) => verdicts.filter((v) => kinds.includes(v.kind)).map((v) => v.name);
  const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} y ${items.at(-1)}`);
  const parts: string[] = [];
  const helped = names(["ayudaron", "mejor", "menos_caida"]);
  const insurance = names(["seguro"]);
  const riskier = names(["mas_riesgo"]);
  const hurt = names(["no_ayudaron", "mas_caida"]);
  const neutral = names(["sin_cambio", "mixto"]);
  if (helped.length > 0) parts.push(`ayudaron en ${list(helped)}`);
  if (insurance.length > 0) parts.push(`bajaron la peor caída a costa de ganancia en ${list(insurance)}`);
  if (riskier.length > 0) parts.push(`subieron la ganancia a cambio de más caída en ${list(riskier)}`);
  if (hurt.length > 0) parts.push(`no ayudaron en ${list(hurt)}`);
  if (neutral.length > 0) {
    const where = neutral.length === 1 ? list(neutral) : parts.length === 0 ? `ninguna de las ${neutral.length}` : `las otras ${neutral.length}`;
    parts.push(`no hicieron una diferencia clara en ${where}`);
  }
  const sentence = parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join("; ")} y ${parts.at(-1)}`;
  return `En la prueba con el pasado, siguiendo cada estrategia al pie de la letra, los frenos que vienen por defecto ${sentence}.`;
}

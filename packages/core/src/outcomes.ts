import { TAKER_FEE_RATE } from "./portfolio";
import type { Candle, Direction, Horizon } from "./types";

// Cómo le fue a una idea después de publicarla, con el precio real: si el precio llegó a la
// zona de entrada, si después tocó el objetivo o el stop, o si se acabó su plazo. Es como el
// "dry-run" de un bot: sirve para comparar qué fuente de ideas acierta más (las estrategias,
// el análisis de la IA o el de una persona), sin que nadie haya tenido que operarlas.

/** Horas que tiene el precio para llegar a la zona de entrada. */
export const ENTRY_WINDOW_HOURS = 24;

/** Plazo de una idea según su horizonte (si no trae uno propio). */
export const HORIZON_HOURS: Record<Horizon, number> = {
  intradia: 24,
  swing: 7 * 24,
  posicion: 21 * 24,
};

export type OutcomeStatus = "pendiente" | "activa" | "objetivo" | "stop" | "expirada";

export interface IdeaToEvaluate {
  direction: Direction;
  entryLow: number;
  entryHigh: number;
  stop: number;
  target: number;
  /** Cuándo se publicó (ms). */
  createdAt: number;
  /** Plazo desde la entrada, en horas. */
  holdHours: number;
}

export interface IdeaOutcome {
  status: OutcomeStatus;
  enteredAt: number | null;
  entryPrice: number | null;
  closedAt: number | null;
  exitPrice: number | null;
  /** Resultado sin apalancamiento, en % de la entrada, con comisiones de ida y vuelta. Null si no entró. */
  resultPct: number | null;
  /** Lo más a favor y lo más en contra que llegó el precio después de entrar (en %). */
  maxFavorablePct: number | null;
  maxAdversePct: number | null;
}

export interface OutcomeItem {
  /** De dónde salió la idea: una estrategia, "ia", "manual" o "reglas". */
  source: string;
  /** Para no contar dos veces la misma idea (repetida en dos modos o en dos briefings): ver ideaOutcomeKey. */
  key: string;
  status: OutcomeStatus;
  resultPct: number | null;
}

export interface SourceScore {
  source: string;
  /** Ideas publicadas (sin repetir). */
  ideas: number;
  /** Las que llegaron a la zona de entrada. */
  entered: number;
  /** Las que todavía están abiertas. */
  open: number;
  /** Las que terminaron después de entrar. */
  closed: number;
  wins: number;
  winRatePct: number | null;
  /** Resultado promedio de las terminadas (sin apalancamiento, con comisiones). */
  avgResultPct: number | null;
}

const DAY = 86_400_000;

/**
 * La identidad de una idea para no contarla dos veces: la señal de una estrategia es la misma
 * mientras sea de la misma vela (aunque salga en varios briefings, o al día siguiente si sigue
 * vigente); una idea de un análisis, la misma moneda y dirección el mismo día.
 */
export function ideaOutcomeKey(idea: { symbol: string; direction: string; createdAt: number; strategyMeta: unknown }): string {
  const meta = idea.strategyMeta as { id?: unknown; origin?: unknown; age?: unknown; period?: { to?: unknown } } | null;
  if (meta?.origin === "propia" && typeof meta.id === "string" && typeof meta.period?.to === "number") {
    const signalDay = Math.floor(meta.period.to / DAY) - (typeof meta.age === "number" ? meta.age : 0);
    return `${meta.id}|${idea.symbol}|${idea.direction}|${signalDay}`;
  }
  return `${idea.symbol}|${idea.direction}|${Math.floor(idea.createdAt / DAY)}`;
}

/**
 * Cuánto acertó cada fuente de ideas con las que ya terminaron. Si una idea se repite, cuenta la
 * primera publicación (las ideas deben venir ordenadas de la más antigua a la más nueva).
 */
export function scoreSources(items: readonly OutcomeItem[]): SourceScore[] {
  const unique = new Map<string, OutcomeItem>();
  for (const item of items) {
    const key = `${item.source}|${item.key}`;
    if (!unique.has(key)) unique.set(key, item);
  }
  const bySource = new Map<string, OutcomeItem[]>();
  for (const item of unique.values()) bySource.set(item.source, [...(bySource.get(item.source) ?? []), item]);
  return [...bySource.entries()]
    .map(([source, list]) => {
      const entered = list.filter((i) => i.resultPct !== null);
      const closed = entered.filter((i) => isFinalOutcome(i.status));
      const wins = closed.filter((i) => (i.resultPct ?? 0) > 0).length;
      return {
        source,
        ideas: list.length,
        entered: entered.length,
        open: entered.filter((i) => i.status === "activa").length,
        closed: closed.length,
        wins,
        winRatePct: closed.length > 0 ? (wins / closed.length) * 100 : null,
        avgResultPct: closed.length > 0 ? closed.reduce((sum, i) => sum + (i.resultPct ?? 0), 0) / closed.length : null,
      };
    })
    .sort((a, b) => b.ideas - a.ideas);
}

/** ¿Ya no puede cambiar? Las pendientes y activas se vuelven a revisar. */
export function isFinalOutcome(status: OutcomeStatus): boolean {
  return status === "objetivo" || status === "stop" || status === "expirada";
}

/**
 * Evalúa una idea con velas cerradas (de una hora, por ejemplo) ordenadas por fecha. Dentro de
 * una vela se asume lo peor: si toca el stop y el objetivo, cuenta el stop.
 */
export function evaluateIdea(idea: IdeaToEvaluate, candles: readonly Candle[], now: number): IdeaOutcome {
  const long = idea.direction === "long";
  const sign = long ? 1 : -1;
  const low = Math.min(idea.entryLow, idea.entryHigh);
  const high = Math.max(idea.entryLow, idea.entryHigh);
  const fees = TAKER_FEE_RATE * 2 * 100;
  const deadline = idea.createdAt + ENTRY_WINDOW_HOURS * 3_600_000;
  const pending: IdeaOutcome = {
    status: "pendiente",
    enteredAt: null,
    entryPrice: null,
    closedAt: null,
    exitPrice: null,
    resultPct: null,
    maxFavorablePct: null,
    maxAdversePct: null,
  };

  let entry: number | null = null;
  let enteredAt: number | null = null;
  let best = 0;
  let worst = 0;
  const result = (exit: number) => (sign * (exit - entry!) * 100) / entry! - fees;

  for (const candle of candles) {
    if (candle.closeTime <= idea.createdAt) continue;
    if (entry === null) {
      if (candle.openTime > deadline) break;
      // Una orden límite en la zona también se llena si el precio llega a uno mejor (más abajo en
      // un Long, más arriba en un Short).
      const reached = long ? candle.low <= high : candle.high >= low;
      if (!reached) continue;
      // Si el precio ya abrió más allá del stop, la idea quedó descartada antes de entrar.
      if (long ? candle.open <= idea.stop : candle.open >= idea.stop) return { ...pending, status: "expirada" };
      // Entra a la apertura si ya estaba en la zona o mejor; si no, en el borde que tocó.
      entry = long ? Math.min(candle.open, high) : Math.max(candle.open, low);
      enteredAt = Math.max(candle.openTime, idea.createdAt);
    }
    const favorable = long ? candle.high : candle.low;
    const adverse = long ? candle.low : candle.high;
    const stopHit = long ? adverse <= idea.stop : adverse >= idea.stop;
    const targetHit = long ? favorable >= idea.target : favorable <= idea.target;
    worst = Math.min(worst, (sign * (adverse - entry) * 100) / entry);
    if (stopHit) {
      const exit = long ? Math.min(idea.stop, candle.open) : Math.max(idea.stop, candle.open);
      return { status: "stop", enteredAt, entryPrice: entry, closedAt: candle.closeTime, exitPrice: exit, resultPct: result(exit), maxFavorablePct: best, maxAdversePct: worst };
    }
    best = Math.max(best, (sign * (favorable - entry) * 100) / entry);
    if (targetHit) {
      return { status: "objetivo", enteredAt, entryPrice: entry, closedAt: candle.closeTime, exitPrice: idea.target, resultPct: result(idea.target), maxFavorablePct: best, maxAdversePct: worst };
    }
    // closeTime es 1 ms antes de que termine la vela.
    if (enteredAt !== null && candle.closeTime + 1 >= enteredAt + idea.holdHours * 3_600_000) {
      return { status: "expirada", enteredAt, entryPrice: entry, closedAt: candle.closeTime, exitPrice: candle.close, resultPct: result(candle.close), maxFavorablePct: best, maxAdversePct: worst };
    }
  }

  if (entry === null) {
    // Si ya pasó la ventana y el precio nunca llegó a la zona, la idea venció sin entrar.
    return now > deadline ? { ...pending, status: "expirada" } : pending;
  }
  const last = [...candles].reverse().find((c) => c.closeTime > idea.createdAt);
  const current = last ? last.close : entry;
  return {
    status: "activa",
    enteredAt,
    entryPrice: entry,
    closedAt: null,
    exitPrice: null,
    resultPct: result(current),
    maxFavorablePct: best,
    maxAdversePct: worst,
  };
}

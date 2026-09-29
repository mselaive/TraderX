// Estadísticas de un conjunto de operaciones: las mismas para la prueba con el pasado de una
// estrategia y para el historial de un jugador. Son las que usan los bots de trading
// (freqtrade, por ejemplo) para decidir si una estrategia sirve.

export interface Outcome {
  /** Resultado de la operación: % en la prueba de una estrategia, US$ en el historial de un jugador. */
  value: number;
  /** Resultado en veces lo arriesgado (R), si se conoce. */
  r?: number | null;
  /** Cómo se cerró (stop, objetivo, tiempo…). */
  reason?: string | null;
  /** Duración en velas o en horas. */
  bars?: number | null;
}

export interface OutcomeStats {
  trades: number;
  wins: number;
  losses: number;
  /** % de operaciones ganadoras. Null si no hay operaciones. */
  winRatePct: number | null;
  /** Resultado promedio por operación (la "esperanza"). */
  avg: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  /** Suma simple de los resultados. */
  total: number;
  /** Lo que suman las ganadoras dividido por lo que suman las perdedoras. Null si no hubo pérdidas. */
  profitFactor: number | null;
  /** Promedio en R: cuántas veces lo arriesgado gana en promedio cada operación. */
  expectancyR: number | null;
  /** System Quality Number (Van Tharp): esperanza en R dividida por su variabilidad. */
  sqn: number | null;
  best: number | null;
  worst: number | null;
  maxWinStreak: number;
  maxLossStreak: number;
  avgBars: number | null;
  byReason: Record<string, number>;
  /**
   * Lo que sumaron las operaciones de cada motivo de salida (como el análisis por salida de
   * freqtrade: qué salida paga y cuál cuesta). No existe en reportes guardados antes.
   */
  byReasonTotal?: Record<string, number>;
}

const mean = (values: readonly number[]) => (values.length === 0 ? null : values.reduce((s, v) => s + v, 0) / values.length);

export function outcomeStats(outcomes: readonly Outcome[]): OutcomeStats {
  const values = outcomes.map((o) => o.value);
  const wins = values.filter((v) => v > 0);
  const losses = values.filter((v) => v < 0);
  const sumWins = wins.reduce((s, v) => s + v, 0);
  const sumLosses = losses.reduce((s, v) => s + v, 0);

  let winStreak = 0;
  let lossStreak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  for (const v of values) {
    winStreak = v > 0 ? winStreak + 1 : 0;
    lossStreak = v < 0 ? lossStreak + 1 : 0;
    maxWinStreak = Math.max(maxWinStreak, winStreak);
    maxLossStreak = Math.max(maxLossStreak, lossStreak);
  }

  const rs = outcomes.map((o) => o.r).filter((r): r is number => typeof r === "number" && Number.isFinite(r));
  const expectancyR = mean(rs);
  let sqn: number | null = null;
  if (rs.length >= 2 && expectancyR !== null) {
    const variance = rs.reduce((s, r) => s + (r - expectancyR) ** 2, 0) / (rs.length - 1);
    const sd = Math.sqrt(variance);
    sqn = sd > 0 ? (Math.sqrt(Math.min(rs.length, 100)) * expectancyR) / sd : null;
  }

  const bars = outcomes.map((o) => o.bars).filter((b): b is number => typeof b === "number" && Number.isFinite(b));
  const byReason: Record<string, number> = {};
  const byReasonTotal: Record<string, number> = {};
  for (const o of outcomes) {
    if (!o.reason) continue;
    byReason[o.reason] = (byReason[o.reason] ?? 0) + 1;
    byReasonTotal[o.reason] = (byReasonTotal[o.reason] ?? 0) + o.value;
  }

  return {
    trades: values.length,
    wins: wins.length,
    losses: losses.length,
    winRatePct: values.length === 0 ? null : (wins.length / values.length) * 100,
    avg: mean(values),
    avgWin: mean(wins),
    avgLoss: mean(losses),
    total: values.reduce((s, v) => s + v, 0),
    profitFactor: losses.length === 0 ? null : sumWins / Math.abs(sumLosses),
    expectancyR,
    sqn,
    best: values.length === 0 ? null : Math.max(...values),
    worst: values.length === 0 ? null : Math.min(...values),
    maxWinStreak,
    maxLossStreak,
    avgBars: mean(bars),
    byReason,
    byReasonTotal,
  };
}

/** Caída máxima (en %) desde un máximo anterior de una serie de valores del portafolio. */
export function maxDrawdownPct(equity: readonly number[]): number {
  let peak = Number.NEGATIVE_INFINITY;
  let worst = 0;
  for (const value of equity) {
    peak = Math.max(peak, value);
    if (peak > 0) worst = Math.max(worst, ((peak - value) / peak) * 100);
  }
  return worst;
}

export interface CompoundedCurve {
  /** Valor después de cada operación, partiendo de 100. */
  curve: number[];
  totalReturnPct: number;
  maxDrawdownPct: number;
}

/**
 * Qué pasa si se reinvierte todo en cada operación, una tras otra (sin apalancamiento).
 * Sirve para una estrategia en una sola moneda, donde las operaciones no se superponen.
 */
export function compoundedCurve(returnsPct: readonly number[]): CompoundedCurve {
  const curve = [100];
  for (const r of returnsPct) curve.push(curve.at(-1)! * (1 + r / 100));
  return { curve, totalReturnPct: curve.at(-1)! - 100, maxDrawdownPct: maxDrawdownPct(curve) };
}

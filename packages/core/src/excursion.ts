import type { Direction } from "./types";

// Cuánto llegó a ganar y a perder cada operación antes de cerrarse (el MFE y el MAE de diarios de
// trading como Tradervue o Edgewonk), en R: veces lo que se arriesgaba hasta el stop inicial. Sirve
// para ver si se cierra muy pronto, o si las perdedoras llegaron a ir ganando antes de darse vuelta.

export interface TradeExcursion {
  /** Lo más que llegó a ganar, en R (0 si nunca fue ganando). */
  mfeR: number;
  /** Lo más que llegó a perder, en R (0 o negativo). */
  maeR: number;
  /** Con qué terminó, en R (en precio, sin comisiones). */
  resultR: number;
}

/**
 * El MFE y el MAE de una operación cerrada, o null si falta el stop inicial o los extremos. Los
 * precios de salida (y el de la toma parcial) cuentan como tocados: un cierre a mano no pasa por la
 * revisión que anota los extremos. Con toma parcial, el resultado junta las dos partes.
 */
export function tradeExcursion(trade: {
  direction: Direction;
  entry: number;
  initialStop: number | null;
  exit: number;
  maxPrice: number | null;
  minPrice: number | null;
  /** La toma parcial, si hubo: su precio y qué parte de la posición cerró (de 0 a 1). */
  partial?: { price: number; fraction: number } | null;
}): TradeExcursion | null {
  if (trade.initialStop === null || trade.maxPrice === null || trade.minPrice === null) return null;
  const risk = Math.abs(trade.entry - trade.initialStop);
  if (!(risk > 0)) return null;
  const long = trade.direction === "long";
  const inR = (price: number) => ((long ? price - trade.entry : trade.entry - price) / risk);
  const touched = [trade.exit, ...(trade.partial ? [trade.partial.price] : [])];
  const high = Math.max(trade.maxPrice, ...touched);
  const low = Math.min(trade.minPrice, ...touched);
  const fraction = trade.partial ? Math.min(1, Math.max(0, trade.partial.fraction)) : 0;
  return {
    mfeR: Math.max(0, inR(long ? high : low)),
    maeR: Math.min(0, inR(long ? low : high)),
    resultR: trade.partial ? fraction * inR(trade.partial.price) + (1 - fraction) * inR(trade.exit) : inR(trade.exit),
  };
}

export interface ExcursionSummary {
  trades: number;
  avgMfeR: number;
  avgMaeR: number;
  avgResultR: number;
  losers: number;
  /** Perdedoras que llegaron a ganar 1R o más antes de darse vuelta. */
  losersReached1R: number;
  /** De lo que llegaron a ganar las ganadoras, qué parte se llevaron (en %). */
  winnersCapturePct: number | null;
}

export function summarizeExcursions(list: readonly TradeExcursion[]): ExcursionSummary | null {
  if (list.length === 0) return null;
  const average = (pick: (x: TradeExcursion) => number) => list.reduce((sum, x) => sum + pick(x), 0) / list.length;
  const losers = list.filter((x) => x.resultR < 0);
  const winners = list.filter((x) => x.resultR > 0 && x.mfeR > 0);
  const reached = winners.reduce((sum, x) => sum + x.mfeR, 0);
  return {
    trades: list.length,
    avgMfeR: average((x) => x.mfeR),
    avgMaeR: average((x) => x.maeR),
    avgResultR: average((x) => x.resultR),
    losers: losers.length,
    losersReached1R: losers.filter((x) => x.mfeR >= 1).length,
    winnersCapturePct: reached > 0 ? (winners.reduce((sum, x) => sum + x.resultR, 0) / reached) * 100 : null,
  };
}

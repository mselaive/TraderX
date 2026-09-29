import { EXTREME_VOLATILITY_ATR_PCT, fmt, type PairFilterReason, type PairVerdict } from "@tradex/core";

export type { PairFilterKey, PairFilterReason, PairVerdict } from "@tradex/core";

// Filtros de monedas, como los "pairlists" de freqtrade: dejan fuera de las ideas con reglas
// las monedas donde una estrategia no es confiable hoy. No las sacan del mercado: siguen en
// el resumen y en las que más suben o bajan.

const DAY = 86_400_000;

export interface PairFilterSettings {
  /** AgeFilter: días mínimos en Binance. Con menos, no hay historia para probar nada. */
  minDaysListed: number;
  /** DelistFilter: si Binance anunció que la saca antes de estos días, se descarta. */
  delistWithinDays: number;
  /** VolatilityFilter: ATR diario máximo (en %). */
  maxAtrPct: number;
  /** RangeStabilityFilter: movimiento máximo en 24 horas (en %). */
  maxMove24hPct: number;
}

export const PAIR_FILTERS: PairFilterSettings = {
  minDaysListed: 60,
  delistWithinDays: 45,
  // El mismo límite con que el cálculo de riesgo marca una moneda como extremadamente volátil.
  maxAtrPct: EXTREME_VOLATILITY_ATR_PCT,
  maxMove24hPct: 25,
};

export interface PairFilterInput {
  symbol: string;
  baseAsset: string;
  onboardDate: number | null;
  deliveryDate: number | null;
  /** ATR diario en %, o null si no hay velas suficientes. */
  atrPct: number | null;
  change24hPct: number;
}

const dateFormat = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", timeZone: "UTC" });

/** Revisa una moneda contra los filtros. Sin motivos, la moneda sirve para las estrategias. */
export function screenPair(input: PairFilterInput, now: number, settings: PairFilterSettings = PAIR_FILTERS): PairVerdict {
  const reasons: PairFilterReason[] = [];
  if (input.onboardDate !== null) {
    const days = Math.floor((now - input.onboardDate) / DAY);
    if (days < settings.minDaysListed) {
      reasons.push({
        key: "nueva",
        detail: `Lleva ${days} ${days === 1 ? "día" : "días"} en Binance: muy poca historia para confiar en una estrategia.`,
      });
    }
  }
  if (input.deliveryDate !== null && input.deliveryDate - now < settings.delistWithinDays * DAY) {
    reasons.push({ key: "deslistado", detail: `Binance anunció que deja de operarla el ${dateFormat.format(input.deliveryDate)}.` });
  }
  if (input.atrPct !== null && input.atrPct > settings.maxAtrPct) {
    reasons.push({
      key: "volatil",
      detail: `Se mueve ±${fmt(input.atrPct)}% en un día normal: con tanta volatilidad el stop queda demasiado lejos.`,
    });
  }
  if (Math.abs(input.change24hPct) > settings.maxMove24hPct) {
    reasons.push({
      key: "movimiento",
      detail: `${input.change24hPct > 0 ? "Subió" : "Cayó"} ${fmt(Math.abs(input.change24hPct))}% en 24 horas: un movimiento extremo; mejor esperar a que se calme.`,
    });
  }
  return { symbol: input.symbol, baseAsset: input.baseAsset, reasons };
}

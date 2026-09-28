import type { Direction } from "./types";

// Los exchanges cobran un margen de mantenimiento por tramos según el tamaño de la
// posición. Para posiciones chicas, como las de la simulación, estos valores son una
// buena aproximación del primer tramo de Binance.
const MAJOR_RATE = 0.004;
const LARGE_CAP_RATE = 0.005;
const DEFAULT_RATE = 0.01;
const MAJORS = new Set(["BTC", "ETH"]);
const LARGE_CAPS = new Set([
  "SOL", "BNB", "XRP", "DOGE", "ADA", "AVAX", "LINK", "TRX", "LTC", "DOT", "BCH", "TON", "SUI",
]);

export function baseAsset(symbol: string): string {
  return symbol.replace(/(USDT|USDC|BUSD)$/, "");
}

export function maintenanceMarginRate(symbol: string): number {
  const base = baseAsset(symbol);
  if (MAJORS.has(base)) return MAJOR_RATE;
  if (LARGE_CAPS.has(base)) return LARGE_CAP_RATE;
  return DEFAULT_RATE;
}

/**
 * Precio de liquidación aproximado en margen aislado para contratos perpetuos lineales (USDT).
 * Devuelve null cuando la posición no se puede liquidar (un long sin apalancamiento).
 */
export function liquidationPrice(
  entry: number,
  leverage: number,
  direction: Direction,
  mmr: number,
): number | null {
  if (!(entry > 0)) throw new RangeError("El precio de entrada debe ser mayor que 0");
  if (!(leverage >= 1)) throw new RangeError("El apalancamiento debe ser 1 o más");
  if (direction === "long") {
    const price = (entry * (1 - 1 / leverage)) / (1 - mmr);
    return price > 0 ? price : null;
  }
  return (entry * (1 + 1 / leverage)) / (1 + mmr);
}

/** Distancia en % desde la entrada hasta la liquidación. */
export function liquidationDistancePct(entry: number, liquidation: number | null): number | null {
  if (liquidation === null) return null;
  return (Math.abs(liquidation - entry) / entry) * 100;
}

/** Cuántos "días normales" (ATR diario) en contra aguanta la posición antes de liquidarse. */
export function cushionInAtrs(liquidationDistance: number | null, atrPct: number): number | null {
  if (liquidationDistance === null) return null;
  if (!(atrPct > 0)) return Number.POSITIVE_INFINITY;
  return liquidationDistance / atrPct;
}

/** Pérdida sobre el margen (en %) si el precio se mueve `movePct` en contra. */
export function marginLossPct(movePct: number, leverage: number): number {
  return Math.min(100, Math.abs(movePct) * leverage);
}

/**
 * Funding por día como % del margen. Positivo significa que la posición paga.
 * `fundingRate` es la tasa por período (Binance cobra cada 8 horas en la mayoría de los pares).
 */
export function fundingPerDayPct(
  fundingRate: number,
  leverage: number,
  direction: Direction,
  periodsPerDay = 3,
): number {
  const sign = direction === "long" ? 1 : -1;
  return fundingRate * 100 * periodsPerDay * leverage * sign;
}

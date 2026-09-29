import { ema } from "./indicators";
import type { Candle, Direction } from "./types";

// El filtro de mercado con BTC (como los "informative pairs" de freqtrade, que dejan mirar otro par
// para decidir): en cripto, cuando BTC cae casi todo cae con él. Cada día se mira si BTC cerró sobre
// su EMA de 200 días (mercado alcista) o bajo ella (bajista), sólo con datos hasta ese cierre.

export type MarketRegime = "alcista" | "bajista";

/** El régimen de cada día, por la apertura de la vela diaria de BTC (sin dato mientras la EMA no tiene historia). */
export function btcRegime(btc: readonly Candle[]): Map<number, MarketRegime> {
  const average = ema(
    btc.map((c) => c.close),
    200,
  );
  const regime = new Map<number, MarketRegime>();
  btc.forEach((candle, i) => {
    const value = average[i]!;
    if (Number.isFinite(value)) regime.set(candle.openTime, candle.close > value ? "alcista" : "bajista");
  });
  return regime;
}

/** ¿La señal va a favor del mercado? Long con BTC alcista, short con BTC bajista. Sin dato de ese día, pasa. */
export function withMarket(regime: ReadonlyMap<number, MarketRegime>, direction: Direction, day: number): boolean {
  const state = regime.get(day);
  return state === undefined || state === (direction === "long" ? "alcista" : "bajista");
}

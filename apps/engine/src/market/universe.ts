import type { TechnicalSnapshot } from "@tradex/core";
import { get24hTickers, getPerpetualContracts } from "./binance";

// Monedas estables y activos sin sentido para operar tendencia.
const EXCLUDED_BASES = new Set([
  "USDC", "USDT", "FDUSD", "TUSD", "BUSD", "USDP", "DAI", "USDE", "PYUSD", "RLUSD", "USD1", "EUR", "EURI", "XUSD",
]);

export interface UniverseAsset {
  symbol: string;
  baseAsset: string;
  rank: number;
  lastPrice: number;
  change24hPct: number;
  quoteVolume24h: number;
  /** Cuándo empezó a operar en Binance y cuándo deja de operar (ms), para los filtros. */
  onboardDate: number | null;
  deliveryDate: number | null;
}

/** Los perpetuos más líquidos por volumen de las últimas 24 horas. */
export async function buildUniverse(size: number): Promise<UniverseAsset[]> {
  const [contracts, tickers] = await Promise.all([getPerpetualContracts(), get24hTickers()]);
  return tickers
    .filter((t) => {
      const contract = contracts.get(t.symbol);
      return contract !== undefined && !EXCLUDED_BASES.has(contract.baseAsset) && t.quoteVolume > 0;
    })
    .sort((a, b) => b.quoteVolume - a.quoteVolume)
    .slice(0, size)
    .map((t, i) => {
      const contract = contracts.get(t.symbol)!;
      return {
        symbol: t.symbol,
        baseAsset: contract.baseAsset,
        rank: i + 1,
        lastPrice: t.lastPrice,
        change24hPct: t.changePct,
        quoteVolume24h: t.quoteVolume,
        onboardDate: contract.onboardDate,
        deliveryDate: contract.deliveryDate,
      };
    });
}

export interface ScreenInput {
  rank: number;
  universeSize: number;
  daily: TechnicalSnapshot;
  fundingRate: number | null;
}

/**
 * Puntaje de "interés" para decidir qué monedas vale la pena mandar a la IA.
 * Premia movimiento, volumen inusual, rupturas, extremos y posicionamiento cargado.
 */
export function interestScore({ rank, universeSize, daily, fundingRate }: ScreenInput): number {
  let score = Math.min(30, Math.abs(daily.change7Pct));
  if (Number.isFinite(daily.volumeRatio)) score += Math.min(20, Math.max(0, (daily.volumeRatio - 1) * 10));
  if (daily.distToHigh20Pct < 1.5 || daily.distToLow20Pct < 1.5) score += 15;
  if (daily.rsi14 > 70 || daily.rsi14 < 30) score += 10;
  if (fundingRate !== null && Math.abs(fundingRate) >= 0.0005) score += 8;
  if (daily.trend !== "lateral") score += 5;
  score += (universeSize - rank) * 0.3;
  return Math.round(score * 10) / 10;
}

// Las monedas grandes siempre se analizan (hasta la mitad de los cupos) para que el
// briefing no quede sólo con monedas chicas que subieron mucho.
const CORE_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT"];

// Las monedas con señal de una estrategia se analizan siempre (pueden pasarse del cupo hasta en esto).
const MAX_EXTRA_FOR_SIGNALS = 5;

export function selectForAnalysis<T extends { symbol: string; interest: number }>(
  candidates: readonly T[],
  count: number,
  priority: ReadonlySet<string> = new Set(),
): T[] {
  const coreLimit = Math.max(2, Math.floor(count / 2));
  const core = CORE_SYMBOLS.map((symbol) => candidates.find((c) => c.symbol === symbol))
    .filter((c): c is T => c !== undefined)
    .slice(0, coreLimit);
  const chosen = new Set(core.map((c) => c.symbol));
  const signaled = candidates
    .filter((c) => priority.has(c.symbol) && !chosen.has(c.symbol))
    .sort((a, b) => b.interest - a.interest)
    .slice(0, Math.max(0, count - core.length) + MAX_EXTRA_FOR_SIGNALS);
  for (const c of signaled) chosen.add(c.symbol);
  const rest = candidates
    .filter((c) => !chosen.has(c.symbol))
    .sort((a, b) => b.interest - a.interest)
    .slice(0, Math.max(0, count - core.length - signaled.length));
  return [...core, ...signaled, ...rest];
}

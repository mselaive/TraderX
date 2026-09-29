import { config } from "../config";
import { fetchJson } from "../lib/http";

export interface CoinInfo {
  name: string;
  image: string;
  marketCapUsd: number | null;
}

interface CoinGeckoMarket {
  symbol: string;
  name: string;
  image: string;
  market_cap: number | null;
}

/**
 * Nombre, logo y capitalización de las 250 monedas más grandes según CoinGecko,
 * indexados por ticker en mayúsculas. Si dos monedas comparten ticker, gana la más grande.
 */
export async function getCoinInfo(): Promise<Map<string, CoinInfo>> {
  const headers: Record<string, string> = config.coingeckoApiKey ? { "x-cg-demo-api-key": config.coingeckoApiKey } : {};
  const markets = await fetchJson<CoinGeckoMarket[]>(
    "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1",
    { headers },
  );
  const bySymbol = new Map<string, CoinInfo>();
  for (const coin of markets) {
    const symbol = coin.symbol.toUpperCase();
    if (bySymbol.has(symbol)) continue;
    // La versión "small" (50 px) basta para íconos de 20 a 32 px en pantallas retina.
    bySymbol.set(symbol, { name: coin.name, image: coin.image.replace("/large/", "/small/"), marketCapUsd: coin.market_cap });
  }
  return bySymbol;
}

/** Info de una moneda de Binance: "1000PEPE" se busca como "PEPE". */
export function coinInfoFor(baseAsset: string, info: ReadonlyMap<string, CoinInfo>): CoinInfo | null {
  return info.get(baseAsset) ?? info.get(baseAsset.replace(/^\d+/, "")) ?? null;
}

import { parseFearGreedHistory } from "@tradex/core";
import { config } from "../config";
import { fetchJson } from "../lib/http";

export interface FearGreed {
  value: number;
  label: string;
  previousValue: number | null;
}

interface FearGreedResponse {
  data: Array<{ value: string; value_classification: string }>;
}

const FEAR_GREED_LABELS: Record<string, string> = {
  "Extreme Fear": "miedo extremo",
  Fear: "miedo",
  Neutral: "neutral",
  Greed: "codicia",
  "Extreme Greed": "codicia extrema",
};

/** Índice Fear & Greed de alternative.me (0 = miedo extremo, 100 = codicia extrema). */
export async function getFearGreed(): Promise<FearGreed> {
  const res = await fetchJson<FearGreedResponse>("https://api.alternative.me/fng/?limit=2");
  const [today, yesterday] = res.data;
  if (!today) throw new Error("alternative.me no devolvió datos");
  return {
    value: Number(today.value),
    label: FEAR_GREED_LABELS[today.value_classification] ?? today.value_classification,
    previousValue: yesterday ? Number(yesterday.value) : null,
  };
}

/** Todo el historial diario del índice (desde 2018): día (medianoche UTC, en ms) → valor. */
export async function getFearGreedHistory(): Promise<Map<number, number>> {
  return parseFearGreedHistory(await fetchJson<unknown>("https://api.alternative.me/fng/?limit=0"));
}

export interface GlobalMarket {
  totalMarketCapUsd: number;
  marketCapChange24hPct: number;
  btcDominancePct: number;
  ethDominancePct: number;
}

interface CoinGeckoGlobalResponse {
  data: {
    total_market_cap: Record<string, number>;
    market_cap_percentage: Record<string, number>;
    market_cap_change_percentage_24h_usd: number;
  };
}

/** Capitalización total y dominancia de BTC/ETH según CoinGecko. */
export async function getGlobalMarket(): Promise<GlobalMarket> {
  const headers: Record<string, string> = config.coingeckoApiKey ? { "x-cg-demo-api-key": config.coingeckoApiKey } : {};
  const res = await fetchJson<CoinGeckoGlobalResponse>("https://api.coingecko.com/api/v3/global", { headers });
  return {
    totalMarketCapUsd: res.data.total_market_cap.usd ?? Number.NaN,
    marketCapChange24hPct: res.data.market_cap_change_percentage_24h_usd,
    btcDominancePct: res.data.market_cap_percentage.btc ?? Number.NaN,
    ethDominancePct: res.data.market_cap_percentage.eth ?? Number.NaN,
  };
}

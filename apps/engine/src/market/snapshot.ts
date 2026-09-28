import { technicalSnapshot, type TechnicalSnapshot } from "@tradex/core";
import { mapLimit } from "../lib/concurrency";
import { getFundingAll, getKlines, getLongShortRatio, getOpenInterestChangePct, type FundingInfo } from "./binance";
import { getRecentNews, newsForAsset, type NewsItem } from "./news";
import { getFearGreed, getGlobalMarket, type FearGreed, type GlobalMarket } from "./sentiment";
import { buildUniverse, interestScore, selectForAnalysis, type UniverseAsset } from "./universe";

export interface Derivatives {
  markPrice: number | null;
  fundingRate: number | null;
  openInterestChange7dPct: number | null;
  longShortRatio: number | null;
}

export interface AssetSnapshot extends UniverseAsset {
  interest: number;
  daily: TechnicalSnapshot;
  h4: TechnicalSnapshot | null;
  derivatives: Derivatives;
  news: NewsItem[];
}

export interface MarketSnapshot {
  takenAt: string;
  fearGreed: FearGreed | null;
  global: GlobalMarket | null;
  universe: Array<UniverseAsset & { interest: number | null; trend: string | null }>;
  assets: AssetSnapshot[];
  headlines: NewsItem[];
  warnings: string[];
}

export interface SnapshotOptions {
  universeSize: number;
  analyzeCount: number;
  log?: (message: string) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Junta todo lo que la IA necesita saber del mercado en este momento. */
export async function collectSnapshot({ universeSize, analyzeCount, log = () => {} }: SnapshotOptions): Promise<MarketSnapshot> {
  const warnings: string[] = [];
  const takenAt = new Date().toISOString();

  log(`Buscando los ${universeSize} perpetuos más líquidos de Binance…`);
  const [universe, funding] = await Promise.all([buildUniverse(universeSize), getFundingAll()]);

  // Noticias y sentimiento se piden en paralelo mientras se procesan las velas.
  const extrasPromise = Promise.allSettled([getFearGreed(), getGlobalMarket(), getRecentNews()]);

  log("Descargando velas diarias y calculando indicadores…");
  const withDaily = await mapLimit(universe, 6, async (asset) => {
    try {
      const candles = await getKlines(asset.symbol, "1d", 220);
      return { asset, daily: technicalSnapshot(candles) };
    } catch (error) {
      warnings.push(`${asset.symbol}: sin velas diarias suficientes (${message(error)})`);
      return { asset, daily: null };
    }
  });

  const scored = withDaily.map(({ asset, daily }) => {
    const fundingRate = funding.get(asset.symbol)?.fundingRate ?? null;
    return {
      ...asset,
      daily,
      interest: daily ? interestScore({ rank: asset.rank, universeSize: universe.length, daily, fundingRate }) : null,
    };
  });

  const candidates = scored.filter(
    (s): s is typeof s & { daily: TechnicalSnapshot; interest: number } => s.daily !== null && s.interest !== null,
  );
  const selected = selectForAnalysis(candidates, analyzeCount);

  log(`Seleccionadas ${selected.length} monedas para analizar. Descargando velas de 4 horas y derivados…`);
  const [fearGreedResult, globalResult, newsResult] = await extrasPromise;
  const fearGreed = fearGreedResult.status === "fulfilled" ? fearGreedResult.value : null;
  if (!fearGreed) warnings.push("No se pudo obtener el índice Fear & Greed");
  const global = globalResult.status === "fulfilled" ? globalResult.value : null;
  if (!global) warnings.push("No se pudo obtener la capitalización global de CoinGecko");
  const news = newsResult.status === "fulfilled" ? newsResult.value.items : [];
  if (newsResult.status === "fulfilled" && newsResult.value.failures.length > 0) {
    warnings.push(`Feeds de noticias sin respuesta: ${newsResult.value.failures.join(", ")}`);
  } else if (newsResult.status === "rejected") {
    warnings.push("No se pudieron leer las noticias");
  }

  const assets = await mapLimit(selected, 4, async (s): Promise<AssetSnapshot> => {
    const fundingInfo: FundingInfo | undefined = funding.get(s.symbol);
    const [h4, oi, ls] = await Promise.allSettled([
      getKlines(s.symbol, "4h", 120).then((c) => technicalSnapshot(c)),
      getOpenInterestChangePct(s.symbol),
      getLongShortRatio(s.symbol),
    ]);
    if (h4.status === "rejected") warnings.push(`${s.symbol}: sin velas de 4 horas (${message(h4.reason)})`);
    return {
      symbol: s.symbol,
      baseAsset: s.baseAsset,
      rank: s.rank,
      lastPrice: s.lastPrice,
      change24hPct: s.change24hPct,
      quoteVolume24h: s.quoteVolume24h,
      interest: s.interest,
      daily: s.daily,
      h4: h4.status === "fulfilled" ? h4.value : null,
      derivatives: {
        markPrice: fundingInfo?.markPrice ?? null,
        fundingRate: fundingInfo?.fundingRate ?? null,
        openInterestChange7dPct: oi.status === "fulfilled" ? oi.value : null,
        longShortRatio: ls.status === "fulfilled" ? ls.value : null,
      },
      news: newsForAsset(s.baseAsset, news),
    };
  });

  return {
    takenAt,
    fearGreed,
    global,
    universe: scored.map((s) => ({
      symbol: s.symbol,
      baseAsset: s.baseAsset,
      rank: s.rank,
      lastPrice: s.lastPrice,
      change24hPct: s.change24hPct,
      quoteVolume24h: s.quoteVolume24h,
      interest: s.interest,
      trend: s.daily?.trend ?? null,
    })),
    assets,
    headlines: news.slice(0, 25),
    warnings,
  };
}

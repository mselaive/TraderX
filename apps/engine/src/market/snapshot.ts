import { technicalSnapshot, type Candle, type TechnicalSnapshot } from "@tradex/core";
import { mapLimit } from "../lib/concurrency";
import { buildStrategyReport, type StrategyInput, type StrategyReport } from "../pipeline/strategies";
import { getFundingAll, getKlines, getLongShortRatio, getOpenInterestChangePct, type FundingInfo } from "./binance";
import { coinInfoFor, getCoinInfo, type CoinInfo } from "./coins";
import { screenPair } from "./filters";
import { getDailyHistory, getFundingHistory } from "./history";
import { getRecentNews, newsForAsset, type NewsItem } from "./news";
import { getFearGreed, getFearGreedHistory, getGlobalMarket, type FearGreed, type GlobalMarket } from "./sentiment";
import { getTraditionalMarkets, type TraditionalMarket } from "./traditional";
import { buildUniverse, interestScore, selectForAnalysis, type UniverseAsset } from "./universe";

export interface Derivatives {
  markPrice: number | null;
  fundingRate: number | null;
  openInterestChange7dPct: number | null;
  longShortRatio: number | null;
}

/** Nombre, logo (CoinGecko) y las series para las mini gráficas. */
export interface AssetDisplay {
  name: string | null;
  image: string | null;
  marketCapUsd: number | null;
  /** Últimos 30 cierres diarios. */
  closes30: number[];
  /** Precio de hace 24 horas, cierres de cada hora y el precio actual: acompaña al cambio de 24 h. */
  spark24h: number[];
}

export interface AssetSnapshot extends UniverseAsset, AssetDisplay {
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
  universe: Array<UniverseAsset & AssetDisplay & { interest: number | null; trend: string | null }>;
  assets: AssetSnapshot[];
  headlines: NewsItem[];
  /** Bolsa de EE.UU., oro y dólar. Vacío si Yahoo no respondió. */
  traditional: TraditionalMarket[];
  /** Estrategias con reglas: la prueba con el pasado y las señales de hoy. Null si no se pudo calcular. */
  strategies: StrategyReport | null;
  warnings: string[];
}

function display(
  baseAsset: string,
  series: { closes30: number[]; spark24h: number[] },
  coins: ReadonlyMap<string, CoinInfo>,
): AssetDisplay {
  const info = coinInfoFor(baseAsset, coins);
  return { name: info?.name ?? null, image: info?.image ?? null, marketCapUsd: info?.marketCapUsd ?? null, ...series };
}

export interface SnapshotOptions {
  universeSize: number;
  analyzeCount: number;
  log?: (message: string) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface DailyData {
  asset: UniverseAsset;
  daily: TechnicalSnapshot | null;
  candles: Candle[];
}

/** Filtros de monedas, historial de funding y la prueba de las estrategias (y de los patrones). */
async function strategyReportFor(withDaily: readonly DailyData[], warnings: string[]): Promise<StrategyReport> {
  const now = Date.now();
  // El sentimiento de cada día, para ver cómo le va a cada estrategia con miedo o con codicia.
  const fearGreed = await getFearGreedHistory().catch((error: unknown) => {
    warnings.push(`Sin el historial del Fear & Greed, no se mide por sentimiento (${message(error)})`);
    return new Map<number, number>();
  });
  const inputs = await mapLimit(
    withDaily.filter((w) => w.candles.length > 0),
    4,
    async ({ asset, daily, candles }): Promise<StrategyInput> => {
      const fundingHistory = await getFundingHistory(asset.symbol, candles[0]!.openTime).catch((error: unknown) => {
        warnings.push(`${asset.symbol}: sin historial de funding, la prueba no lo cobra (${message(error)})`);
        return [];
      });
      return {
        symbol: asset.symbol,
        baseAsset: asset.baseAsset,
        candles,
        funding: fundingHistory,
        lastPrice: asset.lastPrice,
        verdict: screenPair(
          {
            symbol: asset.symbol,
            baseAsset: asset.baseAsset,
            onboardDate: asset.onboardDate,
            deliveryDate: asset.deliveryDate,
            atrPct: daily?.atrPct ?? null,
            change24hPct: asset.change24hPct,
          },
          now,
        ),
      };
    },
  );
  return buildStrategyReport(inputs, now, fearGreed);
}

/** Sólo la prueba de las estrategias, sin noticias ni análisis (para `npm run estrategias`). */
export async function collectStrategyReport(
  universeSize: number,
  log: (message: string) => void = () => {},
  /** Monedas fijas (como el --pairs de freqtrade): para repetir una prueba con el mismo grupo de otro día. */
  symbols?: readonly string[],
): Promise<{ report: StrategyReport; warnings: string[] }> {
  const warnings: string[] = [];
  let universe: UniverseAsset[];
  if (symbols && symbols.length > 0) {
    log(`Usando ${symbols.length} monedas fijas…`);
    const wanted = new Set(symbols);
    // Entre todos los perpetuos (no sólo los más líquidos de hoy): una moneda del grupo pudo bajar de puesto.
    universe = (await buildUniverse(Number.MAX_SAFE_INTEGER)).filter((asset) => wanted.has(asset.symbol));
    const missing = symbols.filter((s) => !universe.some((asset) => asset.symbol === s));
    if (missing.length > 0) warnings.push(`No están entre los perpetuos de Binance que se operan hoy: ${missing.join(", ")}`);
  } else {
    log(`Buscando los ${universeSize} perpetuos más líquidos de Binance…`);
    universe = await buildUniverse(universeSize);
  }
  log("Descargando el historial de velas diarias (queda guardado en disco)…");
  const withDaily = await mapLimit(universe, 6, async (asset): Promise<DailyData> => {
    try {
      const candles = await getDailyHistory(asset.symbol);
      return { asset, candles, daily: candles.length >= 60 ? technicalSnapshot(candles.slice(-400)) : null };
    } catch (error) {
      warnings.push(`${asset.symbol}: sin velas diarias (${message(error)})`);
      return { asset, candles: [], daily: null };
    }
  });
  log("Probando las estrategias con el pasado (con comisiones y funding)…");
  return { report: await strategyReportFor(withDaily, warnings), warnings };
}

/** Junta todo lo que la IA necesita saber del mercado en este momento. */
export async function collectSnapshot({ universeSize, analyzeCount, log = () => {} }: SnapshotOptions): Promise<MarketSnapshot> {
  const warnings: string[] = [];
  const takenAt = new Date().toISOString();

  log(`Buscando los ${universeSize} perpetuos más líquidos de Binance…`);
  const [universe, funding] = await Promise.all([buildUniverse(universeSize), getFundingAll()]);

  // Noticias, sentimiento, logos y bolsa se piden en paralelo mientras se procesan las velas.
  const extrasPromise = Promise.allSettled([
    getFearGreed(),
    getGlobalMarket(),
    getRecentNews(),
    getCoinInfo(),
    getTraditionalMarkets(),
  ]);

  log("Descargando velas diarias (el historial queda guardado en disco) y calculando indicadores…");
  const withDaily = await mapLimit(universe, 6, async (asset) => {
    const [dailyResult, hourlyResult] = await Promise.allSettled([getDailyHistory(asset.symbol), getKlines(asset.symbol, "1h", 24)]);
    const hourly = hourlyResult.status === "fulfilled" ? hourlyResult.value : [];
    const spark24h = hourly.length > 0 ? [hourly[0]!.open, ...hourly.map((c) => c.close), asset.lastPrice] : [];
    if (dailyResult.status === "rejected") {
      warnings.push(`${asset.symbol}: sin velas diarias suficientes (${message(dailyResult.reason)})`);
      return { asset, daily: null, candles: [] as Candle[], closes30: [], spark24h };
    }
    const candles = dailyResult.value;
    try {
      // Los indicadores del análisis usan el último año y medio; las estrategias, toda la historia.
      return { asset, daily: technicalSnapshot(candles.slice(-400)), candles, closes30: candles.slice(-30).map((c) => c.close), spark24h };
    } catch (error) {
      warnings.push(`${asset.symbol}: sin velas diarias suficientes (${message(error)})`);
      return { asset, daily: null, candles, closes30: [], spark24h };
    }
  });

  const scored = withDaily.map(({ asset, daily, closes30, spark24h }) => {
    const fundingRate = funding.get(asset.symbol)?.fundingRate ?? null;
    return {
      ...asset,
      closes30,
      spark24h,
      daily,
      interest: daily ? interestScore({ rank: asset.rank, universeSize: universe.length, daily, fundingRate }) : null,
    };
  });

  log("Probando las estrategias con el pasado (con comisiones y funding)…");
  let strategies: StrategyReport | null = null;
  try {
    strategies = await strategyReportFor(withDaily, warnings);
    const accepted = strategies.signals.filter((s) => s.accepted).length;
    log(`Estrategias: ${strategies.signals.length} señales hoy, ${accepted} pasan los filtros.`);
  } catch (error) {
    warnings.push(`No se pudieron probar las estrategias: ${message(error)}`);
  }

  const candidates = scored.filter(
    (s): s is typeof s & { daily: TechnicalSnapshot; interest: number } => s.daily !== null && s.interest !== null,
  );
  const signaled = new Set((strategies?.signals ?? []).filter((s) => s.accepted).map((s) => s.symbol));
  const selected = selectForAnalysis(candidates, analyzeCount, signaled);

  log(`Seleccionadas ${selected.length} monedas para analizar. Descargando velas de 4 horas y derivados…`);
  const [fearGreedResult, globalResult, newsResult, coinsResult, traditionalResult] = await extrasPromise;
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
  const coins = coinsResult.status === "fulfilled" ? coinsResult.value : new Map<string, CoinInfo>();
  if (coinsResult.status === "rejected") warnings.push("No se pudieron obtener los logos de CoinGecko");
  const traditional = traditionalResult.status === "fulfilled" ? traditionalResult.value.markets : [];
  const traditionalFailures = traditionalResult.status === "fulfilled" ? traditionalResult.value.failures : ["todos"];
  if (traditionalFailures.length > 0) warnings.push(`Mercados tradicionales sin respuesta: ${traditionalFailures.join(", ")}`);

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
      onboardDate: s.onboardDate,
      deliveryDate: s.deliveryDate,
      interest: s.interest,
      ...display(s.baseAsset, { closes30: s.closes30, spark24h: s.spark24h }, coins),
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
      onboardDate: s.onboardDate,
      deliveryDate: s.deliveryDate,
      interest: s.interest,
      trend: s.daily?.trend ?? null,
      ...display(s.baseAsset, { closes30: s.closes30, spark24h: s.spark24h }, coins),
    })),
    assets,
    headlines: news.slice(0, 25),
    traditional,
    strategies,
    warnings,
  };
}

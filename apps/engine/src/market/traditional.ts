import { mapLimit } from "../lib/concurrency";
import { fetchJson } from "../lib/http";

// Mercados tradicionales que suelen mover a cripto: bolsa de EE.UU., oro y dólar.
// Yahoo Finance no pide clave, pero rechaza clientes que no parecen un navegador.
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

const MARKETS = [
  { key: "sp500", ticker: "^GSPC", name: "S&P 500" },
  { key: "nasdaq", ticker: "^IXIC", name: "Nasdaq" },
  { key: "oro", ticker: "GC=F", name: "Oro" },
  { key: "dolar", ticker: "DX-Y.NYB", name: "Dólar (DXY)" },
] as const;

export interface TraditionalMarket {
  key: string;
  name: string;
  price: number;
  /** Variación de la última sesión respecto del cierre anterior. */
  changePct: number;
  /** Hora del último precio (la bolsa cierra de noche y los fines de semana). */
  asOf: string;
  closes30: number[];
  /** Cierre anterior y precios de la última sesión: acompaña a la variación del día. */
  intraday: number[];
}

interface ChartResponse {
  chart: {
    result: Array<{
      meta: { regularMarketPrice: number; regularMarketTime: number; chartPreviousClose?: number };
      indicators: { quote: Array<{ close: Array<number | null> }> };
    }> | null;
  };
}

async function chart(ticker: string, range: string, interval: string) {
  const res = await fetchJson<ChartResponse>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`,
    { headers: { "user-agent": BROWSER_UA } },
  );
  const result = res.chart.result?.[0];
  const closes = (result?.indicators.quote[0]?.close ?? []).filter((c): c is number => c !== null && Number.isFinite(c));
  return { meta: result?.meta ?? null, closes };
}

/** Reduce una serie larga a `max` puntos repartidos parejo, conservando el primero y el último. */
export function downsample(values: readonly number[], max: number): number[] {
  if (values.length <= max) return [...values];
  const step = (values.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => values[Math.round(i * step)]!);
}

async function getMarket(market: (typeof MARKETS)[number]): Promise<TraditionalMarket> {
  const [month, day] = await Promise.allSettled([chart(market.ticker, "1mo", "1d"), chart(market.ticker, "1d", "5m")]);
  if (month.status === "rejected" || !month.value.meta || month.value.closes.length < 2) {
    throw new Error(`Yahoo no devolvió datos de ${market.name}`);
  }
  const { meta, closes } = month.value;
  const price = meta.regularMarketPrice;
  const session = day.status === "fulfilled" ? day.value : null;
  // El cierre anterior viene del gráfico de un día; si falla, se usa el penúltimo cierre diario.
  const previous = session?.meta?.chartPreviousClose ?? closes.at(-2)!;
  const intraday = session && session.closes.length > 1 ? [previous, ...downsample(session.closes, 58), price] : [];
  return {
    key: market.key,
    name: market.name,
    price,
    changePct: ((price - previous) / previous) * 100,
    asOf: new Date(meta.regularMarketTime * 1000).toISOString(),
    closes30: closes,
    intraday,
  };
}

/** Devuelve los mercados que respondieron y los nombres de los que fallaron. */
export async function getTraditionalMarkets(): Promise<{ markets: TraditionalMarket[]; failures: string[] }> {
  const results = await mapLimit([...MARKETS], 2, async (m): Promise<TraditionalMarket | string> => {
    try {
      return await getMarket(m);
    } catch {
      return m.name;
    }
  });
  return {
    markets: results.filter((r): r is TraditionalMarket => typeof r !== "string"),
    failures: results.filter((r): r is string => typeof r === "string"),
  };
}

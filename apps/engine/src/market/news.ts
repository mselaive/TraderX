import { XMLParser } from "fast-xml-parser";
import { fetchText } from "../lib/http";

export interface NewsItem {
  source: string;
  title: string;
  url: string;
  publishedAt: string;
  summary: string;
}

export const NEWS_FEEDS: ReadonlyArray<{ source: string; url: string }> = [
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { source: "Decrypt", url: "https://decrypt.co/feed" },
  { source: "The Block", url: "https://www.theblock.co/rss.xml" },
];

const parser = new XMLParser({ ignoreAttributes: true, processEntities: true, htmlEntities: true });

function toText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object" && "#text" in value) return String((value as { "#text": unknown })["#text"]);
  return "";
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Convierte un feed RSS 2.0 en noticias. Exportada para poder probarla sin red. */
export function parseRss(xml: string, source: string): NewsItem[] {
  const doc = parser.parse(xml) as { rss?: { channel?: { item?: unknown } } };
  const rawItems = doc.rss?.channel?.item;
  const items = Array.isArray(rawItems) ? rawItems : rawItems ? [rawItems] : [];
  const news: NewsItem[] = [];
  for (const raw of items as Array<Record<string, unknown>>) {
    const title = stripHtml(toText(raw.title));
    const published = new Date(toText(raw.pubDate));
    if (!title || Number.isNaN(published.getTime())) continue;
    news.push({
      source,
      title,
      url: toText(raw.link).trim(),
      publishedAt: published.toISOString(),
      summary: stripHtml(toText(raw.description)).slice(0, 280),
    });
  }
  return news;
}

/** Noticias recientes de todos los feeds, sin duplicados y de la más nueva a la más vieja. */
export async function getRecentNews(maxAgeHours = 36): Promise<{ items: NewsItem[]; failures: string[] }> {
  const cutoff = Date.now() - maxAgeHours * 3_600_000;
  const results = await Promise.allSettled(
    NEWS_FEEDS.map(async (feed) => parseRss(await fetchText(feed.url, { retries: 1 }), feed.source)),
  );
  const failures: string[] = [];
  const seen = new Set<string>();
  const items: NewsItem[] = [];
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      failures.push(NEWS_FEEDS[i]!.source);
      return;
    }
    for (const item of result.value) {
      const key = item.title.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (seen.has(key) || new Date(item.publishedAt).getTime() < cutoff) continue;
      seen.add(key);
      items.push(item);
    }
  });
  items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return { items, failures };
}

// Nombres con los que los medios suelen mencionar cada moneda. Se buscan respetando
// mayúsculas para no confundir nombres como "Stellar" u "Optimism" con palabras comunes.
const COIN_NAMES: Record<string, string[]> = {
  BTC: ["Bitcoin"],
  ETH: ["Ethereum", "Ether"],
  SOL: ["Solana"],
  XRP: ["Ripple"],
  BNB: ["BNB Chain"],
  DOGE: ["Dogecoin"],
  ADA: ["Cardano"],
  AVAX: ["Avalanche"],
  LINK: ["Chainlink"],
  TRX: ["Tron"],
  TON: ["Toncoin"],
  SUI: ["Sui"],
  DOT: ["Polkadot"],
  LTC: ["Litecoin"],
  BCH: ["Bitcoin Cash"],
  NEAR: ["Near Protocol", "NEAR Protocol"],
  APT: ["Aptos"],
  ARB: ["Arbitrum"],
  OP: ["Optimism"],
  PEPE: ["Pepe"],
  SHIB: ["Shiba Inu"],
  WIF: ["dogwifhat"],
  HYPE: ["Hyperliquid"],
  ENA: ["Ethena"],
  AAVE: ["Aave"],
  UNI: ["Uniswap"],
  FIL: ["Filecoin"],
  TAO: ["Bittensor"],
  WLD: ["Worldcoin"],
  ONDO: ["Ondo"],
  TIA: ["Celestia"],
  INJ: ["Injective"],
  SEI: ["Sei"],
  XLM: ["Stellar"],
  HBAR: ["Hedera"],
  ETC: ["Ethereum Classic"],
  ATOM: ["Cosmos"],
  RENDER: ["Render"],
  FET: ["Fetch.ai"],
  JUP: ["Jupiter"],
  PENGU: ["Pudgy Penguins"],
  TRUMP: ["Official Trump"],
};

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Noticias que mencionan una moneda, por nombre o por su ticker en mayúsculas. */
export function newsForAsset(baseAsset: string, items: readonly NewsItem[], max = 5): NewsItem[] {
  const base = baseAsset.replace(/^\d+/, "");
  const names = COIN_NAMES[base] ?? [];
  const nameRegexes = names.map((n) => new RegExp(`(^|[^A-Za-z])${escapeRegExp(n)}([^A-Za-z]|$)`));
  // El ticker se busca respetando mayúsculas para no confundir "OP" o "SUI" con palabras comunes.
  const tickerRegex = base.length >= 3 ? new RegExp(`(^|[^A-Za-z])\\$?${escapeRegExp(base)}([^A-Za-z]|$)`) : null;
  const matches = items.filter((item) => {
    const text = `${item.title} ${item.summary}`;
    return nameRegexes.some((r) => r.test(text)) || (tickerRegex?.test(item.title) ?? false);
  });
  return matches.slice(0, max);
}

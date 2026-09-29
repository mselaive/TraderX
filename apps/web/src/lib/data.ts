import "server-only";
import { cache } from "react";
import { ANALYSIS_MODES, type AnalysisMode, type AssetAnalysis, type MarketRecap } from "@tradex/core";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

export type TraderProfile = Database["public"]["Tables"]["trader_profiles"]["Row"];
export type IdeaRow = Database["public"]["Tables"]["ideas"]["Row"];

export interface FearGreed {
  value: number;
  label: string;
  previousValue: number | null;
}

export interface GlobalMarket {
  totalMarketCapUsd: number;
  marketCapChange24hPct: number;
  btcDominancePct: number;
  ethDominancePct: number;
}

/** Una moneda en la última foto del mercado. */
export interface CoinQuote {
  symbol: string;
  baseAsset: string;
  name: string | null;
  image: string | null;
  rank: number;
  lastPrice: number;
  change24hPct: number;
  quoteVolume24h: number;
  marketCapUsd: number | null;
  closes30: number[];
  /** Últimas 24 horas (acompaña a change24hPct). Vacío en fotos del mercado antiguas. */
  spark24h: number[];
}

/** Una moneda analizada: además del precio, cómo están apostando los futuros. */
export interface AnalyzedCoin extends CoinQuote {
  derivatives: {
    fundingRate: number | null;
    openInterestChange7dPct: number | null;
    longShortRatio: number | null;
  };
}

export interface TraditionalMarket {
  key: string;
  name: string;
  price: number;
  changePct: number;
  asOf: string;
  closes30: number[];
  /** Cierre anterior y precios de la última sesión (acompaña a changePct). */
  intraday: number[];
}

/** Una noticia de los feeds (CoinDesk, Cointelegraph, Decrypt, The Block). */
export interface NewsArticle {
  source: string;
  title: string;
  url: string;
  publishedAt: string;
  summary: string;
  image?: string | null;
}

/**
 * Noticia destacada por el análisis. Las fotos antiguas no traen impacto, tema ni resumen,
 * por eso son opcionales; la foto y la fecha salen del feed original.
 */
export type Headline = Omit<MarketRecap["headlines"][number], "impact" | "category" | "summary"> &
  Partial<Pick<MarketRecap["headlines"][number], "impact" | "category" | "summary">> & {
    image: string | null;
    publishedAt: string | null;
  };

/** Clave para comparar enlaces de noticias sin parámetros de seguimiento (?utm_source=…). */
export function newsKey(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}

function withArticles(recap: MarketRecap | null, articles: NewsArticle[]): Headline[] {
  const byUrl = new Map(articles.map((a) => [newsKey(a.url), a]));
  return (recap?.headlines ?? []).map((h) => {
    const article = byUrl.get(newsKey(h.url));
    return { ...h, image: article?.image ?? null, publishedAt: article?.publishedAt ?? null };
  });
}

/** Quién escribió el análisis: la IA, las reglas simples o una persona (pruebas). */
export type AnalystSource = { kind: "ia"; model: string } | { kind: "reglas" } | { kind: "manual"; name: string };

function analystFrom(models: unknown): AnalystSource {
  const ideas = typeof models === "object" && models !== null ? (models as Record<string, unknown>).ideas : null;
  const value = typeof ideas === "string" ? ideas : "";
  if (value.startsWith("manual:")) return { kind: "manual", name: value.slice("manual:".length) };
  if (value === "" || value.startsWith("reglas")) return { kind: "reglas" };
  return { kind: "ia", model: value };
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Hora de la petición, la misma para todos los componentes que la usen (para "hace 3 horas"). */
export const getRequestTime = cache(() => Date.now());

/** Nombre y preferencias del usuario (una vez por petición). */
export const getAccount = cache(async (userId: string) => {
  const supabase = await createClient();
  const [profile, prefs] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", userId).single(),
    supabase.from("trader_profiles").select("*").eq("user_id", userId).single(),
  ]);
  if (prefs.error) throw new Error(`No se pudieron leer tus preferencias: ${prefs.error.message}`);
  return { displayName: profile.data?.display_name ?? "", prefs: prefs.data };
});

/** Cinta de precios: las monedas más líquidas de la última foto del mercado. */
export const getMarketStrip = cache(async () => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("market_snapshots")
    .select("taken_at, fear_greed, global_market, universe:data->universe")
    .order("taken_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return {
    takenAt: data.taken_at,
    fearGreed: data.fear_greed as FearGreed | null,
    global: data.global_market as GlobalMarket | null,
    tickers: asArray<CoinQuote>(data.universe).slice(0, 12),
  };
});

/** Precios de la última foto del mercado, visibles sin iniciar sesión (portada). */
export const getPublicMarket = cache(async (): Promise<CoinQuote[]> => {
  const supabase = await createClient();
  const { data } = await supabase.rpc("latest_market");
  return (data ?? []).map((row, i) => ({
    symbol: row.symbol,
    baseAsset: row.base_asset,
    name: row.name,
    image: row.image,
    rank: i + 1,
    lastPrice: Number(row.last_price),
    change24hPct: Number(row.change_24h_pct),
    quoteVolume24h: 0,
    marketCapUsd: null,
    closes30: asArray<number>(row.closes_30).map(Number),
    spark24h: asArray<number>(row.spark_24h).map(Number),
  }));
});

/** La última foto del mercado: resumen, noticias, bolsa y monedas. */
export const getMarketOverview = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("market_snapshots")
    .select(
      "id, taken_at, fear_greed, global_market, recap, models, universe:data->universe, assets:data->assets, traditional:data->traditional, articles:data->headlines",
    )
    .order("taken_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el mercado: ${error.message}`);
  if (!data) return null;

  const recap = data.recap as MarketRecap | null;
  return {
    snapshotId: data.id,
    takenAt: data.taken_at,
    fearGreed: data.fear_greed as FearGreed | null,
    global: data.global_market as GlobalMarket | null,
    summary: recap?.summary ?? [],
    regime: recap?.regime ?? null,
    keyEvents: recap?.keyEvents ?? [],
    headlines: withArticles(recap, asArray<NewsArticle>(data.articles)),
    articles: asArray<NewsArticle>(data.articles),
    analyst: analystFrom(data.models),
    universe: asArray<CoinQuote>(data.universe),
    assets: asArray<AnalyzedCoin>(data.assets),
    traditional: asArray<TraditionalMarket>(data.traditional),
  };
});

export type MarketOverview = NonNullable<Awaited<ReturnType<typeof getMarketOverview>>>;

export interface CoinAnalysis {
  symbol: string;
  rank: number;
  technical: AssetAnalysis["technical"];
  fundamental: AssetAnalysis["fundamental"];
}

/** Lo que dice cada análisis sobre cada moneda, y las ideas de los tres modos. */
export async function getDecisions(snapshotId: string) {
  const supabase = await createClient();
  const [analyses, briefings] = await Promise.all([
    supabase.from("asset_analyses").select("symbol, rank, technical, fundamental").eq("snapshot_id", snapshotId).order("rank"),
    supabase
      .from("briefings")
      .select("mode, market_note, ideas(*)")
      .eq("snapshot_id", snapshotId)
      .order("risk_score", { referencedTable: "ideas" }),
  ]);
  if (analyses.error) throw new Error(`No se pudieron leer los análisis: ${analyses.error.message}`);
  if (briefings.error) throw new Error(`No se pudieron leer las ideas: ${briefings.error.message}`);

  const byMode = Object.fromEntries(ANALYSIS_MODES.map((m) => [m, { marketNote: null as string | null, ideas: [] as IdeaRow[] }])) as Record<
    AnalysisMode,
    { marketNote: string | null; ideas: IdeaRow[] }
  >;
  for (const b of briefings.data) byMode[b.mode] = { marketNote: b.market_note, ideas: b.ideas };

  return {
    analyses: analyses.data as unknown as CoinAnalysis[],
    byMode,
  };
}

export async function getMyLeagues() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leagues")
    .select("id, name, owner_id, starting_capital, created_at, league_members(count)")
    .order("created_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer tus ligas: ${error.message}`);
  return data.map((league) => ({
    ...league,
    memberCount: (league.league_members as unknown as Array<{ count: number }>)[0]?.count ?? 0,
  }));
}

export async function getLeague(leagueId: string) {
  const supabase = await createClient();
  const { data: league } = await supabase
    .from("leagues")
    .select("id, name, owner_id, invite_code, starting_capital, created_at")
    .eq("id", leagueId)
    .maybeSingle();
  if (!league) return null;
  const { data: standings, error } = await supabase.rpc("league_standings", { p_league: leagueId });
  if (error) throw new Error(`No se pudo leer el ranking: ${error.message}`);
  return { league, standings: standings ?? [] };
}

/** Una operación (idea) con su contexto: análisis de la moneda, noticias y precios. */
export async function getOperation(ideaId: string) {
  const supabase = await createClient();
  const { data: idea } = await supabase.from("ideas").select("*").eq("id", ideaId).maybeSingle();
  if (!idea) return null;
  const { data: briefing } = await supabase
    .from("briefings")
    .select("mode, market_note, snapshot_id")
    .eq("id", idea.briefing_id)
    .single();
  if (!briefing) return null;

  const [snapshot, analysis, latest] = await Promise.all([
    supabase
      .from("market_snapshots")
      .select("taken_at, recap, universe:data->universe, assets:data->assets, articles:data->headlines")
      .eq("id", briefing.snapshot_id)
      .single(),
    supabase
      .from("asset_analyses")
      .select("technical, fundamental")
      .eq("snapshot_id", briefing.snapshot_id)
      .eq("symbol", idea.symbol)
      .maybeSingle(),
    supabase.from("market_snapshots").select("id").order("taken_at", { ascending: false }).limit(1).single(),
  ]);
  if (snapshot.error) throw new Error(`No se pudo leer la operación: ${snapshot.error.message}`);

  const base = idea.symbol.replace(/USDT$/, "");
  const assets = asArray<AnalyzedCoin & { news?: NewsArticle[] }>(snapshot.data.assets);
  const universe = asArray<CoinQuote>(snapshot.data.universe);
  const coin: (CoinQuote & Partial<AnalyzedCoin>) | undefined =
    assets.find((a) => a.symbol === idea.symbol) ?? universe.find((c) => c.symbol === idea.symbol);
  const articles = asArray<NewsArticle>(snapshot.data.articles);
  const headlines = withArticles(snapshot.data.recap as MarketRecap | null, articles).filter((h) => h.symbols.includes(base));
  const highlighted = new Set(headlines.map((h) => newsKey(h.url)));
  const coinNews = (assets.find((a) => a.symbol === idea.symbol)?.news ?? []).filter((n) => !highlighted.has(newsKey(n.url)));

  return {
    idea,
    mode: briefing.mode,
    marketNote: briefing.market_note,
    snapshotId: briefing.snapshot_id,
    takenAt: snapshot.data.taken_at,
    isLatest: latest.data?.id === briefing.snapshot_id,
    coin: coin ?? null,
    analysis: (analysis.data as Pick<CoinAnalysis, "technical" | "fundamental"> | null) ?? null,
    headlines,
    coinNews,
  };
}

export type Operation = NonNullable<Awaited<ReturnType<typeof getOperation>>>;

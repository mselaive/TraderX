import "server-only";
import { cache } from "react";
import type { AnalysisMode, MarketRecap } from "@tradex/core";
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

export interface TickerItem {
  symbol: string;
  baseAsset: string;
  lastPrice: number;
  change24hPct: number;
}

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
  const universe = (Array.isArray(data.universe) ? data.universe : []) as unknown as TickerItem[];
  return {
    takenAt: data.taken_at,
    fearGreed: data.fear_greed as FearGreed | null,
    global: data.global_market as GlobalMarket | null,
    tickers: universe.slice(0, 10),
  };
});

/** El briefing más reciente para un modo, con sus ideas ordenadas de menor a mayor riesgo. */
export async function getLatestBriefing(mode: AnalysisMode) {
  const supabase = await createClient();
  const { data: snapshot, error } = await supabase
    .from("market_snapshots")
    .select("id, taken_at, fear_greed, global_market, recap")
    .order("taken_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`No se pudo leer el briefing: ${error.message}`);
  if (!snapshot) return null;

  const { data: briefing } = await supabase
    .from("briefings")
    .select("id, market_note")
    .eq("snapshot_id", snapshot.id)
    .eq("mode", mode)
    .maybeSingle();
  const { data: ideas } = briefing
    ? await supabase.from("ideas").select("*").eq("briefing_id", briefing.id).order("risk_score")
    : { data: [] as IdeaRow[] };

  return {
    takenAt: snapshot.taken_at,
    fearGreed: snapshot.fear_greed as FearGreed | null,
    global: snapshot.global_market as GlobalMarket | null,
    recap: snapshot.recap as MarketRecap | null,
    marketNote: briefing?.market_note ?? null,
    ideas: ideas ?? [],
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

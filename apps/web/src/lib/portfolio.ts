import "server-only";
import {
  STRATEGIES,
  activeProtections,
  dailyResults,
  isStrategyId,
  localDay,
  outcomeStats,
  summarizeExcursions,
  tradeExcursion,
  parseProtections,
  portfolioHeats,
  protectionLookbackMs,
  worstHeat,
  type DayResult,
  type ExcursionSummary,
  type OutcomeStats,
  type ProtectionLock,
  type PortfolioHeat,
  type ProtectionSettings,
} from "@tradex/core";
import { syncPortfolios, type SyncSummary } from "@tradex/portfolio";
import type { Database } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type PositionRow = Database["public"]["Tables"]["positions"]["Row"];
export type OrderRow = Database["public"]["Tables"]["orders"]["Row"];

const SYNC_TIMEOUT_MS = 6_000;

/**
 * Ejecuta órdenes pendientes y revisa stop, objetivo y liquidación de estos portafolios.
 * Si Binance no responde a tiempo, la página sigue con los últimos valores guardados.
 */
export async function syncPortfoliosSafely(portfolioIds: string[], minRefreshMs = 30_000): Promise<SyncSummary | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      syncPortfolios(createAdminClient(), { portfolioIds, minRefreshMs }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Binance tardó demasiado")), SYNC_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    console.error("No se pudo revisar el portafolio:", error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface PortfolioSummary {
  id: string;
  leagueId: string | null;
  leagueName: string | null;
  createdAt: string;
  /** Capital inicial (depósitos). */
  initial: number;
  /** Efectivo disponible para abrir posiciones. */
  cash: number;
  marginUsed: number;
  unrealizedPnl: number;
  /** Valor total: efectivo + margen en posiciones + resultado abierto. */
  equity: number;
}

/** Portafolios del usuario (el personal primero), posiciones y la historia del balance. */
export async function getPortfolioOverview(userId: string) {
  const supabase = await createClient();
  const { data: portfolios, error } = await supabase
    .from("portfolios")
    .select("id, league_id, created_at, leagues(name)")
    .eq("user_id", userId)
    .order("created_at");
  if (error) throw new Error(`No se pudo leer tu portafolio: ${error.message}`);
  const ids = portfolios.map((p) => p.id);
  const personal = portfolios.find((p) => p.league_id === null) ?? portfolios[0];
  if (!personal) return null;

  const [ledger, open, closed, pending, history] = await Promise.all([
    // Sumado en la base: leer los movimientos uno por uno choca con el tope de 1000 filas de la API.
    supabase.from("ledger_totals").select("portfolio_id, kind, amount").in("portfolio_id", ids),
    supabase.from("positions").select("*").in("portfolio_id", ids).eq("status", "abierta").order("opened_at", { ascending: false }),
    supabase
      .from("positions")
      .select("*")
      .in("portfolio_id", ids)
      .neq("status", "abierta")
      .order("closed_at", { ascending: false })
      .limit(6),
    supabase.from("orders").select("*").in("portfolio_id", ids).eq("status", "pendiente").order("created_at"),
    supabase
      .from("portfolio_snapshots")
      .select("taken_at, equity")
      .eq("portfolio_id", personal.id)
      .order("taken_at", { ascending: false })
      .limit(400),
  ]);
  for (const result of [ledger, open, closed, pending, history]) {
    if (result.error) throw new Error(`No se pudo leer tu portafolio: ${result.error.message}`);
  }

  const openPositions = open.data ?? [];
  const summaries: PortfolioSummary[] = portfolios.map((p) => {
    const entries = (ledger.data ?? []).filter((l) => l.portfolio_id === p.id);
    const cash = entries.reduce((sum, l) => sum + Number(l.amount), 0);
    const initial = entries.filter((l) => l.kind === "deposito").reduce((sum, l) => sum + Number(l.amount), 0);
    const mine = openPositions.filter((pos) => pos.portfolio_id === p.id);
    const marginUsed = mine.reduce((sum, pos) => sum + Number(pos.margin), 0);
    const unrealizedPnl = mine.reduce((sum, pos) => sum + Number(pos.unrealized_pnl), 0);
    return {
      id: p.id,
      leagueId: p.league_id,
      leagueName: (p.leagues as { name: string } | null)?.name ?? null,
      createdAt: p.created_at,
      initial,
      cash,
      marginUsed,
      unrealizedPnl,
      equity: cash + marginUsed + unrealizedPnl,
    };
  });
  const personalSummary = summaries.find((s) => s.id === personal.id)!;

  // La historia arranca con el capital inicial y termina con el valor de ahora.
  const points = [
    { t: personal.created_at, equity: personalSummary.initial },
    ...(history.data ?? []).reverse().map((h) => ({ t: h.taken_at, equity: Number(h.equity) })),
    { t: new Date().toISOString(), equity: personalSummary.equity },
  ];

  return {
    personal: personalSummary,
    leagues: summaries.filter((s) => s.id !== personal.id),
    portfolioIds: ids,
    open: openPositions,
    closed: closed.data ?? [],
    pending: pending.data ?? [],
    history: points,
  };
}

export type PortfolioOverview = NonNullable<Awaited<ReturnType<typeof getPortfolioOverview>>>;

const DAY_MS = 86_400_000;

/**
 * Resultado de cada uno de los últimos días del portafolio personal (el mismo cálculo que /semana
 * en Telegram): cuánto cambió su valor cada día local y qué operaciones se cerraron.
 */
export async function getDailyResults(
  personal: Pick<PortfolioSummary, "id" | "initial" | "equity">,
  timeZone: string,
  days = 14,
): Promise<DayResult[]> {
  const supabase = await createClient();
  const now = Date.now();
  // Un día más de historia: el cierre del día anterior es el punto de partida.
  const since = new Date(now - (days + 1) * DAY_MS).toISOString();
  const [ends, closed, before] = await Promise.all([
    supabase.rpc("daily_equity", { p_portfolio: personal.id, p_time_zone: timeZone, p_since: since }),
    supabase.from("positions").select("closed_at, realized_pnl").eq("portfolio_id", personal.id).neq("status", "abierta").gte("closed_at", since),
    // El último valor conocido antes de la ventana, por si faltan fotos justo antes (el bot estuvo apagado).
    supabase.from("portfolio_snapshots").select("equity").eq("portfolio_id", personal.id).lt("taken_at", since).order("taken_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (ends.error || closed.error) {
    console.error("No se pudo leer el resultado de cada día:", (ends.error ?? closed.error)?.message);
    return [];
  }
  return dailyResults({
    today: localDay(now, timeZone),
    days,
    endOfDay: (ends.data ?? []).map((r) => ({ day: r.day, equity: Number(r.equity) })),
    trades: (closed.data ?? []).flatMap((r) => (r.closed_at ? [{ day: localDay(new Date(r.closed_at).getTime(), timeZone), pnl: Number(r.realized_pnl ?? 0) }] : [])),
    baseline: before.data ? Number(before.data.equity) : null,
    initial: personal.initial,
    current: personal.equity,
  });
}

export interface LeagueMemberStats {
  trades: number;
  winRatePct: number | null;
  profitFactor: number | null;
  maxDrawdownPct: number;
}

/**
 * Estadísticas de cada jugador de una liga (con su portafolio de la liga). Los compañeros
 * pueden ver las posiciones de la liga, así que se leen con la sesión del usuario.
 */
export async function getLeagueStats(leagueId: string): Promise<Map<string, LeagueMemberStats>> {
  const supabase = await createClient();
  const { data: portfolios } = await supabase.from("portfolios").select("id, user_id").eq("league_id", leagueId);
  const ids = (portfolios ?? []).map((p) => p.id);
  const result = new Map<string, LeagueMemberStats>();
  if (ids.length === 0) return result;
  // La base entrega hasta 1.000 filas por consulta: las operaciones, las más nuevas (y se dan vuelta
  // para las rachas), y la peor caída se calcula en la base con todas las fotos del balance.
  const [closed, drawdowns] = await Promise.all([
    supabase.from("positions").select("portfolio_id, realized_pnl").in("portfolio_id", ids).neq("status", "abierta").order("closed_at", { ascending: false }).limit(1000),
    Promise.all(ids.map((id) => supabase.rpc("portfolio_max_drawdown", { p_portfolio: id }))),
  ]);
  const closedRows = [...(closed.data ?? [])].reverse();
  (portfolios ?? []).forEach((portfolio, i) => {
    const stats = outcomeStats(closedRows.filter((p) => p.portfolio_id === portfolio.id).map((p) => ({ value: Number(p.realized_pnl ?? 0) })));
    result.set(portfolio.user_id, {
      trades: stats.trades,
      winRatePct: stats.winRatePct,
      profitFactor: stats.profitFactor,
      maxDrawdownPct: Number(drawdowns[i]?.data ?? 0),
    });
  });
  return result;
}

/** El portafolio personal del usuario (el que no es de una liga). */
export async function getPersonalPortfolioId(userId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("portfolios").select("id").eq("user_id", userId).is("league_id", null).maybeSingle();
  return data?.id ?? null;
}

/** Ids de los portafolios del usuario, para sincronizarlos antes de mostrarlos. */
export async function getMyPortfolioIds(userId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("portfolios").select("id").eq("user_id", userId);
  return (data ?? []).map((p) => p.id);
}

/** Medianoche de hoy en la zona horaria del usuario, como instante UTC. */
export function startOfToday(timeZone: string, now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const localAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  const offset = localAsUtc - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day")) - offset);
}

export interface ProtectionStatus {
  settings: ProtectionSettings;
  locks: ProtectionLock[];
  /** El riesgo abierto de cada portafolio (cada uno es una cuenta aparte), con sus órdenes que esperan. */
  heats: PortfolioHeat[];
}

/**
 * Frenos de seguridad del jugador y las pausas activas ahora. Mira las operaciones cerradas de
 * todos sus portafolios (el comportamiento es de la persona, no de un portafolio).
 */
export async function getProtectionStatus(userId: string, raw: unknown): Promise<ProtectionStatus> {
  const settings = parseProtections(raw);
  if (!settings.enabled) return { settings, locks: [], heats: [] };
  const supabase = await createClient();
  const { data: portfolios, error } = await supabase.from("portfolios").select("id, league_id, leagues(name)").eq("user_id", userId);
  if (error) throw new Error(`No se pudieron revisar tus frenos de seguridad: ${error.message}`);
  const ids = portfolios.map((p) => p.id);
  if (ids.length === 0) return { settings, locks: [], heats: [] };
  // Todo lo cerrado que todavía puede activar una pausa (una racha larga puede venir de hace días).
  const since = new Date(Date.now() - protectionLookbackMs(settings)).toISOString();
  const [closed, ledger, open, waiting] = await Promise.all([
    supabase
      .from("positions")
      .select("symbol, closed_at, close_reason, realized_pnl")
      .in("portfolio_id", ids)
      .neq("status", "abierta")
      .gte("closed_at", since),
    supabase.from("ledger_totals").select("portfolio_id, amount").in("portfolio_id", ids),
    supabase
      .from("positions")
      .select("portfolio_id, direction, entry_price, last_price, stop, quantity, margin, unrealized_pnl")
      .in("portfolio_id", ids)
      .eq("status", "abierta"),
    supabase
      .from("orders")
      .select("portfolio_id, direction, margin, leverage, stop, limit_price")
      .in("portfolio_id", ids)
      .eq("status", "pendiente")
      .eq("kind", "abrir"),
  ]);
  // Si no se pueden revisar, mejor avisar que dejar pasar todo como si no hubiera pausas.
  for (const result of [closed, ledger, open, waiting]) {
    if (result.error) throw new Error(`No se pudieron revisar tus frenos de seguridad: ${result.error.message}`);
  }
  const cash = new Map<string, number>();
  for (const l of ledger.data ?? []) cash.set(String(l.portfolio_id), (cash.get(String(l.portfolio_id)) ?? 0) + Number(l.amount));
  const heats = portfolioHeats(
    portfolios.map((p) => ({
      id: p.id,
      where: p.league_id ? `la liga ${(p.leagues as { name: string } | null)?.name ?? ""}`.trim() : "tu portafolio personal",
    })),
    cash,
    open.data ?? [],
    waiting.data ?? [],
  );
  const equityNow = heats.reduce((sum, heat) => sum + heat.equity, 0);
  const trades = (closed.data ?? [])
    .filter((p) => p.closed_at)
    .map((p) => ({ symbol: p.symbol, closedAt: new Date(p.closed_at!).getTime(), reason: p.close_reason, pnl: Number(p.realized_pnl ?? 0) }));
  const openPositions = (open.data ?? []).length + (waiting.data ?? []).length;
  return { settings, locks: activeProtections(trades, Date.now(), settings, equityNow, openPositions, worstHeat(heats)), heats };
}

export interface TraderStats {
  /** Resultado de cada operación cerrada en US$. */
  money: OutcomeStats;
  /** Resultado de cada operación en % del margen que puso. */
  pct: OutcomeStats;
  /** Caída máxima del portafolio personal (en %). */
  maxDrawdownPct: number;
  /** Resultados según de dónde salió la idea: cada estrategia, el análisis o sin idea. */
  bySource: Array<{ key: string; label: string; stats: OutcomeStats }>;
  /** Resultados en cada moneda (como /performance de freqtrade), de la que más ganó a la que más perdió. */
  bySymbol: Array<{ symbol: string; stats: OutcomeStats }>;
  /** Cuánto llegaron a ganar y a perder antes de cerrarse (MFE y MAE), de las que tienen los extremos anotados. */
  excursions: ExcursionSummary | null;
  funding: number;
  fees: number;
}

const sourceLabel = (key: string) => (isStrategyId(key) ? STRATEGIES[key].name : "Ideas del análisis");

/** Estadísticas de trader de un conjunto de portafolios: acierto, factor de ganancia, rachas y caída. */
export async function getTraderStats(portfolioIds: string[], equityPortfolioId: string | null): Promise<TraderStats | null> {
  if (portfolioIds.length === 0) return null;
  const supabase = await createClient();
  const [closed, drawdown] = await Promise.all([
    // Las más nuevas (la base entrega hasta 1.000 filas); se dan vuelta para las rachas.
    supabase
      .from("positions")
      .select(
        "symbol, direction, entry_price, initial_stop, close_price, max_price, min_price, partial_price, realized_pnl, margin, margin_released, close_reason, opened_at, closed_at, funding, fees, ideas(strategy)",
      )
      .in("portfolio_id", portfolioIds)
      .neq("status", "abierta")
      .order("closed_at", { ascending: false })
      .limit(1000),
    // La peor caída se calcula en la base con todas las fotos del balance.
    equityPortfolioId ? supabase.rpc("portfolio_max_drawdown", { p_portfolio: equityPortfolioId }) : Promise.resolve({ data: 0, error: null }),
  ]);
  if (closed.error) throw new Error(`No se pudo leer tu historial: ${closed.error.message}`);
  const rows = [...(closed.data ?? [])].reverse();
  const hours = (p: (typeof rows)[number]) =>
    p.closed_at ? (new Date(p.closed_at).getTime() - new Date(p.opened_at).getTime()) / 3_600_000 : null;
  const money = outcomeStats(rows.map((p) => ({ value: Number(p.realized_pnl ?? 0), reason: p.close_reason, bars: hours(p) })));
  // En % de lo que se puso: si hubo toma parcial, el margen de ahora es sólo el del resto.
  const pct = outcomeStats(
    rows.map((p) => ({
      value: (Number(p.realized_pnl ?? 0) / Math.max(1, Number(p.margin) + Number(p.margin_released ?? 0))) * 100,
      reason: p.close_reason,
      bars: hours(p),
    })),
  );
  const groups = new Map<string, number[]>();
  const symbols = new Map<string, number[]>();
  for (const p of rows) {
    const strategy = (p.ideas as { strategy: string | null } | null)?.strategy ?? null;
    const key = strategy ?? "analisis";
    groups.set(key, [...(groups.get(key) ?? []), Number(p.realized_pnl ?? 0)]);
    symbols.set(p.symbol, [...(symbols.get(p.symbol) ?? []), Number(p.realized_pnl ?? 0)]);
  }
  return {
    money,
    pct,
    maxDrawdownPct: Number(drawdown.data ?? 0),
    bySource: [...groups.entries()].map(([key, values]) => ({
      key,
      label: sourceLabel(key),
      stats: outcomeStats(values.map((value) => ({ value }))),
    })),
    bySymbol: [...symbols.entries()]
      .map(([symbol, values]) => ({ symbol, stats: outcomeStats(values.map((value) => ({ value }))) }))
      .sort((a, b) => b.stats.total - a.stats.total),
    excursions: summarizeExcursions(
      rows.flatMap((p) => {
        const excursion = tradeExcursion({
          direction: p.direction,
          entry: Number(p.entry_price),
          initialStop: p.initial_stop === null ? null : Number(p.initial_stop),
          exit: Number(p.close_price),
          maxPrice: p.max_price === null ? null : Number(p.max_price),
          minPrice: p.min_price === null ? null : Number(p.min_price),
          partial: partialOf(p),
        });
        return excursion && p.close_price !== null ? [excursion] : [];
      }),
    ),
    funding: rows.reduce((sum, p) => sum + Number(p.funding ?? 0), 0),
    fees: rows.reduce((sum, p) => sum + Number(p.fees ?? 0), 0),
  };
}

/** La toma parcial de una posición cerrada: su precio y qué parte cerró (el margen devuelto sobre el original). */
function partialOf(p: { partial_price: number | null; margin: number; margin_released: number | null }): { price: number; fraction: number } | null {
  const released = Number(p.margin_released ?? 0);
  const original = Number(p.margin) + released;
  return p.partial_price === null || !(released > 0) || !(original > 0) ? null : { price: Number(p.partial_price), fraction: released / original };
}

/**
 * Órdenes límite y stop del usuario: las que esperan su precio y las de hoy que no se ejecutaron
 * (vencidas o canceladas), la más nueva primero.
 */
export async function getLimitOrders(userId: string, timeZone: string): Promise<OrderRow[]> {
  const supabase = await createClient();
  const { data: portfolios } = await supabase.from("portfolios").select("id").eq("user_id", userId);
  const ids = (portfolios ?? []).map((p) => p.id);
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from("orders")
    .select("*")
    .in("portfolio_id", ids)
    .in("order_type", ["limite", "stop"])
    .or(`status.eq.pendiente,and(status.in.(vencida,cancelada),created_at.gte.${startOfToday(timeZone).toISOString()})`)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer tus órdenes: ${error.message}`);
  return data;
}

/** Posiciones que el usuario abrió hoy (abiertas o ya cerradas), la más nueva primero. */
export async function getTodayOperations(userId: string, timeZone: string): Promise<PositionRow[]> {
  const supabase = await createClient();
  const { data: portfolios } = await supabase.from("portfolios").select("id").eq("user_id", userId);
  const ids = (portfolios ?? []).map((p) => p.id);
  if (ids.length === 0) return [];
  const { data, error } = await supabase
    .from("positions")
    .select("*")
    .in("portfolio_id", ids)
    .gte("opened_at", startOfToday(timeZone).toISOString())
    .order("opened_at", { ascending: false });
  if (error) throw new Error(`No se pudieron leer tus operaciones: ${error.message}`);
  return data;
}

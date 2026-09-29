import {
  STRATEGIES,
  activeProtections,
  dailyResults,
  fmt,
  fmtPrice,
  isStrategyId,
  locksFor,
  localDay,
  outcomeStats,
  parseProtections,
  portfolioHeats,
  protectionLookbackMs,
  worstHeat,
  type DayResult,
  type OpenPositionRisk,
  type PendingOrderRisk,
  type PortfolioHeat,
  type ProtectionLock,
  type ProtectionSettings,
} from "@tradex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { outcomeScorecard } from "../pipeline/outcomes";
import { escapeHtml as h, type InlineKeyboard } from "./api";
import type { OutgoingMessage, TelegramProfile } from "./briefing";
import { localClock } from "./schedule";

// Mensajes de los comandos del bot: /resultado, /semana, /liga, /estadisticas, /frenos, /ideas, /ordenes, /cerrar y
// /estrategias.
// Todo sale de la base con la clave secreta, así que cada consulta filtra por el usuario del chat.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const nf = (min: number, max: number) => new Intl.NumberFormat("es", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" });
const usd = (v: number) => `${nf(2, 2).format(v)} US$`;
const signedUsd = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${usd(Math.abs(v))}`;
/** Porcentaje con signo; se redondea antes de poner el signo, para no mostrar "−0,0%". */
const pct = (v: number, d = 2) => {
  const rounded = Number(v.toFixed(d));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${nf(d, d).format(Math.abs(rounded))}%`;
};

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`No se pudo leer ${what}: ${result.error.message}`);
  return result.data;
}

interface PortfolioRow {
  id: string;
  league_id: string | null;
  created_at: string;
  leagues: { name: string } | null;
}

async function portfoliosOf(db: SupabaseClient, userId: string): Promise<PortfolioRow[]> {
  return check(
    await db.from("portfolios").select("id, league_id, created_at, leagues(name)").eq("user_id", userId).order("created_at"),
    "los portafolios",
  ) as unknown as PortfolioRow[];
}

const portfolioLabel = (p: PortfolioRow) => (p.league_id ? `Liga ${p.leagues?.name ?? ""}`.trim() : "Personal");

/** Valor total de un portafolio ahora: efectivo + margen + resultado abierto. */
async function equityNow(db: SupabaseClient, portfolioId: string): Promise<{ equity: number; initial: number; open: number }> {
  const [ledger, open] = await Promise.all([
    db.from("ledger_totals").select("kind, amount").eq("portfolio_id", portfolioId),
    db.from("positions").select("margin, unrealized_pnl").eq("portfolio_id", portfolioId).eq("status", "abierta"),
  ]);
  const entries = check(ledger, "el saldo") as Array<{ kind: string; amount: number }>;
  const positions = check(open, "las posiciones") as Array<{ margin: number; unrealized_pnl: number }>;
  const cash = entries.reduce((s, e) => s + Number(e.amount), 0);
  return {
    equity: cash + positions.reduce((s, p) => s + Number(p.margin) + Number(p.unrealized_pnl), 0),
    initial: entries.filter((e) => e.kind === "deposito").reduce((s, e) => s + Number(e.amount), 0),
    open: positions.length,
  };
}

/** El valor del portafolio en un momento pasado (la última foto del balance antes de ese momento). */
async function equityAt(db: SupabaseClient, portfolioId: string, time: number, fallback: number): Promise<number> {
  const { data } = await db
    .from("portfolio_snapshots")
    .select("equity")
    .eq("portfolio_id", portfolioId)
    .lte("taken_at", new Date(time).toISOString())
    .order("taken_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? Number((data as { equity: number }).equity) : fallback;
}

/** /resultado: cómo va el portafolio personal hoy, en la semana y en el mes, y las ligas. */
export async function buildResult(db: SupabaseClient, profile: TelegramProfile): Promise<OutgoingMessage[]> {
  const portfolios = await portfoliosOf(db, profile.user_id);
  const personal = portfolios.find((p) => p.league_id === null) ?? portfolios[0];
  if (!personal) return [{ html: "Todavía no tienes un portafolio." }];
  const now = Date.now();
  const midnight = localClock(profile.timezone, new Date(now)).midnight.getTime();
  const current = await equityNow(db, personal.id);
  const created = new Date(personal.created_at).getTime();
  const periods: Array<[string, number]> = [
    ["Hoy", midnight],
    ["7 días", now - 7 * DAY],
    ["30 días", now - 30 * DAY],
  ];
  const lines = [
    "<b>📈 Tu resultado</b> · portafolio personal",
    `Valor total <b>${usd(current.equity)}</b> (${signedUsd(current.equity - current.initial)} desde el inicio)`,
    "",
  ];
  for (const [label, time] of periods) {
    const before = time <= created ? current.initial : await equityAt(db, personal.id, time, current.initial);
    const change = current.equity - before;
    lines.push(`${label}: <b>${signedUsd(change)}</b> (${pct(before > 0 ? (change / before) * 100 : 0)})`);
  }
  const pending = check(
    await db
      .from("orders")
      .select("id")
      .in(
        "portfolio_id",
        portfolios.map((p) => p.id),
      )
      .eq("status", "pendiente")
      .in("order_type", ["limite", "stop"]),
    "las órdenes",
  ) as Array<{ id: string }>;
  lines.push("", `Posiciones abiertas: ${current.open}${pending.length > 0 ? ` · órdenes esperando su precio: ${pending.length}` : ""}`);
  for (const league of portfolios.filter((p) => p.league_id !== null)) {
    const value = await equityNow(db, league.id);
    lines.push(`${h(portfolioLabel(league))}: ${usd(value.equity)} (${signedUsd(value.equity - value.initial)})`);
  }
  lines.push("", "Tus operaciones con gráfico: /operaciones · Tus números como trader: /estadisticas");
  return [{ html: lines.join("\n") }];
}

/**
 * Los frenos de seguridad del jugador y las pausas activas ahora (lo mismo que ve en la web):
 * miran las operaciones cerradas de todos sus portafolios, como las "protections" de freqtrade.
 */
export async function protectionStatus(
  db: SupabaseClient,
  userId: string,
): Promise<{ settings: ProtectionSettings; locks: ProtectionLock[]; openPositions: number; heats: Array<PortfolioHeat & { label: string }> }> {
  // Si no se pueden leer sus frenos, mejor avisar el error que describir los de por defecto.
  const prefs = check(await db.from("trader_profiles").select("protections").eq("user_id", userId).maybeSingle(), "tus frenos") as {
    protections: unknown;
  } | null;
  const settings = parseProtections(prefs?.protections);
  if (!settings.enabled) return { settings, locks: [], openPositions: 0, heats: [] };
  const portfolios = await portfoliosOf(db, userId);
  const ids = portfolios.map((p) => p.id);
  if (ids.length === 0) return { settings, locks: [], openPositions: 0, heats: [] };
  // Todo lo cerrado que todavía puede activar una pausa (una racha larga puede venir de hace días).
  const since = new Date(Date.now() - protectionLookbackMs(settings)).toISOString();
  const [closed, ledger, open, waiting] = await Promise.all([
    db.from("positions").select("symbol, closed_at, close_reason, realized_pnl").in("portfolio_id", ids).neq("status", "abierta").gte("closed_at", since),
    db.from("ledger_totals").select("portfolio_id, amount").in("portfolio_id", ids),
    db
      .from("positions")
      .select("portfolio_id, direction, entry_price, last_price, stop, quantity, margin, unrealized_pnl")
      .in("portfolio_id", ids)
      .eq("status", "abierta"),
    db.from("orders").select("portfolio_id, direction, margin, leverage, stop, limit_price").in("portfolio_id", ids).eq("status", "pendiente").eq("kind", "abrir"),
  ]);
  const trades = (check(closed, "tus operaciones cerradas") as Array<{ symbol: string; closed_at: string | null; close_reason: string | null; realized_pnl: number | null }>)
    .filter((p) => p.closed_at)
    .map((p) => ({ symbol: p.symbol, closedAt: new Date(p.closed_at!).getTime(), reason: p.close_reason, pnl: Number(p.realized_pnl ?? 0) }));
  const positions = check(open, "las posiciones") as OpenPositionRisk[];
  const orders = check(waiting, "tus órdenes") as PendingOrderRisk[];
  const cash = new Map<string, number>();
  for (const l of check(ledger, "el saldo") as Array<{ portfolio_id: string; amount: number }>) {
    cash.set(l.portfolio_id, (cash.get(l.portfolio_id) ?? 0) + Number(l.amount));
  }
  // Riesgo abierto de cada portafolio (cada uno es una cuenta aparte), con sus órdenes que esperan.
  const labels = new Map(portfolios.map((p) => [p.id, portfolioLabel(p)]));
  const heats = portfolioHeats(
    portfolios.map((p) => ({ id: p.id, where: p.league_id ? `la liga ${p.leagues?.name ?? ""}`.trim() : "tu portafolio personal" })),
    cash,
    positions,
    orders,
  ).map((heat) => ({ ...heat, label: labels.get(heat.portfolioId) ?? "" }));
  const equity = heats.reduce((sum, heat) => sum + heat.equity, 0);
  // Abiertas contando las órdenes que esperan su precio (como el máximo de abiertas).
  const openPositions = positions.length + orders.length;
  return { settings, locks: activeProtections(trades, Date.now(), settings, equity, openPositions, worstHeat(heats)), openPositions, heats };
}

/** Una pausa en una línea corta: "🧯 Pausa por racha de stops hasta el mié 10:00". */
export function lockLine(lock: ProtectionLock, timeZone: string): string {
  if (lock.until === null) return `🧯 ${h(lock.title)}: ${h(lock.untilText ?? "mientras siga activo")}`;
  // Con el número del día: una pausa puede durar hasta una semana.
  const until = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(lock.until));
  return `🧯 ${h(lock.title)} hasta el ${h(until)}`;
}

/**
 * Las pausas que conviene contar en el aviso de un cierre: las generales y las de esa moneda. El
 * máximo de abiertas y el de riesgo abierto no: un cierre nunca los activa (al contrario, los libera).
 */
export async function locksForAlert(db: SupabaseClient, userId: string, symbol: string): Promise<ProtectionLock[]> {
  const { locks } = await protectionStatus(db, userId);
  return locksFor(symbol, locks)
    .filter((lock) => lock.kind !== "maximo_abiertas" && lock.kind !== "riesgo_abierto")
    .slice(0, 2);
}

/** /frenos: las pausas activas ahora y cómo están configurados (como /locks de freqtrade). */
export async function buildLocks(db: SupabaseClient, profile: TelegramProfile, siteUrl: string): Promise<OutgoingMessage[]> {
  const { settings, locks, openPositions, heats } = await protectionStatus(db, profile.user_id);
  const link = `<a href="${h(siteUrl)}/panel/preferencias#frenos">Preferencias → Frenos</a>`;
  if (!settings.enabled) return [{ html: `🧯 Tus frenos de seguridad están apagados. Se encienden en ${link}.` }];
  const lines = [`<b>🧯 Tus frenos de seguridad</b> · ${settings.mode === "bloquear" ? "bloquean las operaciones nuevas" : "sólo te avisan"}`, ""];
  if (locks.length === 0) {
    lines.push("No hay pausas activas: puedes operar.");
  } else {
    for (const lock of locks) lines.push(lockLine(lock, profile.timezone), `<i>${h(lock.detail)}</i>`);
  }
  lines.push(
    "",
    "<b>Cómo están configurados</b>",
    `• Racha de stops: ${settings.stopStreak} en ${settings.stopWindowHours} horas`,
    `• Caída máxima: ${settings.maxDrawdownPct}% en ${settings.drawdownWindowDays} días`,
    settings.cooldownHours > 0 ? `• Enfriamiento: ${settings.cooldownHours} horas antes de volver a una moneda` : "• Enfriamiento: apagado",
    settings.losingTradesPerCoin > 0
      ? `• Moneda perdedora: ${settings.losingTradesPerCoin} operaciones en ${settings.drawdownWindowDays} días que suman pérdida`
      : "• Moneda perdedora: apagado",
    `• Cada pausa dura ${settings.pauseHours} horas`,
    settings.maxOpenPositions > 0
      ? `• Máximo: ${settings.maxOpenPositions} ${settings.maxOpenPositions === 1 ? "operación abierta" : "operaciones abiertas"} a la vez; ahora tienes ${openPositions} (con las órdenes que esperan)`
      : `• Máximo de operaciones abiertas: sin límite; ahora tienes ${openPositions}`,
    settings.maxOpenRiskPct > 0
      ? `• Riesgo abierto: si todo tocara el stop, no perder más del ${settings.maxOpenRiskPct}% de cada portafolio; ahora ${
          heats
            .filter((heat) => heat.equity > 0)
            .map((heat) => `${h(heat.label)} ${fmt(heat.pct)}%`)
            .join(" · ") || "0%"
        }`
      : "• Riesgo abierto: sin límite",
    "",
    `Se cambian en ${link}.`,
  );
  return [{ html: lines.join("\n") }];
}

const WEEK_DAYS = 7;
const weekdayFormat = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", timeZone: "UTC" });

/** "2026-09-29" → "mar 29" (el día ya es local: se formatea sin volver a convertir la hora). */
function dayLabel(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return weekdayFormat.format(Date.UTC(y, m - 1, d)).replace(".", "");
}

/** El resultado de cada uno de los últimos días del portafolio personal (null si no tiene portafolio). */
export async function recentDays(db: SupabaseClient, profile: TelegramProfile, days = WEEK_DAYS): Promise<DayResult[] | null> {
  const portfolios = await portfoliosOf(db, profile.user_id);
  const personal = portfolios.find((p) => p.league_id === null) ?? portfolios[0];
  if (!personal) return null;
  const now = Date.now();
  // Un día más de historia: el cierre del día anterior es el punto de partida.
  const since = new Date(now - (days + 1) * DAY).toISOString();
  const [current, ends, closed, before] = await Promise.all([
    equityNow(db, personal.id),
    db.rpc("daily_equity", { p_portfolio: personal.id, p_time_zone: profile.timezone, p_since: since }),
    db.from("positions").select("closed_at, realized_pnl").eq("portfolio_id", personal.id).neq("status", "abierta").gte("closed_at", since),
    // El último valor conocido antes de la ventana, por si faltan fotos justo antes (el bot estuvo apagado).
    db.from("portfolio_snapshots").select("equity").eq("portfolio_id", personal.id).lt("taken_at", since).order("taken_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return dailyResults({
    today: localDay(now, profile.timezone),
    days,
    endOfDay: (check(ends, "el balance de cada día") as Array<{ day: string; equity: number }>).map((r) => ({ day: r.day, equity: Number(r.equity) })),
    trades: (check(closed, "las operaciones cerradas") as Array<{ closed_at: string; realized_pnl: number | null }>).map((r) => ({
      day: localDay(new Date(r.closed_at).getTime(), profile.timezone),
      pnl: Number(r.realized_pnl ?? 0),
    })),
    baseline: before.data ? Number((before.data as { equity: number }).equity) : null,
    initial: current.initial,
    current: current.equity,
  });
}

/** "Ayer +12,30 US$ (+0,12%) · 7 días −5,10 US$": para el encabezado de tus operaciones. */
export function recentLine(days: readonly DayResult[]): string | null {
  if (days.length < 2) return null;
  const yesterday = days.at(-2)!;
  const week = days.at(-1)!.end - days[0]!.start;
  return `Ayer ${signedUsd(yesterday.change)} (${pct(yesterday.changePct)}) · ${days.length} días ${signedUsd(week)} · día por día: /semana`;
}

/** /semana: el resultado de cada uno de los últimos 7 días, como /daily de freqtrade. */
export async function buildWeek(db: SupabaseClient, profile: TelegramProfile): Promise<OutgoingMessage[]> {
  const days = await recentDays(db, profile);
  if (!days) return [{ html: "Todavía no tienes un portafolio." }];

  const rows = days.map((d, i) => {
    const dot = Math.abs(d.change) < 0.005 ? "⚪" : d.change > 0 ? "🟢" : "🔴";
    const label = i === days.length - 1 ? "hoy" : dayLabel(d.day);
    const closedText = d.closed === 0 ? "" : ` · ${d.closed} ${d.closed === 1 ? "cerrada" : "cerradas"}`;
    return `${dot} ${label.padEnd(6)} ${signedUsd(d.change).padStart(12)} ${pct(d.changePct).padStart(7)}${closedText}`;
  });
  const start = days[0]!.start;
  const total = days.at(-1)!.end - start;
  const closedCount = days.reduce((s, d) => s + d.closed, 0);
  const wins = days.reduce((s, d) => s + d.wins, 0);
  const moving = days.filter((d) => Math.abs(d.change) >= 0.005);
  const lines = [
    "<b>📅 Tu semana, día por día</b> · portafolio personal",
    "Cuánto cambió el valor de tu portafolio cada día, con lo abierto incluido.",
    "",
    `<pre>${h(rows.join("\n"))}</pre>`,
    `Semana: <b>${signedUsd(total)}</b> (${pct(start > 0 ? (total / start) * 100 : 0)})${
      closedCount > 0 ? ` · ${closedCount} ${closedCount === 1 ? "operación cerrada" : "operaciones cerradas"}, ${wins} ${wins === 1 ? "ganada" : "ganadas"}` : ""
    }`,
  ];
  if (moving.length > 1) {
    const best = moving.reduce((a, b) => (b.change > a.change ? b : a));
    const worst = moving.reduce((a, b) => (b.change < a.change ? b : a));
    const name = (day: string) => (day === days.at(-1)!.day ? "hoy" : dayLabel(day));
    if (best.change > 0) lines.push(`Mejor día: ${name(best.day)} (${signedUsd(best.change)})`);
    if (worst.change < 0) lines.push(`Peor día: ${name(worst.day)} (${signedUsd(worst.change)})`);
  }
  lines.push("", "Hoy, 7 y 30 días de un vistazo: /resultado");
  return [{ html: lines.join("\n") }];
}

const SOURCE_NAME: Record<string, string> = { ia: "🤖 IA", manual: "✍️ Análisis escrito a mano", reglas: "📏 Reglas simples" };

/** /ideas: cómo les fue a las ideas publicadas, según de dónde salieron (evaluadas con el precio real). */
export async function buildIdeaScores(db: SupabaseClient, days = 45): Promise<OutgoingMessage[]> {
  const scores = await outcomeScorecard(db, days);
  if (scores.length === 0) return [{ html: "Todavía no hay ideas evaluadas. El bot las revisa cada hora con el precio real." }];
  const lines = [`<b>🎯 Cómo les fue a las ideas publicadas</b> · últimos ${days} días, sin apalancamiento`, ""];
  for (const s of scores) {
    const name = isStrategyId(s.source) ? `🧪 ${STRATEGIES[s.source].name}` : (SOURCE_NAME[s.source] ?? s.source);
    const result =
      s.closed > 0
        ? `${s.closed} ${s.closed === 1 ? "terminada" : "terminadas"}, ${fmt(s.winRatePct ?? 0, 0)}% de acierto, ${pct(s.avgResultPct ?? 0, 1)} en promedio`
        : "ninguna terminada todavía";
    lines.push(`<b>${h(name)}</b>: ${s.ideas} ${s.ideas === 1 ? "idea" : "ideas"} · ${s.entered} entraron · ${result}`);
  }
  if (scores.reduce((sum, s) => sum + s.closed, 0) < 20) {
    lines.push("", "<i>Todavía son pocas: con tan pocas ideas terminadas, una sola buena o mala cambia todo.</i>");
  }
  return [{ html: lines.join("\n") }];
}

const MEDALS = ["🥇", "🥈", "🥉"];

/** /liga: el ranking de cada liga del jugador, con cuánto va cada uno hoy (lo mismo que la web, por saldo). */
export async function buildLeagues(db: SupabaseClient, profile: TelegramProfile, siteUrl: string): Promise<OutgoingMessage[]> {
  const memberships = check(
    await db.from("league_members").select("league_id, leagues(name, starting_capital)").eq("user_id", profile.user_id),
    "tus ligas",
  ) as unknown as Array<{ league_id: string; leagues: { name: string; starting_capital: number } | null }>;
  if (memberships.length === 0) {
    return [{ html: `No estás en ninguna liga. Crea una o únete con un código en <a href="${h(siteUrl)}/panel/ligas">Ligas</a>.` }];
  }
  const midnight = localClock(profile.timezone, new Date()).midnight.getTime();
  const messages: OutgoingMessage[] = [];
  for (const membership of memberships) {
    const [members, portfolios] = await Promise.all([
      db.from("league_members").select("user_id, profiles(display_name)").eq("league_id", membership.league_id),
      db.from("portfolios").select("id, user_id, created_at").eq("league_id", membership.league_id),
    ]);
    const names = new Map(
      (check(members, "los jugadores") as unknown as Array<{ user_id: string; profiles: { display_name: string } | null }>).map((m) => [
        m.user_id,
        m.profiles?.display_name || "Jugador",
      ]),
    );
    const rows = await Promise.all(
      (check(portfolios, "los portafolios de la liga") as Array<{ id: string; user_id: string; created_at: string }>).map(async (p) => {
        const value = await equityNow(db, p.id);
        const start = new Date(p.created_at).getTime() >= midnight ? value.initial : await equityAt(db, p.id, midnight, value.initial);
        return { userId: p.user_id, name: names.get(p.user_id) ?? "Jugador", ...value, today: value.equity - start, todayBase: start };
      }),
    );
    rows.sort((a, b) => b.equity - a.equity);
    const lines = [`🏆 <b>Liga ${h(membership.leagues?.name ?? "")}</b> · ${rows.length} ${rows.length === 1 ? "jugador" : "jugadores"}`];
    rows.forEach((r, i) => {
      const total = r.initial > 0 ? ((r.equity - r.initial) / r.initial) * 100 : 0;
      const today = r.todayBase > 0 ? (r.today / r.todayBase) * 100 : 0;
      lines.push(
        `${MEDALS[i] ?? `${i + 1}.`} ${h(r.name)}${r.userId === profile.user_id ? " (tú)" : ""} — ${usd(r.equity)} (${pct(total)}) · hoy ${pct(today)}`,
      );
    });
    lines.push(`Ranking por riesgo y acierto de cada uno: <a href="${h(siteUrl)}/panel/ligas/${membership.league_id}">la liga en la web</a>`);
    messages.push({ html: lines.join("\n") });
  }
  return messages;
}

/** /estadisticas: los mismos números con que se evalúa una estrategia, con las operaciones del jugador. */
export async function buildStats(db: SupabaseClient, profile: TelegramProfile): Promise<OutgoingMessage[]> {
  const portfolios = await portfoliosOf(db, profile.user_id);
  const ids = portfolios.map((p) => p.id);
  if (ids.length === 0) return [{ html: "Todavía no tienes un portafolio." }];
  const personal = portfolios.find((p) => p.league_id === null) ?? portfolios[0]!;
  const [closed, drawdownResult] = await Promise.all([
    // Las más nuevas (la base entrega hasta 1.000 filas); se dan vuelta para las rachas.
    db
      .from("positions")
      .select("symbol, realized_pnl, margin, margin_released, close_reason, ideas(strategy)")
      .in("portfolio_id", ids)
      .neq("status", "abierta")
      .order("closed_at", { ascending: false })
      .limit(1000),
    // La peor caída, en la base y con todas las fotos del balance.
    db.rpc("portfolio_max_drawdown", { p_portfolio: personal.id }),
  ]);
  const rows = [...(check(closed, "tu historial") as unknown as Array<unknown>)].reverse() as Array<{
    symbol: string;
    realized_pnl: number | null;
    margin: number;
    margin_released: number | null;
    close_reason: string | null;
    ideas: { strategy: string | null } | null;
  }>;
  if (rows.length === 0) return [{ html: "Todavía no cierras ninguna operación. Cuando cierres algunas, aquí verás tu acierto, tus rachas y tu peor caída." }];
  const money = outcomeStats(rows.map((r) => ({ value: Number(r.realized_pnl ?? 0), reason: r.close_reason })));
  // En % de lo que se puso: con toma parcial, el margen guardado es sólo el del resto.
  const perMargin = outcomeStats(
    rows.map((r) => ({ value: (Number(r.realized_pnl ?? 0) / Math.max(1, Number(r.margin) + Number(r.margin_released ?? 0))) * 100 })),
  );
  const drawdown = Number(check(drawdownResult, "tu peor caída") ?? 0);
  const lines = [
    "<b>📊 Tus números como trader</b>",
    `Operaciones cerradas: <b>${money.trades}</b> · acierto <b>${fmt(money.winRatePct ?? 0, 0)}%</b>`,
    `Resultado: <b>${signedUsd(money.total)}</b> · promedio ${pct(perMargin.avg ?? 0, 1)} del margen por operación`,
    `Factor de ganancia: <b>${money.profitFactor === null ? "sin pérdidas" : fmt(money.profitFactor, 2)}</b> (sobre 1 vas ganando)`,
    `Peor racha: ${money.maxLossStreak} ${money.maxLossStreak === 1 ? "pérdida" : "pérdidas seguidas"} · peor caída del portafolio: −${fmt(drawdown, 1)}%`,
  ];
  const byReason = Object.entries(money.byReason);
  if (byReason.length > 0) {
    const names: Record<string, string> = {
      stop: "stop",
      stop_movil: "stop movido",
      objetivo: "objetivo",
      objetivo_movil: "objetivo acercado",
      liquidacion: "liquidación",
      tiempo: "plazo",
      manual: "a mano",
    };
    // Con lo que sumó cada salida (qué paga y qué cuesta, como el análisis por salida de freqtrade).
    const sum = (reason: string) => money.byReasonTotal?.[reason];
    lines.push(
      `Cómo cerraron: ${byReason
        .map(([reason, n]) => `${names[reason] ?? reason} ${n}${sum(reason) === undefined ? "" : ` (${signedUsd(sum(reason)!)})`}`)
        .join(" · ")}`,
    );
  }
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const key = r.ideas?.strategy ?? "analisis";
    groups.set(key, [...(groups.get(key) ?? []), Number(r.realized_pnl ?? 0)]);
  }
  if (groups.size > 0) {
    lines.push("", "<b>Según de dónde salió la idea</b>");
    for (const [key, values] of groups) {
      const stats = outcomeStats(values.map((value) => ({ value })));
      const name = isStrategyId(key) ? `🧪 ${STRATEGIES[key].name}` : "🧠 Análisis";
      lines.push(`${name}: ${stats.trades} · ${fmt(stats.winRatePct ?? 0, 0)}% de acierto · ${signedUsd(stats.total)}`);
    }
  }
  // Por moneda, como /performance de freqtrade: las que más ganaron y las que más perdieron.
  const bySymbol = new Map<string, number[]>();
  for (const r of rows) bySymbol.set(r.symbol, [...(bySymbol.get(r.symbol) ?? []), Number(r.realized_pnl ?? 0)]);
  if (bySymbol.size > 1) {
    const coins = [...bySymbol.entries()]
      .map(([symbol, values]) => ({ base: symbol.replace(/USDT$/, ""), stats: outcomeStats(values.map((value) => ({ value }))) }))
      .sort((a, b) => b.stats.total - a.stats.total);
    const shown = coins.length <= 6 ? coins : [...coins.slice(0, 3), ...coins.slice(-3)];
    lines.push("", "<b>Por moneda</b>");
    for (const c of shown) lines.push(`${h(c.base)}: ${signedUsd(c.stats.total)} · ${c.stats.trades} ${c.stats.trades === 1 ? "operación" : "operaciones"}`);
    if (coins.length > 6) lines.push(`<i>Y ${coins.length - 6} monedas más entre medio.</i>`);
  }
  return [{ html: lines.join("\n") }];
}

interface OpenPositionRow {
  id: string;
  portfolio_id: string;
  symbol: string;
  direction: "long" | "short";
  leverage: number;
  entry_price: number;
  last_price: number | null;
  unrealized_pnl: number;
}

/** Las posiciones abiertas del usuario (opcionalmente de una moneda). */
export async function openPositionsOf(db: SupabaseClient, userId: string, base?: string): Promise<Array<OpenPositionRow & { label: string }>> {
  const portfolios = await portfoliosOf(db, userId);
  if (portfolios.length === 0) return [];
  let query = db
    .from("positions")
    .select("id, portfolio_id, symbol, direction, leverage, entry_price, last_price, unrealized_pnl")
    .in(
      "portfolio_id",
      portfolios.map((p) => p.id),
    )
    .eq("status", "abierta")
    .order("opened_at");
  if (base) query = query.eq("symbol", `${base.toUpperCase().replace(/USDT$/, "")}USDT`);
  const rows = check(await query, "las posiciones") as OpenPositionRow[];
  const labels = new Map(portfolios.map((p) => [p.id, portfolioLabel(p)]));
  return rows.map((r) => ({ ...r, label: labels.get(r.portfolio_id) ?? "Personal" }));
}

const positionText = (p: OpenPositionRow & { label: string }) =>
  `${p.symbol.replace(/USDT$/, "")} ${p.direction === "long" ? "Long" : "Short"} ${p.leverage}x · ${p.label} · ${signedUsd(Number(p.unrealized_pnl))}`;

/** /cerrar [moneda]: pide confirmar con botones antes de cerrar (tocar por error no cierra nada). */
export async function buildClosePrompt(db: SupabaseClient, profile: TelegramProfile, base?: string): Promise<{ html: string; keyboard?: InlineKeyboard }> {
  const positions = await openPositionsOf(db, profile.user_id, base);
  if (positions.length === 0) {
    return { html: base ? `No tienes posiciones abiertas en ${h(base.toUpperCase())}.` : "No tienes posiciones abiertas." };
  }
  const keyboard: InlineKeyboard = {
    inline_keyboard: [
      ...positions.slice(0, 8).map((p) => [{ text: `Cerrar ${positionText(p)}`, callback_data: `cerrar:${p.id}` }]),
      [{ text: "No cerrar nada", callback_data: "nada" }],
    ],
  };
  const intro =
    positions.length === 1
      ? `¿Cierro <b>${h(positionText(positions[0]!))}</b> al precio de ahora?`
      : "¿Cuál cierro al precio de ahora?";
  return { html: `${intro}\nEl resultado de arriba es el de la última revisión; puede cambiar un poco al cerrar.`, keyboard };
}

const EVIDENCE_TEXT: Record<string, string> = {
  solida: "probada",
  debil: "probada por poco",
  negativa: "perdió en la prueba",
  insuficiente: "sin datos suficientes",
};

/** /estrategias: cómo le fue a cada estrategia en la prueba con el pasado y sus señales de hoy. */
export async function buildStrategies(db: SupabaseClient): Promise<OutgoingMessage[]> {
  const { data } = await db
    .from("strategy_reports")
    .select("summaries, signals, generated_at, coins")
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return [{ html: "Todavía no hay una prueba de las estrategias. Aparece con el próximo briefing." }];
  const report = data as {
    coins: number;
    summaries: Array<{
      strategy: string;
      evidence: string;
      stats: { trades: number; winRatePct: number | null; avg: number | null };
      sensitivity?: Array<{ avgPct: number | null }>;
      portfolio?: {
        startEquity: number;
        endEquity: number;
        totalReturnPct: number;
        maxDrawdownPct: number;
        range?: { minReturnPct: number; maxReturnPct: number };
      };
    }>;
    signals: Array<{ strategy: string; baseAsset: string; direction: "long" | "short"; accepted: boolean; rejection: string | null }>;
  };
  const lines = [`<b>🧪 Estrategias probadas</b> · ${report.coins} monedas, velas diarias, con comisiones y funding`];
  for (const s of report.summaries) {
    if (!isStrategyId(s.strategy)) continue;
    const cells = s.sensitivity ?? [];
    lines.push(
      `• <b>${h(STRATEGIES[s.strategy].name)}</b> (${EVIDENCE_TEXT[s.evidence] ?? s.evidence}): ${fmt(s.stats.winRatePct ?? 0, 0)}% de acierto en ${s.stats.trades} · ${pct(s.stats.avg ?? 0)} por operación`,
    );
    const extra = [
      s.portfolio
        ? `${nf(0, 0).format(s.portfolio.startEquity)} US$ → ${nf(0, 0).format(s.portfolio.endEquity)} US$ (${pct(s.portfolio.totalReturnPct, 0)}${
            s.portfolio.range ? `, entre ${pct(s.portfolio.range.minReturnPct, 0)} y ${pct(s.portfolio.range.maxReturnPct, 0)}` : ""
          }, peor caída −${fmt(s.portfolio.maxDrawdownPct, 0)}%)`
        : null,
      cells.length > 0 ? `con números un 25% distintos gana en ${cells.filter((c) => (c.avgPct ?? 0) > 0).length} de ${cells.length}` : null,
    ].filter(Boolean);
    if (extra.length > 0) lines.push(`   ${extra.join(" · ")}`);
  }
  lines.push("", "<b>Señales de hoy</b>");
  if (report.signals.length === 0) lines.push("Ninguna estrategia da señal hoy: esperar también es una decisión.");
  for (const s of [...report.signals].sort((a, b) => Number(b.accepted) - Number(a.accepted))) {
    if (!isStrategyId(s.strategy)) continue;
    const side = s.direction === "long" ? "🟢 Long" : "🔴 Short";
    lines.push(
      `${s.accepted ? "✅" : "✖️"} ${h(s.baseAsset)} ${side} · ${h(STRATEGIES[s.strategy].name)}${s.accepted ? "" : ` — <i>${h(s.rejection ?? "descartada")}</i>`}`,
    );
  }
  return [{ html: lines.join("\n") }];
}

interface LimitOrderRow {
  id: string;
  symbol: string;
  direction: "long" | "short";
  leverage: number;
  order_type: "limite" | "stop";
  limit_price: number;
  expires_at: string;
}

/** Dónde espera una orden: "en 125" (límite) o "si sube a 130" (stop). */
function orderLevel(o: Pick<LimitOrderRow, "order_type" | "direction" | "limit_price">): string {
  const level = fmtPrice(Number(o.limit_price));
  return o.order_type === "stop" ? `si ${o.direction === "long" ? "sube" : "baja"} a ${level}` : `en ${level}`;
}

/** /ordenes: las órdenes límite y stop que esperan su precio, con un botón para cancelar cada una. */
export async function buildOrders(db: SupabaseClient, profile: TelegramProfile): Promise<{ html: string; keyboard?: InlineKeyboard }> {
  const portfolios = await portfoliosOf(db, profile.user_id);
  const rows = portfolios.length
    ? (check(
        await db
          .from("orders")
          .select("id, symbol, direction, leverage, order_type, limit_price, expires_at")
          .in(
            "portfolio_id",
            portfolios.map((p) => p.id),
          )
          .eq("status", "pendiente")
          .in("order_type", ["limite", "stop"])
          .order("created_at"),
        "las órdenes",
      ) as LimitOrderRow[])
    : [];
  if (rows.length === 0) return { html: "No tienes órdenes esperando su precio. Las límite y las stop se ponen desde la pantalla de cada operación, en la web." };
  const time = new Intl.DateTimeFormat("es", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: profile.timezone });
  const lines = ["<b>⏳ Órdenes esperando su precio</b>"];
  for (const o of rows) {
    lines.push(
      `• ${h(o.symbol.replace(/USDT$/, ""))} ${o.direction === "long" ? "Long" : "Short"} ${o.leverage}x <b>${orderLevel(o)}</b> · vence el ${time.format(new Date(o.expires_at))}`,
    );
  }
  return {
    html: lines.join("\n"),
    keyboard: {
      inline_keyboard: rows.slice(0, 8).map((o) => [
        { text: `Cancelar ${o.symbol.replace(/USDT$/, "")} ${orderLevel(o)}`, callback_data: `cancelar:${o.id}` },
      ]),
    },
  };
}

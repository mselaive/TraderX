import {
  STRATEGIES,
  fmtPrice,
  isStrategyId,
  isWithinTolerance,
  unrealizedPnl,
  type AnalysisMode,
  type Direction,
  type MarketRecap,
  type RiskLevel,
} from "@tradex/core";
import { getMarkPrices } from "@tradex/portfolio";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";
import { getKlinesFrom, type KlineInterval } from "../market/binance";
import { agendaLines, getEconomicCalendar } from "../market/calendar";
import { briefingPatternLines, latestPatterns } from "./patterns";
import { escapeHtml as h } from "./api";
import { positionChartSvg, renderPng, type PricePoint } from "./chart";
import { lockLine, protectionStatus, recentDays, recentLine } from "./commands";

// Arma el briefing de Telegram de un usuario: resumen, noticias, movimientos del mercado,
// decisiones del día y sus operaciones, cada una con su gráfico.

const MODE_LABEL: Record<AnalysisMode, string> = { tecnico: "Técnico", fundamental: "Fundamental", hibrido: "Ambos" };
const RISK_LABEL: Record<RiskLevel, string> = { conservadora: "conservadora", moderada: "moderada", riesgosa: "riesgosa", peligrosa: "peligrosa" };
const REGIME_LABEL = { risk_on: "Apetito por riesgo", risk_off: "Miedo en el mercado", neutral: "Mercado mixto" } as const;
const SENTIMENT_DOT = { positiva: "🟢", negativa: "🔴", neutral: "⚪" } as const;
const IMPACT = { alto: "impacto alto", medio: "impacto medio", bajo: "impacto bajo" } as const;
const REASON_LABEL: Record<string, string> = {
  stop: "Cerrada en el stop",
  stop_movil: "Cerrada en el stop movido",
  objetivo: "Cerrada en el objetivo",
  objetivo_movil: "Cerrada en el objetivo acercado",
  liquidacion: "Liquidada",
  tiempo: "Cerrada por plazo",
  manual: "Cerrada por ti",
};

const ALERT_TITLE: Record<string, string> = {
  objetivo: "🎯 Tocó el objetivo",
  objetivo_movil: "🎯 Tocó el objetivo acercado",
  liquidacion: "💥 Liquidación",
  stop_movil: "🔒 Tocó el stop movido",
  tiempo: "⏱️ Se cumplió el plazo",
  stop: "🛑 Tocó el stop",
};

export interface TelegramProfile {
  user_id: string;
  telegram_chat_id: number;
  mode: AnalysisMode;
  max_risk: RiskLevel;
  timezone: string;
  excluded_symbols: string[];
}

interface PositionRow {
  id: string;
  portfolio_id: string;
  symbol: string;
  direction: Direction;
  leverage: number;
  margin: number;
  quantity: number;
  entry_price: number;
  liquidation_price: number | null;
  stop: number | null;
  initial_stop: number | null;
  target: number | null;
  initial_target: number | null;
  funding: number | null;
  max_hold_until: string | null;
  status: "abierta" | "cerrada" | "liquidada";
  opened_at: string;
  closed_at: string | null;
  close_price: number | null;
  close_reason: string | null;
  realized_pnl: number | null;
  unrealized_pnl: number;
  last_price: number | null;
  /** Toma parcial: cuándo, a qué precio y cuánto dejó; el margen que devolvió. */
  partial_taken_at?: string | null;
  partial_price?: number | null;
  partial_pnl?: number | null;
  margin_released?: number | null;
}

export interface OutgoingMessage {
  html?: string;
  photo?: { png: Uint8Array; caption: string };
}

const nf = (min: number, max: number) => new Intl.NumberFormat("es", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" });
const usd = (v: number) => `${nf(2, 2).format(v)} US$`;
const signedUsd = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${usd(Math.abs(v))}`;
const pct = (v: number, d = 2) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${nf(d, d).format(Math.abs(v))}%`;
const price = fmtPrice;
const arrow = (v: number) => (v >= 0 ? "▲" : "▼");

function check<T>(result: { data: T; error: { message: string } | null }, what: string): T {
  if (result.error) throw new Error(`No se pudo leer ${what}: ${result.error.message}`);
  return result.data;
}

/** Velas para el gráfico de una posición: desde un poco antes de abrirla hasta ahora. */
async function pricesFor(position: PositionRow, until: number): Promise<PricePoint[]> {
  const opened = new Date(position.opened_at).getTime();
  const span = Math.max(until - opened, 30 * 60_000);
  const from = opened - span * 0.25;
  const minutes = (until - from) / 60_000;
  const [interval, stepMinutes]: [KlineInterval, number] =
    minutes <= 12 * 60 ? ["5m", 5] : minutes <= 48 * 60 ? ["15m", 15] : minutes <= 10 * 24 * 60 ? ["1h", 60] : ["4h", 240];
  const limit = Math.min(300, Math.max(24, Math.ceil(minutes / stepMinutes)));
  // Desde el inicio del gráfico (y no las últimas velas): un aviso que sale tarde, con el bot
  // apagado un rato, igual muestra el precio de cuando la posición estaba abierta.
  const start = Math.max(from, until - limit * stepMinutes * 60_000);
  const candles = await getKlinesFrom(position.symbol, interval, start, limit);
  return candles.map((c) => ({ t: c.closeTime, price: c.close }));
}

/** ¿El stop ya se movió desde el inicial (a la entrada o siguiendo al precio)? */
function stopMoved(position: PositionRow): boolean {
  return position.stop !== null && position.initial_stop !== null && Number(position.stop) !== Number(position.initial_stop);
}

/** ¿El objetivo ya se acercó con el tiempo? */
function targetMoved(position: PositionRow): boolean {
  return position.target !== null && position.initial_target !== null && Number(position.target) !== Number(position.initial_target);
}

async function positionPhoto(position: PositionRow, markPrice: number | null, timeZone: string): Promise<{ png: Uint8Array; caption: string }> {
  const open = position.status === "abierta";
  const until = open ? Date.now() : new Date(position.closed_at ?? Date.now()).getTime();
  const points = await pricesFor(position, until);
  const current = open ? (markPrice ?? Number(position.last_price ?? position.entry_price)) : Number(position.close_price);
  if (open) points.push({ t: Date.now(), price: current });
  // Lo que se puso: con toma parcial, el margen guardado es sólo el del resto.
  const margin = Number(position.margin) + Number(position.margin_released ?? 0);
  const partialPnl = position.partial_taken_at ? Number(position.partial_pnl ?? 0) : 0;
  // Con la posición abierta, el resultado se calcula con el precio de este momento (más la mitad
  // ya tomada); cerrada, el guardado ya la incluye.
  const pnl = open
    ? unrealizedPnl(position.direction, Number(position.quantity), Number(position.entry_price), current) + partialPnl
    : Number(position.realized_pnl ?? 0);
  const base = position.symbol.replace(/USDT$/, "");
  const statusLabel = open ? "Abierta" : (REASON_LABEL[position.close_reason ?? ""] ?? "Cerrada");

  const svg = positionChartSvg({
    symbol: position.symbol,
    direction: position.direction,
    leverage: position.leverage,
    entry: Number(position.entry_price),
    stop: position.stop === null ? null : Number(position.stop),
    stopMoved: stopMoved(position),
    target: position.target === null ? null : Number(position.target),
    targetMoved: targetMoved(position),
    liquidation: position.liquidation_price === null ? null : Number(position.liquidation_price),
    prices: points,
    openedAt: new Date(position.opened_at).getTime(),
    closedAt: open ? null : until,
    closePrice: open ? null : Number(position.close_price),
    pnl,
    pnlPct: (pnl / margin) * 100,
    status: position.status,
    statusLabel,
    timeZone,
  });

  const distance = (level: number | null) => (level === null ? "—" : pct(((level - current) / current) * 100, 1));
  const lines = [
    `<b>${h(base)} ${position.direction === "long" ? "Long" : "Short"} ${position.leverage}x</b> · ${h(statusLabel)}`,
    `Entrada ${price(Number(position.entry_price))} → ${open ? "ahora" : "cierre"} ${price(current)}`,
    `Resultado <b>${signedUsd(pnl)}</b> (${pct((pnl / margin) * 100, 1)} de ${usd(margin)})`,
  ];
  if (position.partial_taken_at && position.partial_price != null) {
    lines.push(`💰 Tomó la mitad en ${price(Number(position.partial_price))}: ${signedUsd(partialPnl)} (ya incluido)`);
  }
  if (open) {
    lines.push(
      `🎯 ${targetMoved(position) ? "Objetivo acercado" : "Objetivo"} a ${distance(position.target === null ? null : Number(position.target))} · ${stopMoved(position) ? "🔒 Stop movido" : "🛑 Stop"} a ${distance(position.stop === null ? null : Number(position.stop))}`,
    );
    if (position.liquidation_price !== null) lines.push(`⚠️ Liquidación a ${distance(Number(position.liquidation_price))}`);
    if (position.max_hold_until) {
      const until = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(position.max_hold_until));
      lines.push(`⏱️ Cierra por plazo el ${h(until)} si no toca nada`);
    }
    const funding = Number(position.funding ?? 0);
    if (funding !== 0) lines.push(`Funding: ${signedUsd(funding)}`);
  }
  return { png: renderPng(svg), caption: lines.join("\n") };
}

/** Todas las posiciones abiertas del usuario y sus portafolios. */
async function loadPortfolio(db: SupabaseClient, userId: string) {
  const portfolios = check(await db.from("portfolios").select("id, league_id").eq("user_id", userId), "los portafolios") as Array<{
    id: string;
    league_id: string | null;
  }>;
  const ids = portfolios.map((p) => p.id);
  if (ids.length === 0) return null;
  const personal = portfolios.find((p) => p.league_id === null) ?? portfolios[0]!;
  const [ledger, open] = await Promise.all([
    db.from("ledger_totals").select("portfolio_id, kind, amount").eq("portfolio_id", personal.id),
    db.from("positions").select("*").in("portfolio_id", ids).eq("status", "abierta").order("opened_at"),
  ]);
  const entries = check(ledger, "el saldo") as Array<{ kind: string; amount: number }>;
  const positions = check(open, "las posiciones") as PositionRow[];
  const cash = entries.reduce((s, e) => s + Number(e.amount), 0);
  const initial = entries.filter((e) => e.kind === "deposito").reduce((s, e) => s + Number(e.amount), 0);
  const mine = positions.filter((p) => p.portfolio_id === personal.id);
  const equity = cash + mine.reduce((s, p) => s + Number(p.margin) + Number(p.unrealized_pnl), 0);
  return { equity, initial, positions, portfolioIds: ids };
}

/** Los mensajes del briefing diario para un usuario (texto y un gráfico por operación). */
export async function buildBriefing(db: SupabaseClient, profile: TelegramProfile): Promise<OutgoingMessage[]> {
  const snapshot = check(
    await db
      .from("market_snapshots")
      .select("id, taken_at, recap, fear_greed, global_market, universe:data->universe, traditional:data->traditional")
      .order("taken_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "la foto del mercado",
  ) as {
    id: string;
    taken_at: string;
    recap: MarketRecap | null;
    fear_greed: { value: number; label: string } | null;
    global_market: { marketCapChange24hPct: number; btcDominancePct: number } | null;
    universe: Array<{ symbol: string; baseAsset: string; change24hPct: number }> | null;
    traditional: Array<{ name: string; changePct: number }> | null;
  } | null;
  if (!snapshot) return [{ html: "Todavía no hay un briefing. Aparecerá aquí en cuanto se genere el primero." }];

  // La fecha es la de los datos, no la de hoy: si el briefing es de ayer, que se note.
  const date = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long", timeZone: profile.timezone }).format(new Date(snapshot.taken_at));
  const recap = snapshot.recap;
  const messages: OutgoingMessage[] = [];

  // 1. Resumen y noticias.
  const intro = [
    `☀️ <b>Tu briefing de Tradex</b> · ${h(date)}`,
    [recap?.regime ? REGIME_LABEL[recap.regime] : null, snapshot.fear_greed ? `Fear &amp; Greed ${snapshot.fear_greed.value} (${h(snapshot.fear_greed.label)})` : null]
      .filter(Boolean)
      .join(" · "),
  ];
  if (recap?.summary.length) intro.push("", "<b>Resumen del día</b>", ...recap.summary.map((line) => `• ${h(line)}`));
  if (recap?.headlines.length) {
    intro.push("", "<b>🗞 Noticias importantes</b>");
    for (const news of recap.headlines.slice(0, 5)) {
      const impact = "impact" in news && news.impact ? ` · ${IMPACT[news.impact]}` : "";
      const link = /^https?:\/\//.test(news.url) ? ` <a href="${h(news.url)}">Leer</a>` : "";
      intro.push(`${SENTIMENT_DOT[news.sentiment]} <b>${h(news.title)}</b>${impact}`, `<i>${h(news.why)}</i>${link}`, "");
    }
  }
  messages.push({ html: intro.join("\n").trim() });

  // 2. Movimientos del mercado y decisiones.
  const market: string[] = ["<b>📊 Movimientos del mercado</b>"];
  if (snapshot.global_market) {
    market.push(
      `Cripto total ${arrow(snapshot.global_market.marketCapChange24hPct)} ${pct(snapshot.global_market.marketCapChange24hPct)} · Dominancia BTC ${nf(1, 1).format(snapshot.global_market.btcDominancePct)}%`,
    );
  }
  if (snapshot.traditional?.length) {
    market.push(snapshot.traditional.map((m) => `${h(m.name)} ${arrow(m.changePct)} ${pct(m.changePct)}`).join(" · "));
  }
  const universe = snapshot.universe ?? [];
  const sorted = [...universe].sort((a, b) => b.change24hPct - a.change24hPct);
  if (sorted.length) {
    market.push(`🚀 Suben: ${sorted.slice(0, 3).map((c) => `${h(c.baseAsset)} ${pct(c.change24hPct, 1)}`).join(" · ")}`);
    market.push(`📉 Bajan: ${sorted.slice(-3).reverse().map((c) => `${h(c.baseAsset)} ${pct(c.change24hPct, 1)}`).join(" · ")}`);
  }
  // Los datos de EE.UU. de hoy y mañana que más mueven al cripto (si no se puede leer, sale sin eso).
  const agenda = await getEconomicCalendar()
    .then((events) => agendaLines(events, Date.now(), profile.timezone))
    .catch(() => []);
  if (agenda.length > 0) {
    market.push("", "<b>📅 Agenda de EE.UU.</b> (suele mover al cripto en minutos)", ...agenda.map((line) => `• ${h(line)}`));
  }
  // Si la última vela trajo uno de los patrones que le ganan al azar: los de la prueba de esta misma
  // foto del mercado, no los de otra (si no se puede leer, sale sin eso).
  const patterns = briefingPatternLines(await latestPatterns(db, snapshot.id).catch(() => null));
  if (patterns.length > 0) market.push("", ...patterns);

  const briefing = check(
    await db.from("briefings").select("id").eq("snapshot_id", snapshot.id).eq("mode", profile.mode).maybeSingle(),
    "el briefing",
  ) as { id: string } | null;
  const ideas = briefing
    ? (check(
        await db
          .from("ideas")
          .select("id, symbol, direction, leverage, risk_level, strategy, strategy_meta")
          .eq("briefing_id", briefing.id)
          .order("risk_score"),
        "las ideas",
      ) as Array<{
        id: string;
        symbol: string;
        direction: Direction;
        leverage: number;
        risk_level: RiskLevel;
        strategy: string | null;
        strategy_meta: { pooled?: { winRatePct?: number | null } } | null;
      }>)
    : [];
  const excluded = new Set(profile.excluded_symbols);
  const shown = ideas.filter((i) => !excluded.has(i.symbol)).slice(0, 5);
  market.push("", `<b>🎯 Decisiones de hoy</b> · modo ${MODE_LABEL[profile.mode]}`);
  if (shown.length === 0) market.push("Hoy no hay operaciones claras en tu modo: conviene esperar.");
  for (const idea of shown) {
    const within = isWithinTolerance(idea.risk_level, profile.max_risk);
    const win = idea.strategy_meta?.pooled?.winRatePct;
    const tested =
      idea.strategy && isStrategyId(idea.strategy)
        ? ` · 🧪 ${h(STRATEGIES[idea.strategy].name)}${typeof win === "number" ? ` (acertó ${Math.round(win)}% de las veces en la prueba)` : ""}`
        : "";
    market.push(
      `${idea.direction === "long" ? "🟢" : "🔴"} <b>${h(idea.symbol.replace(/USDT$/, ""))}</b> ${idea.direction === "long" ? "Long" : "Short"} ${idea.leverage}x · ${RISK_LABEL[idea.risk_level]}${within ? "" : " (sobre tu límite)"}${tested}`,
    );
  }
  if (shown.some((i) => i.strategy)) market.push("<i>🧪 = estrategia con reglas, probada con años de datos (sin IA)</i>");
  market.push(`👉 <a href="${h(config.siteUrl)}/panel/operaciones">Ver el porqué y cómo hacerlas en Binance</a>`);
  messages.push({ html: market.join("\n") });

  // 3. Tus operaciones, con gráfico.
  messages.push(...(await buildOperations(db, profile)));
  return messages;
}

/** El resumen de tu portafolio y un gráfico por cada operación abierta. */
export async function buildOperations(db: SupabaseClient, profile: TelegramProfile): Promise<OutgoingMessage[]> {
  const portfolio = await loadPortfolio(db, profile.user_id);
  if (!portfolio) return [];
  const change = portfolio.equity - portfolio.initial;
  const header = [
    "<b>💼 Tus operaciones</b>",
    `Valor total <b>${usd(portfolio.equity)}</b> (${signedUsd(change)} · ${pct((change / portfolio.initial) * 100)} desde el inicio)`,
  ];
  // Cómo te fue ayer y en la semana (si falla, el mensaje sale igual sin esa línea).
  const recent = await recentDays(db, profile).catch(() => null);
  const line = recent ? recentLine(recent) : null;
  if (line) header.push(line);
  // Las órdenes límite y stop que todavía esperan su precio.
  const waiting = check(
    await db
      .from("orders")
      .select("symbol, direction, leverage, order_type, limit_price, expires_at")
      .in("portfolio_id", portfolio.portfolioIds)
      .eq("status", "pendiente")
      .in("order_type", ["limite", "stop"])
      .order("created_at"),
    "las órdenes",
  ) as Array<{ symbol: string; direction: Direction; leverage: number; order_type: "limite" | "stop"; limit_price: number; expires_at: string }>;
  if (waiting.length > 0) {
    const time = new Intl.DateTimeFormat("es", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: profile.timezone });
    header.push(
      `⏳ Esperando su precio: ${waiting
        .map(
          (o) =>
            `${h(o.symbol.replace(/USDT$/, ""))} ${o.direction === "long" ? "Long" : "Short"} ${o.order_type === "stop" ? `si ${o.direction === "long" ? "sube" : "baja"} a` : "en"} ${price(Number(o.limit_price))} (vence el ${time.format(new Date(o.expires_at))})`,
        )
        .join(" · ")}`,
    );
  }
  // Los frenos de seguridad activos, para verlos antes de decidir (si falla, sale igual sin eso).
  const brakes = await protectionStatus(db, profile.user_id).catch(() => null);
  if (brakes && brakes.locks.length > 0) {
    const shown = brakes.locks.slice(0, 2).map((lock) => lockLine(lock, profile.timezone));
    const more = brakes.locks.length - shown.length;
    header.push(
      ...shown,
      `${brakes.settings.mode === "bloquear" ? "No puedes abrir lo que está en pausa" : "Sólo te avisan"}${more > 0 ? ` · ${more} más` : ""} · detalle en /frenos`,
    );
  }
  if (portfolio.positions.length === 0) {
    header.push("No tienes operaciones abiertas. Agrega una desde Operaciones en la web.");
    return [{ html: header.join("\n") }];
  }
  header.push(`${portfolio.positions.length} abierta${portfolio.positions.length === 1 ? "" : "s"}: te mando el gráfico de cada una.`);
  const messages: OutgoingMessage[] = [{ html: header.join("\n") }];
  const marks = await getMarkPrices(portfolio.positions.map((p) => p.symbol)).catch(() => new Map<string, number>());
  for (const position of portfolio.positions.slice(0, 8)) {
    try {
      messages.push({ photo: await positionPhoto(position, marks.get(position.symbol) ?? null, profile.timezone) });
    } catch (error) {
      messages.push({ html: `No pude dibujar el gráfico de ${h(position.symbol)}: ${h(error instanceof Error ? error.message : String(error))}` });
    }
  }
  return messages;
}

/** Aviso de una posición que se cerró sola (stop, objetivo o liquidación), con su gráfico. */
export async function buildCloseAlert(position: PositionRow, timeZone: string): Promise<OutgoingMessage> {
  const photo = await positionPhoto(position, null, timeZone);
  const title = ALERT_TITLE[position.close_reason ?? ""] ?? ALERT_TITLE.stop!;
  return { photo: { png: photo.png, caption: `<b>${title}</b>\n${photo.caption}` } };
}

export type { PositionRow as TelegramPositionRow };

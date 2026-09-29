import { agendaLines, summarizeExcursions, tradeExcursion, type Direction } from "@tradex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getEconomicCalendar } from "../market/calendar";
import { escapeHtml as h } from "./api";
import type { TelegramProfile } from "./briefing";
import { recentDays } from "./commands";
import { localClock } from "./schedule";

// El resumen de la semana por Telegram (opcional, Preferencias → Telegram): el domingo desde las
// 20:00 en la hora de cada uno. Junta lo que pasó (resultado, cómo cerraron, cuánto llegaron a
// ganar, el diario) con lo que viene (los datos de EE.UU. de la semana siguiente).

const DAY = 86_400_000;
/** Desde qué hora del domingo (local) se manda. */
export const WEEKLY_HOUR = 20;

const nf = (min: number, max: number) => new Intl.NumberFormat("es", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" });
const signedUsd = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${nf(2, 2).format(Math.abs(v))} US$`;
const pct = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${nf(2, 2).format(Math.abs(v))}%`;
const inR = (v: number) => {
  const rounded = Number(v.toFixed(1));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${nf(1, 1).format(Math.abs(rounded))}R`;
};
const REASON: Record<string, string> = {
  objetivo: "objetivo",
  objetivo_movil: "objetivo acercado",
  stop: "stop",
  stop_movil: "stop movido",
  tiempo: "plazo",
  liquidacion: "liquidación",
  manual: "a mano",
};

/** ¿Le toca el resumen? El domingo desde las 20:00 en su hora, una vez. */
export function weeklyDue(timeZone: string, lastSentAt: string | null, now = new Date()): boolean {
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(now);
  const clock = localClock(timeZone, now);
  if (weekday !== "Sun" || clock.hour < WEEKLY_HOUR) return false;
  return !lastSentAt || new Date(lastSentAt) < clock.midnight;
}

interface ClosedRow {
  symbol: string;
  direction: Direction;
  realized_pnl: number | null;
  close_reason: string | null;
  order_id: string | null;
  entry_price: number;
  initial_stop: number | null;
  close_price: number | null;
  max_price: number | null;
  min_price: number | null;
  partial_price: number | null;
  margin: number;
  margin_released: number | null;
}

/** El mensaje del resumen de la semana del portafolio personal (null si todavía no tiene portafolio). */
export async function buildWeeklySummary(db: SupabaseClient, profile: TelegramProfile, siteUrl: string, now = Date.now()): Promise<string | null> {
  const days = await recentDays(db, profile);
  if (!days || days.length === 0) return null;
  const { data: personal } = await db.from("portfolios").select("id").eq("user_id", profile.user_id).is("league_id", null).maybeSingle();
  const since = new Date(now - 7 * DAY).toISOString();
  const { data: closedData } = personal
    ? await db
        .from("positions")
        .select("symbol, direction, realized_pnl, close_reason, order_id, entry_price, initial_stop, close_price, max_price, min_price, partial_price, margin, margin_released")
        .eq("portfolio_id", personal.id)
        .neq("status", "abierta")
        .gte("closed_at", since)
    : { data: [] };
  const closed = (closedData ?? []) as ClosedRow[];

  const start = days[0]!.start;
  const total = days.at(-1)!.end - start;
  const wins = closed.filter((p) => Number(p.realized_pnl ?? 0) > 0).length;
  const lines = [
    "<b>🗓️ Tu semana en Tradex</b> · portafolio personal",
    `Resultado: <b>${signedUsd(total)}</b> (${pct(start > 0 ? (total / start) * 100 : 0)})${
      closed.length > 0 ? ` · ${closed.length} ${closed.length === 1 ? "operación cerrada" : "operaciones cerradas"}, ${wins} ${wins === 1 ? "ganada" : "ganadas"}` : " · sin operaciones cerradas"
    }`,
  ];

  if (closed.length > 0) {
    const byPnl = [...closed].sort((a, b) => Number(b.realized_pnl ?? 0) - Number(a.realized_pnl ?? 0));
    const base = (p: ClosedRow) => h(p.symbol.replace(/USDT$/, ""));
    const best = byPnl[0]!;
    const worst = byPnl.at(-1)!;
    lines.push(
      closed.length === 1
        ? `La operación: ${base(best)} ${signedUsd(Number(best.realized_pnl ?? 0))}`
        : `Mejor: ${base(best)} ${signedUsd(Number(best.realized_pnl ?? 0))} · peor: ${base(worst)} ${signedUsd(Number(worst.realized_pnl ?? 0))}`,
    );
    // Cómo cerraron y cuánto sumó cada salida.
    const byReason = new Map<string, { n: number; sum: number }>();
    for (const p of closed) {
      const key = p.close_reason ?? "manual";
      const entry = byReason.get(key) ?? { n: 0, sum: 0 };
      byReason.set(key, { n: entry.n + 1, sum: entry.sum + Number(p.realized_pnl ?? 0) });
    }
    lines.push(`Cómo cerraron: ${[...byReason.entries()].map(([reason, v]) => `${REASON[reason] ?? reason} ${v.n} (${signedUsd(v.sum)})`).join(" · ")}`);
    // Cuánto llegaron a ganar antes de cerrarse (MFE y MAE).
    const excursions = summarizeExcursions(
      closed.flatMap((p) => {
        const e =
          p.close_price === null
            ? null
            : tradeExcursion({
                direction: p.direction,
                entry: Number(p.entry_price),
                initialStop: p.initial_stop === null ? null : Number(p.initial_stop),
                exit: Number(p.close_price),
                maxPrice: p.max_price === null ? null : Number(p.max_price),
                minPrice: p.min_price === null ? null : Number(p.min_price),
                partial:
                  p.partial_price !== null && Number(p.margin_released ?? 0) > 0
                    ? { price: Number(p.partial_price), fraction: Number(p.margin_released) / (Number(p.margin) + Number(p.margin_released)) }
                    : null,
              });
        return e ? [e] : [];
      }),
    );
    if (excursions && excursions.trades >= 2) {
      lines.push(`Llegaron a ganar en promedio ${inR(excursions.avgMfeR)} y cerraron en ${inR(excursions.avgResultR)} (R: lo que arriesgabas).`);
      if (excursions.losersReached1R > 0) {
        lines.push(`${excursions.losersReached1R} de tus perdedoras llegaron a ganar 1R antes de darse vuelta: el stop a la entrada al ganar 1R las habría salvado.`);
      }
    }
    // El diario (sólo las notas propias).
    const orderIds = closed.flatMap((p) => (p.order_id ? [p.order_id] : []));
    if (orderIds.length > 0) {
      const { data: notes } = await db.from("trade_notes").select("reason, lesson").eq("user_id", profile.user_id).in("order_id", orderIds);
      const reasons = (notes ?? []).filter((n) => n.reason).length;
      const lessons = (notes ?? []).filter((n) => n.lesson).length;
      lines.push(
        reasons + lessons === 0
          ? "En tu diario no anotaste nada esta semana: anotar por qué entras y qué aprendiste es la forma más rápida de mejorar."
          : `En tu diario: anotaste por qué entraste en ${reasons} de ${closed.length} y qué aprendiste en ${lessons}.`,
      );
    }
  }

  // Lo que viene: los datos de EE.UU. de los próximos 7 días (si no se puede leer, sale sin eso).
  const agenda = await getEconomicCalendar()
    .then((events) => agendaLines(events, now, profile.timezone, 24 * 7))
    .catch(() => []);
  if (agenda.length > 0) lines.push("", "<b>📅 La semana que viene en EE.UU.</b> (suele mover al cripto)", ...agenda.map((line) => `• ${h(line)}`));

  lines.push("", `Día por día: /semana · <a href="${h(siteUrl)}/panel/operaciones">Tus operaciones y tu diario</a>`);
  return lines.join("\n");
}

/**
 * Manda el resumen a quienes lo encendieron y ya les toca. El envío se reserva antes (como el
 * briefing): si hay dos bots corriendo, sólo uno lo manda.
 */
export async function sendWeeklySummaries(
  db: SupabaseClient,
  notify: (chatId: number, html: string) => Promise<void>,
  siteUrl: string,
  now = Date.now(),
): Promise<number> {
  const { data, error } = await db
    .from("trader_profiles")
    .select("user_id, telegram_chat_id, mode, max_risk, timezone, excluded_symbols, telegram_last_weekly_at")
    .eq("telegram_weekly", true)
    .not("telegram_chat_id", "is", null);
  if (error) throw new Error(`No se pudieron leer los usuarios: ${error.message}`);
  let sent = 0;
  for (const profile of (data ?? []) as Array<TelegramProfile & { telegram_last_weekly_at: string | null }>) {
    if (!weeklyDue(profile.timezone, profile.telegram_last_weekly_at, new Date(now))) continue;
    const html = await buildWeeklySummary(db, profile, siteUrl, now);
    if (!html) continue;
    const previous = profile.telegram_last_weekly_at;
    const claim = db.from("trader_profiles").update({ telegram_last_weekly_at: new Date(now).toISOString() }).eq("user_id", profile.user_id);
    const { data: claimed } = await (previous ? claim.eq("telegram_last_weekly_at", previous) : claim.is("telegram_last_weekly_at", null)).select("user_id");
    if (!claimed || claimed.length === 0) continue;
    await notify(profile.telegram_chat_id, html);
    sent++;
  }
  return sent;
}

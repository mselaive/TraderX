import { STRATEGIES, fmt, fmtPrice, type StrategyReport } from "@tradex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { escapeHtml as h } from "./api";

// Señales al cierre del día: la prueba de las estrategias entra en la apertura del día siguiente
// (00:00 UTC, las 21:00 en Chile), así que para seguirlas como en la prueba hay que enterarse ahí,
// no en el briefing de la mañana. Es opcional (Preferencias → Telegram).

const DAY = 86_400_000;
const MINUTE = 60_000;
/** Minutos después del cierre en que se revisa (Binance tarda un poco en dejar la vela cerrada). */
export const SIGNALS_DELAY_MINUTES = 5;

/** ¿Ya toca revisar las señales de este día (UTC)? */
export function signalsDue(now: number, lastDay: number | null): boolean {
  const day = Math.floor(now / DAY);
  return day !== lastDay && now - day * DAY >= SIGNALS_DELAY_MINUTES * MINUTE;
}

/** El mensaje con las señales nuevas de este cierre que pasaron los filtros (null si no hay ninguna). */
export function buildSignalsMessage(report: StrategyReport, siteUrl: string): string | null {
  const fresh = report.signals.filter((s) => s.accepted && s.age === 0);
  if (fresh.length === 0) return null;
  const summaries = new Map(report.summaries.map((s) => [s.strategy, s]));
  const lines = [
    `🧪 <b>Señales al cierre del día</b>`,
    fresh.length === 1
      ? "Una estrategia probada dio una señal nueva. En la prueba se entra ahora, en la apertura del día:"
      : `Las estrategias probadas dieron ${fresh.length} señales nuevas. En la prueba se entra ahora, en la apertura del día:`,
  ];
  for (const s of fresh) {
    const summary = summaries.get(s.strategy);
    const risk = Math.abs(s.entry - s.stop);
    const rr = risk > 0 ? Math.abs(s.target - s.entry) / risk : null;
    lines.push(
      "",
      `• <b>${h(s.baseAsset)}</b> ${s.direction === "long" ? "Long" : "Short"} · ${h(STRATEGIES[s.strategy].name)}`,
      `  Entrada ~${fmtPrice(s.entry)} · stop ${fmtPrice(s.stop)} · objetivo ${fmtPrice(s.target)}${rr === null ? "" : ` (gana ${fmt(rr, 1)} veces lo que arriesga)`}`,
    );
    if (summary && summary.stats.trades > 0) {
      const test = summary.significance;
      const random = !test
        ? ""
        : test.confidencePct !== undefined
          ? `; le gana al azar en ${Math.round(test.confidencePct)} de cada 100 casos (contando juntas las operaciones de una misma semana)`
          : `; le gana al azar en ${test.beatsRuns} de ${test.runs} sorteos`;
      lines.push(
        `  <i>En la prueba: acertó ${fmt(summary.stats.winRatePct ?? 0, 0)}% de ${summary.stats.trades} operaciones, ${summary.stats.avg !== null && summary.stats.avg >= 0 ? "+" : ""}${fmt(summary.stats.avg ?? 0, 2)}% por operación${random}.</i>`,
      );
    }
  }
  lines.push("", `Mañana sale en tu briefing con el análisis completo. <a href="${h(siteUrl)}/panel/estrategias">Ver las estrategias</a>`);
  return lines.join("\n");
}

/**
 * Manda el mensaje a quienes encendieron el aviso y todavía no lo recibieron este día. El envío se
 * reserva antes (como el briefing): si hay dos bots corriendo, sólo uno lo manda.
 */
export async function sendDailySignals(
  db: SupabaseClient,
  html: string,
  notify: (chatId: number, html: string) => Promise<void>,
  now = Date.now(),
): Promise<number> {
  const dayStart = new Date(Math.floor(now / DAY) * DAY).toISOString();
  const { data, error } = await db
    .from("trader_profiles")
    .select("user_id, telegram_chat_id, telegram_last_signals_at")
    .eq("telegram_signals", true)
    .not("telegram_chat_id", "is", null);
  if (error) throw new Error(`No se pudieron leer los usuarios: ${error.message}`);
  let sent = 0;
  for (const profile of (data ?? []) as Array<{ user_id: string; telegram_chat_id: number; telegram_last_signals_at: string | null }>) {
    const previous = profile.telegram_last_signals_at;
    if (previous && previous >= dayStart) continue;
    const claim = db.from("trader_profiles").update({ telegram_last_signals_at: new Date(now).toISOString() }).eq("user_id", profile.user_id);
    const { data: claimed } = await (previous ? claim.eq("telegram_last_signals_at", previous) : claim.is("telegram_last_signals_at", null)).select("user_id");
    if (!claimed || claimed.length === 0) continue;
    await notify(profile.telegram_chat_id, html);
    sent++;
  }
  return sent;
}

/** ¿Alguien quiere el aviso? (para no correr la prueba de las estrategias si nadie lo va a recibir). */
export async function anyoneWantsSignals(db: SupabaseClient): Promise<boolean> {
  const { count, error } = await db
    .from("trader_profiles")
    .select("user_id", { count: "exact", head: true })
    .eq("telegram_signals", true)
    .not("telegram_chat_id", "is", null);
  if (error) throw new Error(`No se pudieron leer los usuarios: ${error.message}`);
  return (count ?? 0) > 0;
}

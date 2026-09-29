import { alertDirection, alertReached, fmt, fmtPrice, parseAlertArgs, pickAlertPrice, type AlertDirection } from "@tradex/core";
import { BinanceError, allRows, candleStep, getMarkPrice, getMarkPrices, getPriceCandles, rangeStart } from "@tradex/portfolio";
import type { SupabaseClient } from "@supabase/supabase-js";
import { escapeHtml as h, type InlineKeyboard } from "./api";
import type { TelegramProfile } from "./briefing";

// Alertas de precio, como las de TradingView o las de los bots de señales: "avísame si SOL llega
// a 125". Se crean con /alerta (o desde la web), se ven con /alertas y el bot las revisa cada minuto.

const HOUR = 3_600_000;
/** Lo más atrás que se mira el precio de una alerta que no se revisó hace rato (bot apagado). */
const MAX_LOOKBACK_MS = 3 * 24 * HOUR;
const base = (symbol: string) => symbol.replace(/USDT$/, "");
const signedPct = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${fmt(Math.abs(value), 1)}%`;

interface AlertRow {
  id: string;
  user_id: string;
  symbol: string;
  direction: AlertDirection;
  price: number;
  note: string | null;
  created_at: string;
  checked_at: string | null;
  triggered_at: string | null;
  triggered_price: number | null;
}

/** Lo que hace falta para revisar una alerta activa. */
type ActiveAlert = Omit<AlertRow, "triggered_at" | "triggered_price">;
type MarkPrice = (symbol: string) => Promise<number>;

/** El precio de ahora, o por qué no se pudo saber (una moneda que no existe o Binance sin responder). */
async function currentPrice(symbol: string, markPrice: MarkPrice): Promise<number | string> {
  try {
    return await markPrice(symbol);
  } catch (error) {
    if (error instanceof BinanceError && error.permanent) {
      return `No encontré ${h(base(symbol))} en Binance Futures. Escribe la moneda como aparece ahí, por ejemplo: /alerta SOL 125`;
    }
    return "Binance no responde en este momento. Intenta de nuevo en un rato.";
  }
}

/** /alerta SOL 125 [nota]: la crea con la dirección según el precio de ahora. Devuelve la respuesta. */
export async function createAlertFromText(db: SupabaseClient, profile: TelegramProfile, text: string, markPrice: MarkPrice = getMarkPrice): Promise<string> {
  const parsed = parseAlertArgs(text);
  if ("error" in parsed) return `${h(parsed.error)}\n\nTus alertas: /alertas`;
  const current = await currentPrice(parsed.symbol, markPrice);
  if (typeof current === "string") return current;
  const price = pickAlertPrice(parsed.readings, current);
  if (price === null) return `Ese precio está demasiado lejos del actual (${fmtPrice(current)}). Revisa si le sobran o le faltan ceros.`;
  const direction = alertDirection(price, current);
  const { error } = await db.from("price_alerts").insert({ user_id: profile.user_id, symbol: parsed.symbol, direction, price, note: parsed.note });
  if (error) return error.code === "P0001" ? h(error.message) : "No pude guardar la alerta. Intenta de nuevo.";
  return `🔔 Listo: te aviso cuando <b>${h(base(parsed.symbol))}</b> ${direction === "sube" ? "suba" : "baje"} a <b>${fmtPrice(price)}</b> (ahora ${fmtPrice(current)}, ${signedPct(((price - current) / current) * 100)}).`;
}

/** /alertas: las activas (con botón para borrar) y las que se cumplieron en la última semana. */
export async function buildAlerts(db: SupabaseClient, profile: TelegramProfile): Promise<{ html: string; keyboard?: InlineKeyboard }> {
  // Por separado: las cumplidas se acumulan y no deben esconder las activas (como mucho 20).
  const [activeResult, recentResult] = await Promise.all([
    db.from("price_alerts").select("id, symbol, direction, price, note").eq("user_id", profile.user_id).is("triggered_at", null).order("created_at"),
    db
      .from("price_alerts")
      .select("id, symbol, price, triggered_at")
      .eq("user_id", profile.user_id)
      .gte("triggered_at", new Date(Date.now() - 7 * 24 * HOUR).toISOString())
      .order("triggered_at", { ascending: false })
      .limit(5),
  ]);
  if (activeResult.error || recentResult.error) throw new Error(`No se pudieron leer tus alertas: ${(activeResult.error ?? recentResult.error)!.message}`);
  const active = (activeResult.data ?? []) as Array<Pick<AlertRow, "id" | "symbol" | "direction" | "price" | "note">>;
  const recent = (recentResult.data ?? []) as Array<Pick<AlertRow, "id" | "symbol" | "price" | "triggered_at">>;
  if (active.length === 0 && recent.length === 0) {
    return { html: "No tienes alertas de precio. Crea una así: /alerta SOL 125 (te aviso cuando SOL llegue a 125)." };
  }
  const time = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: profile.timezone });
  const lines = ["<b>🔔 Tus alertas de precio</b>"];
  if (active.length === 0) lines.push("No tienes alertas activas.");
  for (const a of active) {
    lines.push(`• ${a.direction === "sube" ? "⬆️" : "⬇️"} ${h(base(a.symbol))} a <b>${fmtPrice(Number(a.price))}</b>${a.note ? ` · <i>${h(a.note)}</i>` : ""}`);
  }
  if (recent.length > 0) {
    lines.push("", "<b>Se cumplieron hace poco</b>");
    for (const a of recent) lines.push(`• ✅ ${h(base(a.symbol))} llegó a ${fmtPrice(Number(a.price))} el ${time.format(new Date(a.triggered_at!))}`);
  }
  lines.push("", "Nueva: /alerta SOL 125");
  return {
    html: lines.join("\n"),
    keyboard: active.length
      ? { inline_keyboard: active.map((a) => [{ text: `Borrar ${base(a.symbol)} en ${fmtPrice(Number(a.price))}`, callback_data: `alerta:${a.id}` }]) }
      : undefined,
  };
}

/** El aviso de una alerta cumplida. */
export function alertMessage(alert: Pick<AlertRow, "symbol" | "direction" | "price" | "note">, price: number): string {
  const verb = alert.direction === "sube" ? "subió a" : "bajó a";
  return [
    `🔔 <b>${h(base(alert.symbol))} ${verb} ${fmtPrice(Number(alert.price))}</b> (ahora ${fmtPrice(price)}).`,
    alert.note ? `Tu nota: <i>${h(alert.note)}</i>` : "",
    "Tus alertas: /alertas",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Revisa las alertas activas. Por moneda pide las velas una vez; cada alerta mira sólo las suyas:
 * desde la vela de su última revisión (así cuenta una mecha entre dos revisiones, o mientras el bot
 * estaba apagado) y nunca de antes de crearla. Una alerta cumplida se marca antes de avisar: si hay
 * dos bots, sólo uno avisa.
 */
export async function checkPriceAlerts(
  db: SupabaseClient,
  notify: (chatId: number, html: string) => Promise<void>,
  now = Date.now(),
): Promise<{ checked: number; triggered: number }> {
  const alerts = await allRows<ActiveAlert>(
    (from, to) => db.from("price_alerts").select("id, user_id, symbol, direction, price, note, created_at, checked_at").is("triggered_at", null).order("id").range(from, to),
    "leer las alertas",
  );
  if (alerts.length === 0) return { checked: 0, triggered: 0 };
  const bySymbol = new Map<string, ActiveAlert[]>();
  for (const alert of alerts) bySymbol.set(alert.symbol, [...(bySymbol.get(alert.symbol) ?? []), alert]);
  const marks = await getMarkPrices([...bySymbol.keys()]);

  const checked: string[] = [];
  let triggered = 0;
  for (const [symbol, list] of bySymbol) {
    const mark = marks.get(symbol);
    if (mark === undefined) continue;
    const windows = list.map((alert) => ({
      alert,
      since: Math.max(now - MAX_LOOKBACK_MS, new Date(alert.checked_at ?? alert.created_at).getTime()),
      notBefore: new Date(alert.created_at).getTime(),
    }));
    const { interval, step } = candleStep(now - Math.min(...windows.map((w) => w.since)));
    // Sin las velas (Binance falló), no se marcan como revisadas: la próxima vez se mira desde antes.
    const candles = await getPriceCandles(symbol, rangeStart(Math.min(...windows.map((w) => w.since)), step), now, interval).catch(() => null);
    if (candles === null) continue;
    for (const { alert, since, notBefore } of windows) {
      checked.push(alert.id);
      const start = rangeStart(since, step, notBefore);
      let high = mark;
      let low = mark;
      for (const candle of candles) {
        if (candle.openTime < start) continue;
        high = Math.max(high, candle.high);
        low = Math.min(low, candle.low);
      }
      if (!alertReached(alert.direction, Number(alert.price), { high, low })) continue;
      const { data: claimed } = await db
        .from("price_alerts")
        .update({ triggered_at: new Date(now).toISOString(), triggered_price: mark })
        .eq("id", alert.id)
        .is("triggered_at", null)
        .select("id");
      if (!claimed || claimed.length === 0) continue;
      triggered++;
      // La alerta la pidió el mismo jugador: se avisa siempre que tenga Telegram vinculado (el
      // interruptor «Avisos de mis operaciones» es para los cierres de sus operaciones).
      const { data: profile } = await db.from("trader_profiles").select("telegram_chat_id").eq("user_id", alert.user_id).maybeSingle();
      const chat = (profile as { telegram_chat_id: number | null } | null)?.telegram_chat_id;
      if (chat) await notify(chat, alertMessage(alert, mark));
    }
  }
  for (let i = 0; i < checked.length; i += 100) {
    const { error } = await db
      .from("price_alerts")
      .update({ checked_at: new Date(now).toISOString() })
      .in("id", checked.slice(i, i + 100))
      .is("triggered_at", null);
    if (error) throw new Error(`No se pudieron marcar las alertas revisadas: ${error.message}`);
  }
  return { checked: checked.length, triggered };
}

import { syncPortfolios } from "@tradex/portfolio";
import { collectStrategyReport } from "../market/snapshot";
import { buildAlerts, checkPriceAlerts, createAlertFromText } from "./alerts";
import { anyoneWantsSignals, buildSignalsMessage, sendDailySignals, signalsDue } from "./signals";
import { buildPatterns } from "./patterns";
import { sendWeeklySummaries } from "./weekly";
import type { SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";
import { evaluateOutcomes } from "../pipeline/outcomes";
import { serviceClient } from "../storage/supabase";
import { fmtPrice } from "@tradex/core";
import { TelegramApi, TelegramError, escapeHtml as h, type TelegramCallbackQuery, type TelegramMessage } from "./api";
import {
  buildBriefing,
  buildCloseAlert,
  buildOperations,
  type OutgoingMessage,
  type TelegramPositionRow,
  type TelegramProfile,
} from "./briefing";
import {
  buildClosePrompt,
  buildIdeaScores,
  buildLeagues,
  buildLocks,
  buildOrders,
  buildResult,
  buildStats,
  buildStrategies,
  buildWeek,
  lockLine,
  locksForAlert,
} from "./commands";
import { briefingDue, type BriefingSchedule } from "./schedule";

// El bot de Tradex: vincula cuentas con /start <código>, responde comandos y, cada minuto,
// revisa las posiciones, avisa las que se cerraron solas y manda el briefing a su hora.

const COMMANDS = [
  { command: "briefing", description: "El briefing del día ahora" },
  { command: "operaciones", description: "Tus operaciones con su gráfico" },
  { command: "resultado", description: "Cómo vas hoy, en la semana y en el mes" },
  { command: "semana", description: "Tu resultado de cada día de la semana" },
  { command: "liga", description: "El ranking de tus ligas" },
  { command: "estadisticas", description: "Tu acierto, tus rachas y tu peor caída" },
  { command: "frenos", description: "Tus frenos de seguridad y las pausas activas" },
  { command: "ideas", description: "Cómo les fue a las ideas publicadas" },
  { command: "ordenes", description: "Tus órdenes límite y stop que esperan su precio" },
  { command: "alerta", description: "Avisarte de un precio (por ejemplo /alerta SOL 125)" },
  { command: "alertas", description: "Tus alertas de precio" },
  { command: "estrategias", description: "Las estrategias probadas y sus señales de hoy" },
  { command: "patrones", description: "Qué patrones de velas le ganan al azar y los de hoy" },
  { command: "cerrar", description: "Cerrar una posición (por ejemplo /cerrar SOL)" },
  { command: "ayuda", description: "Qué puedo hacer" },
  { command: "desconectar", description: "Dejar de recibir avisos" },
];

const HELP = [
  "<b>Esto es lo que puedo hacer:</b>",
  "/briefing — el briefing del día ahora",
  "/operaciones — tus operaciones con su gráfico",
  "/resultado — cómo vas hoy, en la semana y en el mes",
  "/semana — tu resultado de cada día de la semana",
  "/liga — el ranking de tus ligas y cómo va cada uno hoy",
  "/estadisticas — tu acierto, tus rachas y tu peor caída",
  "/frenos — tus frenos de seguridad y las pausas activas",
  "/ideas — cómo les fue a las ideas publicadas, según de dónde salieron",
  "/ordenes — tus órdenes límite y stop, con botón para cancelarlas",
  "/alerta SOL 125 — te aviso cuando SOL llegue a 125 (puedes agregar una nota)",
  "/alertas — tus alertas de precio, con botón para borrarlas",
  "/estrategias — las estrategias probadas y sus señales de hoy",
  "/patrones — qué patrones de velas y banderas le ganan al azar, y los de los últimos días",
  "/cerrar SOL — cerrar una posición (te pido confirmar)",
  "/desconectar — dejar de recibir avisos",
].join("\n");

const PROFILE_COLUMNS = "user_id, telegram_chat_id, mode, max_risk, timezone, excluded_symbols, briefing_hour, telegram_briefing, telegram_last_briefing_at";
const TICK_MS = 60_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface ProfileRow extends TelegramProfile, BriefingSchedule {
  telegram_briefing: boolean;
}

/** Telegram no acepta pies de foto de más de 1.024 caracteres. */
const TELEGRAM_CAPTION_LIMIT = 1024;

export class TradexBot {
  private readonly api: TelegramApi;
  private readonly db: SupabaseClient;

  constructor(
    token: string,
    private readonly log: (message: string) => void,
  ) {
    this.api = new TelegramApi(token);
    this.db = serviceClient();
  }

  /** Envía una serie de mensajes a un chat, respetando el límite de Telegram (1 por segundo). */
  async send(chatId: number, messages: OutgoingMessage[]): Promise<void> {
    for (const message of messages) {
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          if (message.photo) await this.api.sendPhoto(chatId, message.photo.png, message.photo.caption);
          else if (message.html) await this.api.sendMessage(chatId, message.html);
          break;
        } catch (error) {
          if (error instanceof TelegramError && error.retryAfter && attempt === 0) {
            await sleep(error.retryAfter * 1000);
            continue;
          }
          // Un corte de red (no una respuesta de Telegram) se reintenta: si no, un briefing ya
          // reservado se perdería ese día.
          if (!(error instanceof TelegramError) && attempt < 3) {
            await sleep(2000 * (attempt + 1));
            continue;
          }
          throw error;
        }
      }
      await sleep(1100);
    }
  }

  private async profileByChat(chatId: number): Promise<ProfileRow | null> {
    const { data } = await this.db.from("trader_profiles").select(PROFILE_COLUMNS).eq("telegram_chat_id", chatId).maybeSingle();
    return (data as ProfileRow | null) ?? null;
  }

  private async link(message: TelegramMessage, code: string) {
    const chatId = message.chat.id;
    const { data: profile } = await this.db
      .from("trader_profiles")
      .select("user_id, briefing_hour, telegram_link_expires_at")
      .eq("telegram_link_code", code)
      .maybeSingle();
    if (!profile || !profile.telegram_link_expires_at || new Date(profile.telegram_link_expires_at).getTime() < Date.now()) {
      await this.api.sendMessage(chatId, "Ese código no es válido o ya venció. Genera uno nuevo en Tradex, en Preferencias → Telegram.");
      return;
    }
    // Un chat sólo puede estar vinculado a una cuenta.
    await this.db.from("trader_profiles").update({ telegram_chat_id: null, telegram_username: null }).eq("telegram_chat_id", chatId);
    const { error } = await this.db
      .from("trader_profiles")
      .update({
        telegram_chat_id: chatId,
        telegram_username: message.from?.username ?? null,
        telegram_link_code: null,
        telegram_link_expires_at: null,
      })
      .eq("user_id", profile.user_id);
    if (error) throw new Error(`No se pudo vincular: ${error.message}`);
    const { data: user } = await this.db.from("profiles").select("display_name").eq("id", profile.user_id).single();
    const hour = `${String(profile.briefing_hour).padStart(2, "0")}:00`;
    this.log(`Chat vinculado a la cuenta de ${user?.display_name ?? profile.user_id}`);
    await this.api.sendMessage(
      chatId,
      [
        `✅ <b>Listo, ${h(user?.display_name || "trader")}.</b> Tu cuenta de Tradex quedó conectada.`,
        "",
        `Cada día desde las <b>${hour}</b>, apenas esté listo, te mando el briefing: resumen, noticias, movimientos del mercado, las decisiones del día y tus operaciones con su gráfico.`,
        "También te aviso cuando una operación toque el stop, el objetivo o la liquidación.",
        "",
        "Escribe /briefing para verlo ahora.",
      ].join("\n"),
    );
  }

  private async handle(message: TelegramMessage) {
    const text = message.text?.trim() ?? "";
    const chatId = message.chat.id;
    const [command = "", arg] = text.split(/\s+/);
    const name = command.split("@")[0]!.toLowerCase();

    if (name === "/start") {
      if (arg) return this.link(message, arg);
      return this.api.sendMessage(
        chatId,
        `👋 Soy el bot de <b>Tradex</b>. Para recibir tus avisos, conecta tu cuenta desde la web: <a href="${h(config.siteUrl)}/panel/preferencias#telegram">Preferencias → Telegram</a>.`,
      );
    }

    const profile = await this.profileByChat(chatId);
    if (!profile) {
      return this.api.sendMessage(
        chatId,
        `Este chat no está conectado a una cuenta. Conéctalo desde <a href="${h(config.siteUrl)}/panel/preferencias#telegram">Preferencias → Telegram</a>.`,
      );
    }

    if (name === "/briefing") return this.send(chatId, await buildBriefing(this.db, profile));
    if (name === "/operaciones") return this.send(chatId, await buildOperations(this.db, profile));
    if (name === "/resultado") return this.send(chatId, await buildResult(this.db, profile));
    if (name === "/semana") return this.send(chatId, await buildWeek(this.db, profile));
    if (name === "/liga") return this.send(chatId, await buildLeagues(this.db, profile, config.siteUrl));
    if (name === "/estadisticas") return this.send(chatId, await buildStats(this.db, profile));
    if (name === "/frenos") return this.send(chatId, await buildLocks(this.db, profile, config.siteUrl));
    if (name === "/ideas") return this.send(chatId, await buildIdeaScores(this.db));
    if (name === "/estrategias") return this.send(chatId, await buildStrategies(this.db));
    if (name === "/patrones") return this.send(chatId, await buildPatterns(this.db, config.siteUrl));
    if (name === "/ordenes") {
      const orders = await buildOrders(this.db, profile);
      return this.api.sendMessage(chatId, orders.html, orders.keyboard);
    }
    if (name === "/alerta") return this.api.sendMessage(chatId, await createAlertFromText(this.db, profile, text.slice(command.length)));
    if (name === "/alertas") {
      const alerts = await buildAlerts(this.db, profile);
      return this.api.sendMessage(chatId, alerts.html, alerts.keyboard);
    }
    if (name === "/cerrar") {
      const prompt = await buildClosePrompt(this.db, profile, arg);
      return this.api.sendMessage(chatId, prompt.html, prompt.keyboard);
    }
    if (name === "/desconectar") {
      await this.db.from("trader_profiles").update({ telegram_chat_id: null, telegram_username: null }).eq("user_id", profile.user_id);
      return this.api.sendMessage(chatId, "Listo, desconecté este chat. Puedes volver a conectarlo cuando quieras desde Preferencias.");
    }
    return this.api.sendMessage(chatId, HELP);
  }

  /**
   * Un botón tocado (confirmar un cierre o cancelar una orden). El dato del botón lo manda el
   * teléfono, así que se revisa que la posición u orden sea del usuario de este chat.
   */
  private async handleCallback(query: TelegramCallbackQuery) {
    const message = query.message;
    const data = query.data ?? "";
    if (!message) return this.api.answerCallbackQuery(query.id);
    const chatId = message.chat.id;
    const profile = await this.profileByChat(chatId);
    if (!profile) return this.api.answerCallbackQuery(query.id, "Este chat ya no está conectado.");
    const [action, id] = data.split(":");

    if (action === "nada") {
      await this.api.answerCallbackQuery(query.id);
      return this.api.editMessageText(chatId, message.message_id, "Listo, no cerré nada.");
    }

    if (action === "cerrar" && id) {
      const { data: position } = await this.db
        .from("positions")
        .select("id, portfolio_id, symbol, direction, leverage, status, portfolio:portfolios!inner(user_id)")
        .eq("id", id)
        .maybeSingle();
      const owner = (position as { portfolio?: { user_id: string } } | null)?.portfolio?.user_id;
      if (!position || owner !== profile.user_id) return this.api.answerCallbackQuery(query.id, "No encontré esa posición.");
      if (position.status !== "abierta") {
        await this.api.answerCallbackQuery(query.id);
        return this.api.editMessageText(chatId, message.message_id, "Esa posición ya estaba cerrada.");
      }
      const { data: order, error } = await this.db
        .from("orders")
        .insert({
          portfolio_id: position.portfolio_id,
          kind: "cerrar",
          position_id: position.id,
          symbol: position.symbol,
          direction: position.direction,
          leverage: position.leverage,
        })
        .select("id")
        .single();
      await this.api.answerCallbackQuery(query.id, error ? undefined : "Cerrando…");
      if (error || !order) {
        const text = error?.code === "23505" ? "Ya pediste cerrar esa posición." : "No pude cerrar la posición. Intenta de nuevo.";
        return this.api.editMessageText(chatId, message.message_id, text);
      }
      const summary = await syncPortfolios(this.db, { portfolioIds: [position.portfolio_id] });
      const closed = summary.closed.find((c) => c.positionId === position.id);
      const base = h(position.symbol.replace(/USDT$/, ""));
      const side = position.direction === "long" ? "Long" : "Short";
      const text = closed
        ? `✅ Cerré ${base} ${side} con <b>${closed.pnl > 0 ? "+" : ""}${closed.pnl.toFixed(2).replace(".", ",")} US$</b>.`
        : `Pedí cerrar ${base}: se cierra en cuanto Binance responda.`;
      this.log(`Cierre desde Telegram: ${position.symbol}`);
      return this.api.editMessageText(chatId, message.message_id, text);
    }

    if (action === "cancelar" && id) {
      const { data: order } = await this.db
        .from("orders")
        .select("id, symbol, limit_price, status, portfolio:portfolios!inner(user_id)")
        .eq("id", id)
        .maybeSingle();
      const owner = (order as { portfolio?: { user_id: string } } | null)?.portfolio?.user_id;
      if (!order || owner !== profile.user_id) return this.api.answerCallbackQuery(query.id, "No encontré esa orden.");
      const { data: cancelled } = await this.db.from("orders").update({ status: "cancelada" }).eq("id", id).eq("status", "pendiente").select("id");
      await this.api.answerCallbackQuery(query.id, cancelled?.length ? "Orden cancelada" : "Ya no estaba pendiente");
      const orders = await buildOrders(this.db, profile);
      const base = h(order.symbol.replace(/USDT$/, ""));
      const head = cancelled?.length
        ? `🗑️ Cancelé tu orden de ${base} en ${fmtPrice(Number(order.limit_price))}.`
        : `La orden de ${base} ya no estaba pendiente (se ejecutó o venció).`;
      return this.api.editMessageText(chatId, message.message_id, `${head}\n\n${orders.html}`, orders.keyboard);
    }

    if (action === "alerta" && id) {
      const { data: deleted } = await this.db.from("price_alerts").delete().eq("id", id).eq("user_id", profile.user_id).select("symbol");
      await this.api.answerCallbackQuery(query.id, deleted?.length ? "Alerta borrada" : "Esa alerta ya no estaba");
      const alerts = await buildAlerts(this.db, profile);
      return this.api.editMessageText(chatId, message.message_id, alerts.html, alerts.keyboard);
    }

    return this.api.answerCallbackQuery(query.id);
  }

  /** Las alertas de precio que se cumplieron desde la última revisión (ver alerts.ts). */
  private async checkAlerts() {
    const result = await checkPriceAlerts(this.db, (chatId, html) => this.send(chatId, [{ html }]));
    if (result.triggered > 0) this.log(`Alertas de precio cumplidas: ${result.triggered}`);
  }

  private async pollUpdates(): Promise<never> {
    let offset = 0;
    for (;;) {
      try {
        const updates = await this.api.getUpdates(offset);
        for (const update of updates) {
          offset = update.update_id + 1;
          if (update.callback_query) {
            await this.handleCallback(update.callback_query).catch((error: unknown) =>
              this.log(`Error respondiendo un botón: ${error instanceof Error ? error.message : String(error)}`),
            );
            continue;
          }
          if (!update.message) continue;
          await this.handle(update.message).catch((error: unknown) =>
            this.log(`Error respondiendo un mensaje: ${error instanceof Error ? error.message : String(error)}`),
          );
        }
      } catch (error) {
        if (error instanceof TelegramError && error.status === 409) {
          // Otro proceso usa el mismo token (por ejemplo, el bot abierto en otra terminal).
          this.log("Hay otro bot corriendo con el mismo token: deja una sola copia de `npm run telegram`. Reintento en 30 s…");
          await sleep(30_000);
          continue;
        }
        this.log(`No se pudo leer Telegram: ${error instanceof Error ? error.message : String(error)}`);
        await sleep(5000);
      }
    }
  }

  /**
   * Tomas parciales de ganancias que todavía no se avisaron (como los cierres: se marca antes de
   * avisar). Si la posición ya se cerró, no se avisa aparte: el aviso del cierre cuenta la mitad tomada.
   */
  async sendPartialAlerts(): Promise<void> {
    const { data, error } = await this.db
      .from("positions")
      .select("id, symbol, direction, leverage, status, entry_price, partial_price, partial_pnl, partial_taken_at, portfolio:portfolios!inner(user_id)")
      .not("partial_taken_at", "is", null)
      .is("partial_alerted_at", null)
      .limit(50);
    if (error) throw new Error(`No se pudieron leer las tomas parciales: ${error.message}`);
    const dayAgo = Date.now() - 24 * 3_600_000;
    for (const row of (data ?? []) as unknown as Array<{
      id: string;
      symbol: string;
      direction: "long" | "short";
      leverage: number;
      status: string;
      entry_price: number;
      partial_price: number;
      partial_pnl: number;
      partial_taken_at: string;
      portfolio: { user_id: string };
    }>) {
      const { data: claimed } = await this.db
        .from("positions")
        .update({ partial_alerted_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("partial_alerted_at", null)
        .select("id");
      if (!claimed || claimed.length === 0 || row.status !== "abierta" || new Date(row.partial_taken_at).getTime() < dayAgo) continue;
      const { data: profile } = await this.db.from("trader_profiles").select("telegram_chat_id, telegram_alerts").eq("user_id", row.portfolio.user_id).maybeSingle();
      if (!profile?.telegram_chat_id || !profile.telegram_alerts) continue;
      const pnl = Number(row.partial_pnl);
      const base = h(row.symbol.replace(/USDT$/, ""));
      const side = `${row.direction === "long" ? "Long" : "Short"} ${row.leverage}x`;
      const text = `💰 <b>Tomé la mitad de tu ${base} ${side}</b> en ${fmtPrice(Number(row.partial_price))}: ${pnl >= 0 ? "+" : "−"}${Math.abs(pnl).toFixed(2).replace(".", ",")} US$. El resto sigue con el stop en tu entrada (${fmtPrice(Number(row.entry_price))}): ya no puede perder.`;
      await this.send(profile.telegram_chat_id, [{ html: text }]);
      this.log(`Aviso de toma parcial: ${row.symbol}`);
    }
  }

  /** Avisa las posiciones que se cerraron solas (una sola vez cada una). */
  async sendCloseAlerts(): Promise<void> {
    const { data, error } = await this.db
      .from("positions")
      .select("*, portfolio:portfolios!inner(user_id)")
      .is("alerted_at", null)
      .neq("status", "abierta")
      .limit(50);
    if (error) throw new Error(`No se pudieron leer las posiciones cerradas: ${error.message}`);
    const dayAgo = Date.now() - 24 * 3_600_000;
    for (const row of data as Array<TelegramPositionRow & { portfolio: { user_id: string } }>) {
      // Se marca como avisada antes de mandar: si hay dos bots corriendo, sólo uno avisa.
      const { data: claimed } = await this.db
        .from("positions")
        .update({ alerted_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("alerted_at", null)
        .select("id");
      if (!claimed || claimed.length === 0) continue;
      const automatic = row.close_reason !== "manual" && new Date(row.closed_at ?? 0).getTime() > dayAgo;
      if (automatic) {
        const { data: profile } = await this.db
          .from("trader_profiles")
          .select("telegram_chat_id, telegram_alerts, timezone")
          .eq("user_id", row.portfolio.user_id)
          .maybeSingle();
        if (profile?.telegram_chat_id && profile.telegram_alerts) {
          const { portfolio: _portfolio, ...position } = row;
          const alert = await buildCloseAlert(position, profile.timezone);
          // Si este cierre (o los anteriores) activó un freno de seguridad, se cuenta en el mismo aviso.
          const locks = await locksForAlert(this.db, row.portfolio.user_id, row.symbol).catch(() => []);
          if (alert.photo && locks.length > 0) alert.photo.caption += `\n${locks.map((lock) => lockLine(lock, profile.timezone)).join("\n")}`;
          // El diario: por qué entraste, para compararlo con lo que pasó (si cabe en el pie de la foto).
          const orderId = (row as { order_id?: string | null }).order_id;
          const { data: note } = orderId ? await this.db.from("trade_notes").select("reason").eq("order_id", orderId).maybeSingle() : { data: null };
          const reason = note?.reason ? `\n📝 Entraste porque: ${h(note.reason)}\nAnota qué aprendiste en tus operaciones, en la web.` : "";
          if (alert.photo && reason && alert.photo.caption.length + reason.length <= TELEGRAM_CAPTION_LIMIT) alert.photo.caption += reason;
          await this.send(profile.telegram_chat_id, [alert]);
          this.log(`Aviso enviado: ${row.symbol} ${row.close_reason}`);
        }
      }
    }
  }

  /** Avisa las órdenes límite y stop que se ejecutaron o vencieron (una sola vez cada una). */
  async sendOrderAlerts(): Promise<void> {
    const { data, error } = await this.db
      .from("orders")
      .select("id, symbol, direction, leverage, order_type, limit_price, status, reject_reason, created_at, portfolio:portfolios!inner(user_id)")
      .in("order_type", ["limite", "stop"])
      .neq("status", "pendiente")
      .is("alerted_at", null)
      .limit(50);
    if (error) throw new Error(`No se pudieron leer las órdenes: ${error.message}`);
    const recent = Date.now() - 3 * 24 * 3_600_000;
    const rows = (data ?? []) as unknown as Array<{
      id: string;
      symbol: string;
      direction: "long" | "short";
      leverage: number;
      order_type: "limite" | "stop";
      limit_price: number;
      status: string;
      reject_reason: string | null;
      created_at: string;
      portfolio: { user_id: string };
    }>;
    for (const row of rows) {
      const { data: claimed } = await this.db
        .from("orders")
        .update({ alerted_at: new Date().toISOString() })
        .eq("id", row.id)
        .is("alerted_at", null)
        .select("id");
      if (!claimed || claimed.length === 0) continue;
      // Las canceladas las canceló el mismo jugador: no hace falta avisarle.
      const worth = (row.status === "ejecutada" || row.status === "vencida" || row.status === "rechazada") && new Date(row.created_at).getTime() > recent;
      if (worth) {
        const { data: profile } = await this.db
          .from("trader_profiles")
          .select("telegram_chat_id, telegram_alerts")
          .eq("user_id", row.portfolio.user_id)
          .maybeSingle();
        if (profile?.telegram_chat_id && profile.telegram_alerts) {
          const base = h(row.symbol.replace(/USDT$/, ""));
          const side = `${row.direction === "long" ? "Long" : "Short"} ${row.leverage}x`;
          const kind = row.order_type === "stop" ? "orden stop" : "orden límite";
          const executed =
            row.order_type === "stop"
              ? `✅ <b>Se activó tu orden stop</b>: ${base} ${side}, el precio ${row.direction === "long" ? "subió" : "bajó"} a ${fmtPrice(Number(row.limit_price))} y entró. Ya está en tus operaciones: /operaciones`
              : `✅ <b>Se ejecutó tu orden límite</b>: ${base} ${side} a ${fmtPrice(Number(row.limit_price))} o mejor. Ya está en tus operaciones: /operaciones`;
          const text =
            row.status === "ejecutada"
              ? executed
              : row.status === "rechazada"
                ? `❌ <b>No se pudo ejecutar tu ${kind}</b> de ${base} (${side}) en ${fmtPrice(Number(row.limit_price))}: ${h((row.reject_reason ?? "fue rechazada").replace(/\.$/, ""))}. No se usó tu saldo.`
                : `⌛ <b>Venció tu ${kind}</b> de ${base} (${side}): el precio no llegó a ${fmtPrice(Number(row.limit_price))}. No se usó tu saldo.`;
          await this.send(profile.telegram_chat_id, [{ html: text }]);
          this.log(`Aviso de orden: ${row.symbol} ${row.status}`);
        }
      }
    }
  }

  /** Manda el briefing a quienes ya les toca, si hay uno reciente (ver briefingDue). */
  async sendScheduledBriefings(): Promise<void> {
    const [profiles, latest] = await Promise.all([
      this.db.from("trader_profiles").select(PROFILE_COLUMNS).not("telegram_chat_id", "is", null).eq("telegram_briefing", true),
      this.db.from("market_snapshots").select("taken_at").order("taken_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (profiles.error) throw new Error(`No se pudieron leer los usuarios: ${profiles.error.message}`);
    if (latest.error) throw new Error(`No se pudo leer la foto del mercado: ${latest.error.message}`);
    const takenAt = (latest.data as { taken_at: string } | null)?.taken_at ?? null;
    for (const profile of profiles.data as ProfileRow[]) {
      if (!briefingDue(profile, takenAt)) continue;
      // Se arma antes de reservar el envío: si falla al armarlo, se reintenta en el próximo minuto.
      const messages = await buildBriefing(this.db, profile);
      // Se "reserva" el envío antes de mandarlo: si hay dos bots corriendo, sólo uno lo manda.
      const previous = profile.telegram_last_briefing_at;
      const claim = this.db
        .from("trader_profiles")
        .update({ telegram_last_briefing_at: new Date().toISOString() })
        .eq("user_id", profile.user_id);
      const { data: claimed } = await (previous ? claim.eq("telegram_last_briefing_at", previous) : claim.is("telegram_last_briefing_at", null)).select(
        "user_id",
      );
      if (!claimed || claimed.length === 0) continue;
      await this.send(profile.telegram_chat_id, messages);
      this.log(`Briefing enviado a ${profile.user_id}`);
    }
  }

  private lastOutcomes = 0;
  /** Último día (UTC) cuyas señales al cierre ya se revisaron, y los intentos fallidos de hoy. */
  /** El resumen de la semana (el domingo desde las 20:00 de cada uno, a quienes lo encendieron). */
  private async sendWeekly() {
    const sent = await sendWeeklySummaries(this.db, (chatId, html) => this.send(chatId, [{ html }]), config.siteUrl);
    if (sent > 0) this.log(`Resumen de la semana enviado a ${sent} ${sent === 1 ? "usuario" : "usuarios"}.`);
  }

  private lastSignalsDay: number | null = null;
  private signalsFailures = 0;

  /**
   * Las señales nuevas al cierre del día (00:00 UTC), para quienes encendieron el aviso (ver
   * signals.ts). Corre la prueba de las estrategias una vez al día, y sólo si alguien lo quiere.
   */
  private async sendClosingSignals() {
    const now = Date.now();
    if (!signalsDue(now, this.lastSignalsDay)) return;
    const day = Math.floor(now / 86_400_000);
    if (!(await anyoneWantsSignals(this.db))) {
      this.lastSignalsDay = day;
      return;
    }
    try {
      const { report } = await collectStrategyReport(config.universeSize);
      this.lastSignalsDay = day;
      this.signalsFailures = 0;
      const html = buildSignalsMessage(report, config.siteUrl);
      if (!html) return;
      const sent = await sendDailySignals(this.db, html, (chatId, text) => this.send(chatId, [{ html: text }]), now);
      if (sent > 0) this.log(`Señales al cierre enviadas a ${sent} ${sent === 1 ? "persona" : "personas"}`);
    } catch (error) {
      // Se reintenta en la próxima vuelta, hasta 3 veces por día.
      if (++this.signalsFailures >= 3) {
        this.lastSignalsDay = day;
        this.signalsFailures = 0;
      }
      throw error;
    }
  }

  /** Cada hora revisa cómo les fue a las ideas publicadas (con velas de una hora no hace falta más). */
  private async evaluateOutcomesHourly() {
    if (Date.now() - this.lastOutcomes < 60 * 60_000) return;
    this.lastOutcomes = Date.now();
    const run = await evaluateOutcomes(this.db);
    if (run.finished > 0) this.log(`Resultados de ideas: ${run.evaluated} revisadas, ${run.finished} terminadas.`);
  }

  private async tick() {
    const steps: Array<[string, () => Promise<unknown>]> = [
      ["revisar posiciones", () => syncPortfolios(this.db)],
      ["avisar tomas parciales", () => this.sendPartialAlerts()],
      ["avisar cierres", () => this.sendCloseAlerts()],
      ["avisar órdenes", () => this.sendOrderAlerts()],
      ["revisar alertas de precio", () => this.checkAlerts()],
      ["avisar señales del cierre", () => this.sendClosingSignals()],
      ["enviar el resumen de la semana", () => this.sendWeekly()],
      ["enviar briefings", () => this.sendScheduledBriefings()],
      ["evaluar ideas", () => this.evaluateOutcomesHourly()],
    ];
    for (const [label, step] of steps) {
      try {
        await step();
      } catch (error) {
        this.log(`Error al ${label}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private async scheduler(): Promise<never> {
    for (;;) {
      await this.tick();
      await sleep(TICK_MS);
    }
  }

  /** Conecta con Telegram. Si la red falla (el computador recién despierta, por ejemplo), reintenta con pausas crecientes. */
  private async connect(): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      try {
        const me = await this.api.getMe();
        await this.api.setMyCommands(COMMANDS);
        return me.username;
      } catch (error) {
        // Un token inválido no se arregla reintentando.
        if (error instanceof TelegramError && (error.status === 401 || error.status === 404)) throw error;
        const wait = Math.min(60, 5 * attempt);
        this.log(`No se pudo conectar con Telegram (${error instanceof Error ? error.message : String(error)}). Reintento en ${wait} s…`);
        await sleep(wait * 1000);
      }
    }
  }

  async run(): Promise<void> {
    const username = await this.connect();
    this.log(`Bot @${username} conectado. Revisa posiciones y briefings cada minuto. Ctrl+C para detener.`);
    await Promise.all([this.pollUpdates(), this.scheduler()]);
  }
}

export async function runTelegramBot(log: (message: string) => void): Promise<void> {
  if (!config.telegramToken) throw new Error("Falta TELEGRAM_BOT_TOKEN en el archivo .env");
  await new TradexBot(config.telegramToken, log).run();
}

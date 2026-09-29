// Cliente mínimo de la API de bots de Telegram. El token nunca se escribe en los logs:
// los errores sólo muestran la descripción que devuelve Telegram.

const API = "https://api.telegram.org";

export class TelegramError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter: number | null,
  ) {
    super(message);
    this.name = "TelegramError";
  }
}

export interface TelegramUser {
  id: number;
  first_name: string;
  username?: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TelegramUser;
  text?: string;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  message?: TelegramMessage;
  data?: string;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

/** Botones debajo de un mensaje: cada uno manda `callback_data` al bot al tocarlo. */
export interface InlineKeyboard {
  inline_keyboard: Array<Array<{ text: string; callback_data: string }>>;
}

interface TelegramResponse<T> {
  ok: boolean;
  result: T;
  description?: string;
  parameters?: { retry_after?: number };
}

export class TelegramApi {
  constructor(private readonly token: string) {}

  private async call<T>(method: string, body?: Record<string, unknown> | FormData, timeoutMs = 30_000): Promise<T> {
    const isForm = body instanceof FormData;
    const response = await fetch(`${API}/bot${this.token}/${method}`, {
      method: "POST",
      body: isForm ? body : JSON.stringify(body ?? {}),
      headers: isForm ? undefined : { "content-type": "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await response.json()) as TelegramResponse<T>;
    if (!data.ok) {
      throw new TelegramError(data.description ?? `Telegram respondió ${response.status}`, response.status, data.parameters?.retry_after ?? null);
    }
    return data.result;
  }

  getMe() {
    return this.call<TelegramUser & { username: string }>("getMe");
  }

  /** Espera hasta `timeout` segundos por mensajes o botones tocados (long polling). */
  getUpdates(offset: number, timeout = 25) {
    return this.call<TelegramUpdate[]>(
      "getUpdates",
      { offset, timeout, allowed_updates: ["message", "callback_query"] },
      (timeout + 10) * 1000,
    );
  }

  sendMessage(chatId: number, html: string, keyboard?: InlineKeyboard) {
    return this.call<TelegramMessage>("sendMessage", {
      chat_id: chatId,
      text: html,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      ...(keyboard ? { reply_markup: keyboard } : {}),
    });
  }

  /** Cambia el texto de un mensaje ya enviado (y quita o cambia sus botones). */
  editMessageText(chatId: number, messageId: number, html: string, keyboard?: InlineKeyboard) {
    return this.call<TelegramMessage | boolean>("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text: html,
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard ?? { inline_keyboard: [] },
    });
  }

  /** Responde al toque de un botón (quita el relojito del botón y puede mostrar un aviso corto). */
  answerCallbackQuery(callbackId: string, text?: string) {
    return this.call<boolean>("answerCallbackQuery", { callback_query_id: callbackId, ...(text ? { text } : {}) });
  }

  sendPhoto(chatId: number, png: Uint8Array, captionHtml: string) {
    const form = new FormData();
    form.set("chat_id", String(chatId));
    form.set("caption", captionHtml);
    form.set("parse_mode", "HTML");
    form.set("photo", new Blob([png], { type: "image/png" }), "operacion.png");
    return this.call<TelegramMessage>("sendPhoto", form, 60_000);
  }

  setMyCommands(commands: Array<{ command: string; description: string }>) {
    return this.call<boolean>("setMyCommands", { commands });
  }
}

/** Escapa texto para el modo HTML de Telegram. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

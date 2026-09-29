"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./form-state";

const LINK_MINUTES = 15;

/** Genera un código de un solo uso para vincular el chat de Telegram con /start. */
export async function createTelegramLink(): Promise<FormState> {
  const user = await requireUser();
  const code = randomBytes(9).toString("base64url");
  const supabase = await createClient();
  const { error } = await supabase
    .from("trader_profiles")
    .update({ telegram_link_code: code, telegram_link_expires_at: new Date(Date.now() + LINK_MINUTES * 60_000).toISOString() })
    .eq("user_id", user.id);
  if (error) return { status: "error", message: "No pudimos generar el enlace. Intenta de nuevo." };
  return { status: "success", values: { code } };
}

/** Qué avisos quiere recibir: el briefing diario, los cierres de sus operaciones, las señales al cierre del día y el resumen de la semana. */
export async function saveTelegramSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("trader_profiles")
    .update({
      telegram_briefing: formData.get("briefing") === "on",
      telegram_alerts: formData.get("alerts") === "on",
      telegram_signals: formData.get("signals") === "on",
      telegram_weekly: formData.get("weekly") === "on",
    })
    .eq("user_id", user.id);
  if (error) return { status: "error", message: "No pudimos guardar los avisos." };
  revalidatePath("/panel/preferencias");
  return { status: "success", message: "Avisos guardados." };
}

/** Desvincula el chat. Sólo el servidor puede tocar el chat vinculado. */
export async function disconnectTelegram(): Promise<void> {
  const user = await requireUser();
  await createAdminClient()
    .from("trader_profiles")
    .update({ telegram_chat_id: null, telegram_username: null })
    .eq("user_id", user.id);
  revalidatePath("/panel/preferencias");
}

"use server";

import { ANALYSIS_MODES, HORIZONS, RISK_LEVELS } from "@tradex/core";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fieldErrorsFrom, type FormState } from "./form-state";

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("es", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** "doge, $pepe , SOLUSDT" → ["DOGEUSDT", "PEPEUSDT", "SOLUSDT"] */
function parseSymbols(raw: string): string[] {
  const symbols = raw
    .split(/[\s,;]+/)
    .map((s) => s.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .filter(Boolean)
    .map((s) => (s.endsWith("USDT") ? s : `${s}USDT`));
  return [...new Set(symbols)].slice(0, 30);
}

const schema = z.object({
  displayName: z.string().trim().min(2, "Usa al menos 2 caracteres.").max(40, "Máximo 40 caracteres."),
  experience: z.enum(["principiante", "intermedio", "avanzado"], "Elige tu nivel de experiencia."),
  mode: z.enum(ANALYSIS_MODES, "Elige un modo de análisis."),
  technicalWeight: z.coerce.number().int().min(0).max(100),
  maxRisk: z.enum(RISK_LEVELS, "Elige tu riesgo máximo."),
  maxLeverage: z.coerce.number().int().min(1, "Mínimo 1x.").max(20, "Máximo 20x."),
  horizon: z.enum(HORIZONS, "Elige cuánto tiempo quieres mantener las operaciones."),
  briefingHour: z.coerce.number().int().min(0).max(23),
  timezone: z.string().refine(isValidTimeZone, "Zona horaria no válida."),
  excludedSymbols: z.string().max(300, "Demasiado largo."),
});

export async function savePreferences(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = Object.fromEntries(
    ["displayName", "experience", "mode", "technicalWeight", "maxRisk", "maxLeverage", "horizon", "briefingHour", "timezone", "excludedSymbols"].map(
      (key) => [key, String(formData.get(key) ?? "")],
    ),
  );
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "error",
      message: "Revisa los campos marcados.",
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
      values: raw,
    };
  }

  const v = parsed.data;
  const onboarding = formData.get("onboarding") === "1";
  const supabase = await createClient();

  const profile = await supabase.from("profiles").update({ display_name: v.displayName }).eq("id", user.id);
  const prefs = await supabase
    .from("trader_profiles")
    .update({
      experience: v.experience,
      mode: v.mode,
      technical_weight: v.technicalWeight / 100,
      max_risk: v.maxRisk,
      max_leverage: v.maxLeverage,
      horizon: v.horizon,
      briefing_hour: v.briefingHour,
      timezone: v.timezone,
      excluded_symbols: parseSymbols(v.excludedSymbols),
      updated_at: new Date().toISOString(),
      ...(onboarding ? { onboarded_at: new Date().toISOString() } : {}),
    })
    .eq("user_id", user.id);

  const error = profile.error ?? prefs.error;
  if (error) return { status: "error", message: "No pudimos guardar tus preferencias. Intenta de nuevo.", values: raw };

  revalidatePath("/panel", "layout");
  if (onboarding) redirect("/panel");
  return { status: "success", message: "Preferencias guardadas." };
}

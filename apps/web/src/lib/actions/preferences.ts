"use server";

import { ANALYSIS_MODES, HORIZONS, PROTECTION_LIMITS, PROTECTION_MODES, RISK_LEVELS, parseProtections } from "@tradex/core";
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

const limit = (key: keyof typeof PROTECTION_LIMITS, label: string) => {
  const [min, max] = PROTECTION_LIMITS[key];
  // Un campo vacío no es 0: en las reglas que se apagan con 0, borrarlo apagaría la regla sin querer.
  return z
    .string()
    .trim()
    .min(1, `${label}: escribe un número.`)
    .pipe(
      z.coerce.number<string>(`${label}: escribe un número.`).int(`${label}: usa un número entero.`).min(min, `${label}: mínimo ${min}.`).max(max, `${label}: máximo ${max}.`),
    );
};

const protectionsSchema = z.object({
  mode: z.enum(PROTECTION_MODES, "Elige si los frenos avisan o bloquean."),
  stopStreak: limit("stopStreak", "Racha de stops"),
  stopWindowHours: limit("stopWindowHours", "Ventana de la racha"),
  pauseHours: limit("pauseHours", "Duración de la pausa"),
  maxDrawdownPct: limit("maxDrawdownPct", "Caída máxima"),
  drawdownWindowDays: limit("drawdownWindowDays", "Días de la caída"),
  cooldownHours: limit("cooldownHours", "Enfriamiento"),
  losingTradesPerCoin: limit("losingTradesPerCoin", "Moneda perdedora"),
  maxOpenPositions: limit("maxOpenPositions", "Máximo de operaciones abiertas"),
  maxOpenRiskPct: limit("maxOpenRiskPct", "Riesgo abierto máximo"),
});

/** Guarda los frenos de seguridad (como las "protections" de los bots de trading). */
export async function saveProtections(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const keys = [
    "mode",
    "stopStreak",
    "stopWindowHours",
    "pauseHours",
    "maxDrawdownPct",
    "drawdownWindowDays",
    "cooldownHours",
    "losingTradesPerCoin",
    "maxOpenPositions",
    "maxOpenRiskPct",
  ];
  const raw = Object.fromEntries(keys.map((key) => [key, String(formData.get(key) ?? "")]));
  const parsed = protectionsSchema.safeParse(raw);
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa los campos.", fieldErrors: fieldErrorsFrom(parsed.error.issues), values: raw };
  }
  const settings = parseProtections({ ...parsed.data, enabled: formData.get("enabled") === "on" });
  const supabase = await createClient();
  const { error } = await supabase
    .from("trader_profiles")
    .update({ protections: { ...settings }, updated_at: new Date().toISOString() })
    .eq("user_id", user.id);
  if (error) return { status: "error", message: "No pudimos guardar los frenos. Intenta de nuevo.", values: raw };
  revalidatePath("/panel", "layout");
  return { status: "success", message: settings.enabled ? "Frenos guardados." : "Frenos apagados." };
}

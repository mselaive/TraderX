"use server";

import { alertDirection, pickAlertPrice, priceReadings } from "@tradex/core";
import { BinanceError, getMarkPrice } from "@tradex/portfolio";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { formatPrice } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./form-state";

const createSchema = z.object({
  coin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,20}(USDT)?$/, "Escribe la moneda como aparece en Binance, por ejemplo SOL."),
  price: z.string().trim().min(1, "Escribe el precio."),
  note: z.string().trim().max(140, "La nota puede tener hasta 140 letras.").optional(),
  /** Si viene (el botón de la zona de entrada), hacia dónde se espera que vaya el precio. */
  direction: z.enum(["sube", "baja"]).optional(),
});

/** Crea una alerta de precio: la dirección sale del precio de ahora (hacia dónde tiene que ir). */
export async function createPriceAlert(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const raw = { coin: String(formData.get("coin") ?? ""), price: String(formData.get("price") ?? ""), note: String(formData.get("note") ?? "") };
  const expected = String(formData.get("direction") ?? "");
  const parsed = createSchema.safeParse({ ...raw, note: raw.note || undefined, direction: expected || undefined });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa los datos.", values: raw };
  const symbol = parsed.data.coin.endsWith("USDT") ? parsed.data.coin : `${parsed.data.coin}USDT`;
  const base = symbol.replace(/USDT$/, "");

  let current: number;
  try {
    current = await getMarkPrice(symbol);
  } catch (error) {
    const unknown = error instanceof BinanceError && error.permanent;
    return { status: "error", message: unknown ? `No encontré ${base} en Binance Futures.` : "Binance no responde en este momento. Intenta de nuevo en un rato.", values: raw };
  }
  const price = pickAlertPrice(priceReadings(parsed.data.price), current);
  if (price === null) {
    return { status: "error", message: `Ese precio está demasiado lejos del actual (${formatPrice(current)}): revisa los ceros.`, values: raw };
  }
  const direction = alertDirection(price, current);
  // El botón de la zona calculó el precio con el de hace un rato: si ya llegó, no hace falta avisar.
  if (parsed.data.direction && parsed.data.direction !== direction) {
    return { status: "error", message: `${base} ya llegó a ${formatPrice(price)} (ahora ${formatPrice(current)}).`, values: raw };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("price_alerts").insert({ user_id: user.id, symbol, direction, price, note: parsed.data.note ?? null });
  if (error) {
    return { status: "error", message: error.code === "P0001" ? error.message : "No pudimos guardar la alerta. Intenta de nuevo.", values: raw };
  }
  revalidatePath("/panel", "layout");
  return { status: "success", message: `Te aviso cuando ${base} ${direction === "sube" ? "suba" : "baje"} a ${formatPrice(price)}.` };
}

/** Borra una alerta propia (la regla de seguridad no deja borrar las ajenas). */
export async function deletePriceAlert(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const id = z.string().uuid().safeParse(String(formData.get("alertId") ?? ""));
  if (!id.success) return { status: "error", message: "Alerta no válida." };
  const supabase = await createClient();
  const { error } = await supabase.from("price_alerts").delete().eq("id", id.data);
  if (error) return { status: "error", message: "No pudimos borrar la alerta." };
  revalidatePath("/panel", "layout");
  return { status: "success", message: "Alerta borrada." };
}

"use server";

import {
  locksFor,
  parseProtections,
  partialPrice,
  partialUsable,
  riskAtStop,
  standardTargetSteps,
  stopTriggerProblem,
  type ExitPlan,
  type PartialExit,
} from "@tradex/core";
import { getMarkPrice } from "@tradex/portfolio";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getAccount } from "@/lib/data";
import { formatNumber, formatPrice, formatSignedUsd } from "@/lib/format";
import { blockedMessage } from "@/lib/locks";
import { getProtectionStatus, syncPortfoliosSafely } from "@/lib/portfolio";
import { parseStrategyMeta } from "@/lib/strategies";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./form-state";

// Las órdenes se crean con la sesión del usuario: las reglas de seguridad (RLS) comprueban
// que el portafolio es suyo. Después el servidor las ejecuta al precio de Binance: las de
// mercado al tiro, las límite cuando el precio vuelve a su nivel y las stop cuando lo pasa.

const EXPIRY_HOURS = [6, 12, 24, 48] as const;
/** La orden límite no puede quedar más lejos que esto de la zona de entrada, ni la stop del precio de ahora (en ATR diarios). */
const MAX_LIMIT_DISTANCE_ATR = 3;

const openSchema = z.object({
  ideaId: z.uuid("Idea no válida."),
  portfolioId: z.uuid("Elige un portafolio."),
  margin: z.coerce.number("Escribe un monto.").min(10, "El mínimo es 10 US$.").max(10_000_000, "Monto demasiado grande."),
  leverage: z.coerce.number().int().min(1, "Mínimo 1x.").max(20, "Máximo 20x."),
  orderType: z.enum(["mercado", "limite", "stop"]).default("mercado"),
  limitPrice: z.string().optional(),
  expiresHours: z.coerce.number().refine((h) => (EXPIRY_HOURS as readonly number[]).includes(h), "Elige cuánto espera la orden.").default(24),
  breakeven: z.string().optional(),
  trailing: z.string().optional(),
  maxDays: z.coerce.number().int().min(0).max(60).default(0),
  shrinkTarget: z.string().optional(),
  partial: z.string().optional(),
  /** El diario: por qué entras, en tus palabras (opcional). */
  reason: z.string().trim().max(280, "Tu nota puede tener hasta 280 letras.").optional(),
});

const timeFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone });

export async function openSimulatedPosition(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const keys = [
    "ideaId",
    "portfolioId",
    "margin",
    "leverage",
    "orderType",
    "limitPrice",
    "expiresHours",
    "breakeven",
    "trailing",
    "maxDays",
    "shrinkTarget",
    "partial",
    "reason",
  ];
  const raw = Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? "")]));
  const parsed = openSchema.safeParse({
    ...raw,
    orderType: raw.orderType || undefined,
    expiresHours: raw.expiresHours || undefined,
    maxDays: raw.maxDays || undefined,
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa los datos.", values: raw };
  const input = parsed.data;

  const supabase = await createClient();
  const [{ data: idea }, { prefs }] = await Promise.all([
    supabase
      .from("ideas")
      .select("symbol, direction, stop, target_1, target_2, entry_low, entry_high, atr_pct, strategy_meta")
      .eq("id", input.ideaId)
      .maybeSingle(),
    getAccount(user.id),
  ]);
  if (!idea) return { status: "error", message: "Esta idea ya no está disponible.", values: raw };

  // Frenos de seguridad: si el jugador eligió bloquear, no se abre nada mientras dure la pausa; en
  // modo avisar, la respuesta lo menciona. Si no se pueden revisar, sólo quien eligió bloquear se
  // queda sin abrir (dejarlo pasar saltaría sus frenos); en modo avisar se abre sin la mención.
  const brakes = parseProtections(prefs.protections);
  const protection = brakes.enabled ? await getProtectionStatus(user.id, prefs.protections).catch(() => null) : null;
  if (brakes.enabled && brakes.mode === "bloquear" && !protection) {
    return { status: "error", message: "No pudimos revisar tus frenos de seguridad. Intenta de nuevo en un momento.", values: raw };
  }
  // El riesgo abierto se revisa más abajo, en el portafolio de esta orden (cada uno es una cuenta aparte).
  const locks = protection ? locksFor(idea.symbol, protection.locks).filter((lock) => lock.kind !== "riesgo_abierto") : [];
  if (brakes.mode === "bloquear" && locks.length > 0) {
    const format = timeFormat(prefs.timezone);
    return { status: "error", message: blockedMessage(locks, (time) => format.format(time)), values: raw };
  }

  const stop = Number(idea.stop);
  const target = Number(idea.target_1);
  const zoneMid = (Number(idea.entry_low) + Number(idea.entry_high)) / 2;
  const atr = (Number(idea.atr_pct) / 100) * zoneMid;
  const long = idea.direction === "long";

  // El precio de la orden: el límite, o el de activación de una orden stop (se guardan igual).
  let limitPrice: number | null = null;
  if (input.orderType === "stop") {
    limitPrice = Number(input.limitPrice ?? "");
    // Como en Binance: el nivel tiene que quedar del lado de la ruptura del precio de ahora.
    const current = await getMarkPrice(idea.symbol).catch(() => null);
    if (current === null) return { status: "error", message: "No pudimos leer el precio de ahora en Binance. Intenta de nuevo.", values: raw };
    const problem = stopTriggerProblem(idea.direction, limitPrice, current, stop, target);
    if (problem) return { status: "error", message: problem, values: raw };
    if (atr > 0 && Math.abs(limitPrice - current) > MAX_LIMIT_DISTANCE_ATR * atr) {
      return { status: "error", message: "El precio de activación está demasiado lejos del precio de ahora.", values: raw };
    }
  }
  if (input.orderType === "limite") {
    // El formulario manda el número ya normalizado (con punto decimal).
    limitPrice = Number(input.limitPrice ?? "");
    if (!Number.isFinite(limitPrice) || limitPrice <= 0) return { status: "error", message: "Escribe el precio límite.", values: raw };
    const between = long ? limitPrice > stop && limitPrice < target : limitPrice < stop && limitPrice > target;
    if (!between) return { status: "error", message: "El precio límite tiene que quedar entre el stop y el objetivo.", values: raw };
    if (atr > 0 && Math.abs(limitPrice - zoneMid) > MAX_LIMIT_DISTANCE_ATR * atr) {
      return { status: "error", message: "El precio límite está demasiado lejos de la zona de entrada.", values: raw };
    }
  }

  // La entrada más probable: el límite, o el precio de ahora en una orden de mercado (se pide una vez).
  let likelyEntry: number | null = null;
  const expectedEntry = async () => (likelyEntry ??= limitPrice ?? (await getMarkPrice(idea.symbol).catch(() => null)) ?? zoneMid);

  // Plan de salida: el de la estrategia si la idea es suya; si no, uno estándar medido con el riesgo de la idea.
  const entry = limitPrice ?? zoneMid;
  const risk = Math.abs(entry - stop);
  const meta = parseStrategyMeta(idea.strategy_meta);
  const strategyPlan = meta?.origin === "propia" ? meta.plan : null;
  const plan: ExitPlan = {
    breakevenAfter: input.breakeven ? (strategyPlan?.breakevenAfter ?? risk) : null,
    trailDistance: input.trailing ? (strategyPlan?.trailDistance ?? (atr > 0 ? 2 * atr : risk)) : null,
    trailAfter: input.trailing ? (strategyPlan?.trailAfter ?? risk) : null,
    maxHoldHours: input.maxDays > 0 ? input.maxDays * 24 : null,
    // El objetivo que se acerca con el tiempo se mide con el plazo: sin plazo no hay escalones.
    targetSteps: input.shrinkTarget && input.maxDays > 0 ? standardTargetSteps(input.maxDays * 24) : null,
    partial: null,
  };
  // Toma parcial: la mitad en el objetivo 1 y el resto hasta el 2 (o la mitad a 1R si la idea no
  // tiene objetivo 2: ese precio lo calcula el simulador con la entrada real, que en una orden de
  // mercado se conoce al ejecutarla). Tiene que quedar entre la entrada y el objetivo final.
  const target2 = idea.target_2 === null ? null : Number(idea.target_2);
  const finalTarget = input.partial === "on" && target2 !== null ? target2 : target;
  if (input.partial === "on") {
    const partial: PartialExit = target2 !== null ? { price: target, fraction: 0.5 } : { atR: 1, fraction: 0.5 };
    // Se revisa con la entrada más probable.
    const expected = await expectedEntry();
    const price = partialPrice(partial, idea.direction, expected, stop);
    if (price === null || !partialUsable(idea.direction, expected, finalTarget, price)) {
      return { status: "error", message: "Con este precio de entrada, la toma parcial quedaría fuera del camino al objetivo.", values: raw };
    }
    plan.partial = partial;
  }
  // Riesgo abierto (la regla del 6 %): con esta operación, cuánto se perdería en este portafolio si
  // todo lo abierto en él tocara el stop.
  let heatWarning = "";
  const heat = protection?.heats.find((h) => h.portfolioId === input.portfolioId);
  if (heat && brakes.maxOpenRiskPct > 0 && heat.equity > 0) {
    const expected = await expectedEntry();
    const tradeRisk = riskAtStop({ direction: idea.direction, entry: expected, stop, quantity: (input.margin * input.leverage) / expected, margin: input.margin });
    const pct = ((heat.openRisk + tradeRisk) / heat.equity) * 100;
    if (pct > brakes.maxOpenRiskPct) {
      const text = `Con esta operación, si todo lo abierto en este portafolio tocara el stop perderías ${formatNumber(pct, 1)}% de él (tu máximo de riesgo abierto es ${brakes.maxOpenRiskPct}%).`;
      if (brakes.mode === "bloquear") return { status: "error", message: `${text} Baja el monto o espera a cerrar otra.`, values: raw };
      heatWarning = ` ${text}`;
    }
  }

  const hasPlan =
    plan.breakevenAfter !== null || plan.trailDistance !== null || plan.maxHoldHours !== null || plan.targetSteps !== null || plan.partial !== null;

  const expiresAt = new Date(Date.now() + input.expiresHours * 3_600_000);
  const { data: order, error } = await supabase
    .from("orders")
    .insert({
      portfolio_id: input.portfolioId,
      idea_id: input.ideaId,
      symbol: idea.symbol,
      direction: idea.direction,
      leverage: input.leverage,
      margin: input.margin,
      stop: idea.stop,
      target: finalTarget,
      order_type: input.orderType,
      limit_price: limitPrice,
      expires_at: input.orderType !== "mercado" ? expiresAt.toISOString() : null,
      // Los escalones se copian como objetos simples para guardarlos como JSON.
      exit_plan: hasPlan
        ? { ...plan, targetSteps: plan.targetSteps?.map((step) => ({ ...step })) ?? null, partial: plan.partial ? { ...plan.partial } : null }
        : null,
    })
    .select("id")
    .single();
  if (error || !order) return { status: "error", message: "No pudimos crear la orden. Intenta de nuevo.", values: raw };
  // El diario: por qué entraste (si no se puede guardar, la orden igual queda puesta).
  if (input.reason) {
    const { error: noteError } = await supabase.from("trade_notes").insert({ order_id: order.id, reason: input.reason });
    if (noteError) console.error("No se pudo guardar la nota del diario:", noteError.message);
  }

  const summary = await syncPortfoliosSafely([input.portfolioId]);
  revalidatePath("/panel", "layout");
  const base = idea.symbol.replace(/USDT$/, "");
  const side = long ? "Long" : "Short";
  const warning = (locks.length > 0 ? ` Ojo: ${locks[0]!.title.toLowerCase()}.` : "") + heatWarning;
  const rejected = summary?.rejected.find((r) => r.orderId === order.id);
  if (rejected) return { status: "error", message: rejected.reason, values: raw };
  const executed = summary?.executed.find((e) => e.orderId === order.id);
  if (input.orderType === "limite" && !executed) {
    return {
      status: "success",
      message: `Orden límite puesta: ${side} de ${base} si el precio llega a ${formatPrice(limitPrice!)} antes del ${timeFormat(prefs.timezone).format(expiresAt)}.${warning}`,
    };
  }
  if (input.orderType === "stop" && !executed) {
    return {
      status: "success",
      message: `Orden stop puesta: ${side} de ${base} si el precio ${long ? "sube" : "baja"} a ${formatPrice(limitPrice!)} antes del ${timeFormat(prefs.timezone).format(expiresAt)}.${warning}`,
    };
  }
  if (!executed) return { status: "success", message: `Orden recibida: se ejecutará en cuanto Binance responda.${warning}` };
  const marketable = input.orderType === "limite" && executed.orderType === "limite" && executed.price !== limitPrice;
  return {
    status: "success",
    message: marketable
      ? `El precio ya estaba mejor que tu límite: entró al tiro, ${side} de ${base} a ${formatPrice(executed.price)}.${warning}`
      : `Agregada a tus operaciones del día: ${side} de ${base} a ${formatPrice(executed.price)}.${warning}`,
  };
}

const closeSchema = z.object({ positionId: z.uuid("Posición no válida.") });

export async function closeSimulatedPosition(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = closeSchema.safeParse({ positionId: String(formData.get("positionId") ?? "") });
  if (!parsed.success) return { status: "error", message: "Posición no válida." };

  const supabase = await createClient();
  const { data: position } = await supabase
    .from("positions")
    .select("id, portfolio_id, symbol, direction, leverage, status")
    .eq("id", parsed.data.positionId)
    .maybeSingle();
  if (!position || position.status !== "abierta") return { status: "error", message: "Esta posición ya está cerrada." };

  // Si la posición no es suya, la regla de seguridad rechaza la orden.
  const { data: order, error } = await supabase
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
  if (error || !order) {
    const duplicate = error?.code === "23505";
    return { status: "error", message: duplicate ? "Ya pediste cerrar esta posición." : "No pudimos cerrar la posición." };
  }

  const summary = await syncPortfoliosSafely([position.portfolio_id]);
  revalidatePath("/panel", "layout");
  const rejected = summary?.rejected.find((r) => r.orderId === order.id);
  if (rejected) return { status: "error", message: rejected.reason };
  const closed = summary?.closed.find((c) => c.positionId === position.id);
  if (!closed) return { status: "success", message: "Cierre pedido: se ejecutará en cuanto Binance responda." };
  return { status: "success", message: `Cerrada con ${formatSignedUsd(closed.pnl)}.` };
}

const cancelSchema = z.object({ orderId: z.uuid("Orden no válida.") });

/** Cancela una orden límite que todavía espera su precio. */
export async function cancelSimulatedOrder(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const parsed = cancelSchema.safeParse({ orderId: String(formData.get("orderId") ?? "") });
  if (!parsed.success) return { status: "error", message: "Orden no válida." };
  const supabase = await createClient();
  // La regla de seguridad sólo deja pasar una orden propia y pendiente a "cancelada".
  const { data, error } = await supabase
    .from("orders")
    .update({ status: "cancelada" })
    .eq("id", parsed.data.orderId)
    .eq("status", "pendiente")
    .select("id");
  if (error) return { status: "error", message: "No pudimos cancelar la orden." };
  revalidatePath("/panel", "layout");
  if (!data || data.length === 0) return { status: "error", message: "Ya no se puede cancelar: se ejecutó o venció." };
  return { status: "success", message: "Orden cancelada." };
}

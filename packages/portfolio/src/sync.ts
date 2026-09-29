import {
  partialPrice,
  partialUsable,
  stopTriggered,
  MAKER_FEE_RATE,
  TAKER_FEE_RATE,
  advanceStop,
  checkExit,
  closePosition,
  fundingPayment,
  openPosition,
  portfolioEquity,
  targetAt,
  unrealizedPnl,
  type CloseReason,
  type Direction,
  type ExitPlan,
  type PartialExit,
  type PositionState,
  type TargetStep,
} from "@tradex/core";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BinanceError, getFundingSince, getMarkPrices, getPriceCandles, getPriceRangeSince } from "./binance";

// Sincroniza el portafolio simulado:
//   * ejecuta las órdenes pendientes: las de mercado al precio de marca; las límite cuando el
//     precio llega a su nivel (o las marca vencidas si no llega a tiempo);
//   * revisa si las posiciones abiertas tocaron su stop, su objetivo o su liquidación, o si se
//     cumplió su plazo máximo; si no, mueve el stop según su plan (a la entrada o siguiendo al precio)
//     y acerca el objetivo si el plan pide menos ganancia con el tiempo;
//   * cobra o paga el funding de cada período, como en Binance;
//   * guarda el valor de cada portafolio para el gráfico del balance.
// Los montos se calculan aquí con @tradex/core y se aplican en la base con funciones
// transaccionales (ver las migraciones portafolio_atomico, simulador, stop_movil y objetivo_movil).
// Necesita la clave secreta.

export interface SyncOptions {
  /** Sólo estos portafolios (la web sincroniza los del usuario). Sin esto, todos. */
  portfolioIds?: readonly string[];
  /** No vuelve a revisar posiciones actualizadas hace menos de esto. */
  minRefreshMs?: number;
  /** Cada cuánto se guarda el valor del portafolio si no hubo movimientos. */
  snapshotEveryMs?: number;
}

export interface SyncSummary {
  executed: Array<{ orderId: string; symbol: string; kind: "abrir" | "cerrar"; price: number; orderType: "mercado" | "limite" | "stop" }>;
  rejected: Array<{ orderId: string; reason: string }>;
  /** Órdenes límite o stop que vencieron sin llegar a su precio. */
  expired: Array<{ orderId: string; symbol: string }>;
  /** Órdenes límite o stop que siguen esperando su precio. */
  waiting: Array<{ orderId: string; symbol: string; limitPrice: number }>;
  closed: Array<{ positionId: string; symbol: string; reason: CloseReason; pnl: number }>;
  /** Stops que se movieron (a la entrada o siguiendo al precio). */
  stopsMoved: Array<{ positionId: string; symbol: string; stop: number; kind: "entrada" | "movil" }>;
  /** Objetivos que se acercaron con el tiempo. */
  targetsMoved: Array<{ positionId: string; symbol: string; target: number }>;
  /** Cobros de funding aplicados (monto total por posición). */
  funding: Array<{ positionId: string; symbol: string; amount: number }>;
  /** Tomas parciales de ganancias (resultado de esa parte, ya con su comisión). */
  partials: Array<{ positionId: string; symbol: string; price: number; pnl: number }>;
  updated: number;
  snapshots: number;
}

interface OrderRow {
  id: string;
  portfolio_id: string;
  position_id: string | null;
  kind: "abrir" | "cerrar";
  symbol: string;
  direction: Direction;
  leverage: number;
  margin: number | null;
  /** "stop": entra a mercado cuando el precio pasa limit_price (su precio de activación). */
  order_type: "mercado" | "limite" | "stop";
  limit_price: number | null;
  expires_at: string | null;
  checked_at: string | null;
  created_at: string;
  stop: number | null;
  target: number | null;
}

interface PositionRow {
  id: string;
  portfolio_id: string;
  symbol: string;
  direction: Direction;
  margin: number;
  quantity: number;
  entry_price: number;
  liquidation_price: number | null;
  stop: number | null;
  target: number | null;
  initial_stop: number | null;
  initial_target: number | null;
  best_price: number | null;
  /** Lo más alto y lo más bajo que tocó mientras estuvo abierta (para el MFE y el MAE). */
  max_price: number | null;
  min_price: number | null;
  exit_plan: unknown;
  partial_taken_at: string | null;
  partial_pnl: number | null;
  margin_released: number | null;
  max_hold_until: string | null;
  funding_until: string | null;
  funding_checked_at: string | null;
  opened_at: string;
  updated_at: string;
}

interface RpcResult {
  status: "ejecutada" | "rechazada" | "omitida";
  position_id?: string;
  reason?: string;
}

type Db = SupabaseClient;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Cada cuánto se revisa si hubo un cobro de funding nuevo en una posición. */
const FUNDING_CHECK_MS = 30 * MINUTE;

const money = (value: number) => Math.round(value * 100) / 100;

/**
 * Un error de la base. Los de datos (código SQL 22…, 23… o P0… de un raise) no se arreglan
 * reintentando; uno de conexión sí.
 */
class DbError extends Error {
  constructor(
    message: string,
    readonly code: string | undefined,
  ) {
    super(message);
  }

  get permanent(): boolean {
    return this.code !== undefined && /^(22|23|P0)/.test(this.code);
  }
}

function check<T>(result: { data: T; error: { message: string; code?: string } | null }, what: string): T {
  if (result.error) throw new DbError(`No se pudo ${what}: ${result.error.message}`, result.error.code);
  return result.data;
}

/** Filas por página: menos que el tope de la API (max_rows = 1000), para notar cuando hay más. */
export const PAGE_SIZE = 500;
/** Portafolios por consulta: mantiene cortas las URL de `in.(...)`. */
const ID_CHUNK = 100;

type PageResult<T> = { data: T[] | null; error: { message: string; code?: string } | null };

/**
 * Todas las filas de una consulta, de a páginas. La API devuelve como máximo 1000 filas por pedido
 * y corta sin avisar: sin paginar, con muchos jugadores quedarían posiciones sin revisar su stop o
 * fotos del balance mal sumadas. La consulta tiene que venir ordenada, para que las páginas no se pisen.
 */
export async function allRows<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, what: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const batch = check(await page(from, from + PAGE_SIZE - 1), what) ?? [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
  }
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const num = (value: unknown): number | null => {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n : null;
};

/** Un plazo en palabras: "90 minutos", "1 hora", "6 horas", "3 días". */
export function describeWait(ms: number): string {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 120) return minutes % 60 === 0 && minutes >= 60 ? plural(minutes / 60, "hora", "horas") : plural(minutes, "minuto", "minutos");
  const hours = Math.round(minutes / 60);
  if (hours < 72) return plural(hours, "hora", "horas");
  return plural(Math.round(hours / 24), "día", "días");
}

/** Los escalones del objetivo que se acerca con el tiempo: descarta los raros y los ordena por hora. */
function parseTargetSteps(raw: unknown): TargetStep[] | null {
  if (!Array.isArray(raw)) return null;
  const steps: TargetStep[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const afterHours = num((item as Record<string, unknown>).afterHours);
    const fraction = num((item as Record<string, unknown>).fraction);
    if (afterHours === null || afterHours < 0 || fraction === null || fraction < 0 || fraction >= 1) continue;
    steps.push({ afterHours, fraction });
  }
  return steps.length > 0 ? steps.sort((a, b) => a.afterHours - b.afterHours) : null;
}

/**
 * Lee el plan de salida guardado (JSON). Lo escribe la web validado, pero una orden se puede
 * crear también desde la API: aquí se descarta cualquier valor raro.
 */
export function parseExitPlan(raw: unknown): ExitPlan | null {
  if (typeof raw !== "object" || raw === null) return null;
  const source = raw as Record<string, unknown>;
  const positive = (value: unknown) => {
    const n = num(value);
    return n !== null && n > 0 ? n : null;
  };
  const trailAfter = num(source.trailAfter);
  const plan: ExitPlan = {
    breakevenAfter: positive(source.breakevenAfter),
    trailDistance: positive(source.trailDistance),
    trailAfter: trailAfter !== null && trailAfter >= 0 ? trailAfter : null,
    maxHoldHours: positive(source.maxHoldHours),
    targetSteps: parseTargetSteps(source.targetSteps),
    partial: parsePartial(source.partial),
  };
  const empty =
    plan.breakevenAfter === null && plan.trailDistance === null && plan.maxHoldHours === null && plan.targetSteps === null && plan.partial === null;
  return empty ? null : plan;
}

/**
 * La toma parcial guardada en un plan: una parte entre 0 y 1, y un precio fijo o un múltiplo de lo
 * arriesgado (1R) que se calcula con la entrada real. Si no, no hay.
 */
function parsePartial(raw: unknown): PartialExit | null {
  if (typeof raw !== "object" || raw === null) return null;
  const source = raw as Record<string, unknown>;
  const price = num(source.price);
  const atR = num(source.atR);
  const fraction = num(source.fraction);
  if (fraction === null || fraction <= 0 || fraction >= 1) return null;
  if (price !== null && price > 0) return { price, atR: null, fraction };
  if (atR !== null && atR > 0 && atR <= 10) return { price: null, atR, fraction };
  return null;
}

/**
 * Una toma parcial sirve si queda entre la entrada y el objetivo (del lado de la ganancia). Una
 * orden creada por la API con otro precio no la usa, para no "ganar" una parte en un precio que ya estaba.
 */
export function usablePartial(position: { direction: Direction; entryPrice: number; target: number | null }, partial: { price: number }): boolean {
  return partialUsable(position.direction, position.entryPrice, position.target, partial.price);
}

/**
 * Cierra la parte del plan a su precio (como una orden de toma de ganancias: comisión de maker).
 * Devuelve el resultado de esa parte, o null si otra revisión ya la tomó o la posición se cerró.
 */
async function takePartialInDb(db: Db, summary: SyncSummary, position: PositionRow, price: number, fraction: number): Promise<number | null> {
  const quantity = Number(position.quantity) * fraction;
  const sign = position.direction === "long" ? 1 : -1;
  const pnl = sign * (price - Number(position.entry_price)) * quantity;
  const fee = price * quantity * MAKER_FEE_RATE;
  const taken = check(
    await db.rpc("take_partial_profit", { p_position: position.id, p_fraction: fraction, p_price: price, p_pnl: pnl, p_fee: fee }),
    "tomar la ganancia parcial",
  ) as boolean;
  if (!taken) return null;
  summary.partials.push({ positionId: position.id, symbol: position.symbol, price, pnl: money(pnl - fee) });
  return pnl;
}

function toState(p: PositionRow): PositionState {
  return {
    direction: p.direction,
    entryPrice: Number(p.entry_price),
    quantity: Number(p.quantity),
    margin: Number(p.margin),
    liquidationPrice: p.liquidation_price === null ? null : Number(p.liquidation_price),
    stop: p.stop === null ? null : Number(p.stop),
    target: p.target === null ? null : Number(p.target),
    initialStop: p.initial_stop === null ? null : Number(p.initial_stop),
    initialTarget: p.initial_target === null ? null : Number(p.initial_target),
  };
}

async function closeInDb(db: Db, summary: SyncSummary, position: PositionRow, exitPrice: number, reason: CloseReason) {
  const result = closePosition(toState(position), exitPrice, reason);
  const closed = check(
    await db.rpc("close_position", {
      p_position: position.id,
      p_exit: exitPrice,
      p_reason: reason,
      p_pnl: result.pnl,
      p_fee: result.fee,
      // El resultado se calculó con el tamaño leído: si otra revisión tomó la parte entretanto, no se cierra.
      p_partial_seen: position.partial_taken_at !== null,
    }),
    "cerrar la posición",
  ) as boolean;
  // El resultado de la operación suma lo de la toma parcial, como el que queda guardado.
  if (closed) summary.closed.push({ positionId: position.id, symbol: position.symbol, reason, pnl: money(result.pnl + Number(position.partial_pnl ?? 0)) });
  return closed;
}

/**
 * ¿Se ejecuta la orden límite? Devuelve el precio y la comisión, o null si el precio no llegó.
 * Sólo mira precios hasta `until`: una orden vencida no se puede llenar con un precio de después
 * de su vencimiento (y entonces `mark` llega en null). Si Binance falla, lanza el error y la
 * orden queda pendiente para la próxima revisión; si no hay velas nuevas, el precio no llegó.
 */
async function limitFill(order: OrderRow, mark: number | null, until: number): Promise<{ price: number; feeRate: number } | null> {
  const limit = Number(order.limit_price);
  const long = order.direction === "long";
  if (!order.checked_at && mark !== null) {
    // Primera revisión: si el precio ya está en el lado bueno, el exchange la ejecuta al tiro
    // al precio de mercado y cobra como orden de mercado.
    return (long ? mark <= limit : mark >= limit) ? { price: mark, feeRate: TAKER_FEE_RATE } : null;
  }
  // Si venció sin revisarse nunca (el bot estuvo apagado todo ese rato), se mira todo lo que duró.
  const since = new Date(order.checked_at ?? order.created_at).getTime();
  // Nunca con precios de antes de crear la orden.
  const range = await getPriceRangeSince(order.symbol, since, until, new Date(order.created_at).getTime());
  const low = Math.min(range?.low ?? Number.POSITIVE_INFINITY, mark ?? Number.POSITIVE_INFINITY);
  const high = Math.max(range?.high ?? Number.NEGATIVE_INFINITY, mark ?? Number.NEGATIVE_INFINITY);
  const touched = long ? low <= limit : high >= limit;
  // Esperó en el libro y el precio llegó: se ejecuta a su precio, con la comisión de maker.
  return touched ? { price: limit, feeRate: MAKER_FEE_RATE } : null;
}

/** El precio cuando se creó la orden: la apertura del minuto en que se creó (null si Binance no tiene la vela). */
async function priceAtCreation(order: OrderRow): Promise<number | null> {
  const created = new Date(order.created_at).getTime();
  const minute = Math.floor(created / 60_000) * 60_000;
  const [candle] = await getPriceCandles(order.symbol, minute, minute + 59_999, "1m");
  return candle?.open ?? null;
}

/** Una orden stop con su nivel ya pasado al crearla (Binance tampoco la acepta: se activaría al tiro). */
const STOP_ALREADY_PAST =
  "El precio ya había pasado tu nivel de activación: como en Binance, una orden stop que se activaría al tiro no se pone. Para entrar ya, usa una orden de mercado.";

/**
 * ¿Se activó la orden stop ("entra si rompe", la Stop Market de Binance)? Como en el exchange, al
 * activarse entra a mercado: al precio de activación (sin deslizamiento) y con la comisión de taker.
 * Mira los precios desde la última revisión, nunca de antes de crear la orden; si Binance falla,
 * lanza el error y la orden queda pendiente para la próxima revisión. En la primera revisión, si el
 * precio ya estaba más allá del nivel al crearla, se rechaza: si no, una orden creada con la API
 * (sin pasar por la web) entraría al nivel, mejor que el precio de mercado.
 */
async function stopFill(
  order: OrderRow,
  mark: number | null,
  until: number,
): Promise<{ price: number; feeRate: number } | { rejected: string } | null> {
  const trigger = Number(order.limit_price);
  if (!order.checked_at) {
    // Revisada al tiro (la web la revisa apenas la crea): el precio de ahora es el de cuando se creó.
    // Si no, el del minuto en que se creó (sin precios de después, cuando pudo cruzar de verdad).
    const fresh = mark !== null && until - new Date(order.created_at).getTime() < 60_000;
    const reference = fresh ? mark : ((await priceAtCreation(order)) ?? mark);
    if (reference !== null && stopTriggered(order.direction, trigger, { high: reference, low: reference })) return { rejected: STOP_ALREADY_PAST };
  }
  const since = new Date(order.checked_at ?? order.created_at).getTime();
  const range = await getPriceRangeSince(order.symbol, since, until, new Date(order.created_at).getTime());
  const low = Math.min(range?.low ?? Number.POSITIVE_INFINITY, mark ?? Number.POSITIVE_INFINITY);
  const high = Math.max(range?.high ?? Number.NEGATIVE_INFINITY, mark ?? Number.NEGATIVE_INFINITY);
  return stopTriggered(order.direction, trigger, { high, low }) ? { price: trigger, feeRate: TAKER_FEE_RATE } : null;
}

/**
 * ¿El stop y el objetivo quedan a cada lado del precio de entrada? La web sólo crea órdenes que
 * cumplen, pero una orden se puede crear con la API: sin esto, un long con el stop arriba del
 * precio "se cerraría por stop" al mejor precio del rango.
 */
export function levelsProblem(direction: Direction, entry: number, stop: number | null, target: number | null): string | null {
  const long = direction === "long";
  if (stop !== null && (long ? stop >= entry : stop <= entry)) return "El precio ya pasó el stop de la orden: no se ejecutó.";
  if (target !== null && (long ? target <= entry : target >= entry)) return "El precio ya pasó el objetivo de la orden: no se ejecutó.";
  return null;
}

async function rejectOrder(db: Db, order: OrderRow, reason: string): Promise<RpcResult> {
  check(
    await db.from("orders").update({ status: "rechazada", reject_reason: reason }).eq("id", order.id).eq("status", "pendiente"),
    "rechazar la orden",
  );
  return { status: "rechazada", reason };
}

async function executeOrders(
  db: Db,
  summary: SyncSummary,
  orders: OrderRow[],
  positions: Map<string, PositionRow>,
  marks: Map<string, number>,
  touched: Set<string>,
) {
  const now = Date.now();
  for (const order of orders) {
    try {
      await executeOrder(db, summary, order, positions, marks, touched, now);
    } catch (error) {
      // Una orden con datos raros no puede frenar la revisión de las demás. Si el problema es de la
      // orden (datos inválidos, o un pedido que Binance rechaza), se rechaza; si fue un corte de la
      // red o de Binance, queda pendiente y se reintenta en la próxima revisión.
      console.error(`Orden ${order.id.slice(0, 8)} de ${order.symbol}:`, error instanceof Error ? error.message : error);
      const permanent = (error instanceof DbError && error.permanent) || (error instanceof BinanceError && error.permanent);
      if (!permanent) continue;
      const reason = "No se pudo ejecutar la orden.";
      await db.from("orders").update({ status: "rechazada", reject_reason: reason }).eq("id", order.id).eq("status", "pendiente");
      summary.rejected.push({ orderId: order.id, reason });
    }
  }
}

async function executeOrder(
  db: Db,
  summary: SyncSummary,
  order: OrderRow,
  positions: Map<string, PositionRow>,
  marks: Map<string, number>,
  touched: Set<string>,
  now: number,
) {
  const mark = marks.get(order.symbol);
  // Las órdenes límite y las stop esperan su precio; las de mercado entran al tiro.
  const waits = order.kind === "abrir" && (order.order_type === "limite" || order.order_type === "stop") && order.limit_price !== null;
  const isStop = order.order_type === "stop";
  const stop = order.stop === null ? null : Number(order.stop);
  const target = order.target === null ? null : Number(order.target);
  let result: RpcResult;
  let price = mark ?? 0;

  if (waits) {
    const expiresAt = order.expires_at === null ? null : new Date(order.expires_at).getTime();
    const expired = expiresAt !== null && expiresAt <= now;
    // Sin precio de Binance no se puede revisar: se deja para la próxima vuelta (sin marcarla como revisada).
    if (!mark && !expired) return;
    const fill = await (isStop ? stopFill : limitFill)(order, expired ? null : (mark ?? null), expired ? expiresAt : now);
    if (fill && "rejected" in fill) {
      await rejectOrder(db, order, fill.rejected);
      summary.rejected.push({ orderId: order.id, reason: fill.rejected });
      return;
    }
    if (!fill) {
      if (expired) {
        const wait = describeWait(expiresAt - new Date(order.created_at).getTime());
        check(
          await db
            .from("orders")
            .update({ status: "vencida", reject_reason: `Venció: el precio no llegó a tu ${isStop ? "nivel de activación" : "límite"} en ${wait}.` })
            .eq("id", order.id)
            .eq("status", "pendiente"),
          "vencer la orden",
        );
        summary.expired.push({ orderId: order.id, symbol: order.symbol });
      } else {
        check(
          await db.from("orders").update({ checked_at: new Date(now).toISOString() }).eq("id", order.id).eq("status", "pendiente"),
          "revisar la orden",
        );
        summary.waiting.push({ orderId: order.id, symbol: order.symbol, limitPrice: Number(order.limit_price) });
      }
      return;
    }
    price = fill.price;
    const problem = levelsProblem(order.direction, fill.price, stop, target);
    if (problem) {
      await rejectOrder(db, order, problem);
      summary.rejected.push({ orderId: order.id, reason: problem });
      return;
    }
    const opened = openPosition({
      symbol: order.symbol,
      direction: order.direction,
      leverage: order.leverage,
      margin: Number(order.margin),
      price: fill.price,
      feeRate: fill.feeRate,
    });
    result = check(
      await db.rpc("execute_open_order", {
        p_order: order.id,
        p_entry: fill.price,
        p_quantity: opened.quantity,
        p_liquidation: opened.liquidationPrice,
        p_fee: opened.fee,
      }),
      "ejecutar la orden",
    ) as RpcResult;
  } else if (!mark) {
    result = await rejectOrder(db, order, "No hay precio para esta moneda en este momento. Intenta de nuevo.");
  } else if (order.kind === "abrir" && levelsProblem(order.direction, mark, stop, target)) {
    result = await rejectOrder(db, order, levelsProblem(order.direction, mark, stop, target)!);
  } else if (order.kind === "abrir") {
    const opened = openPosition({
      symbol: order.symbol,
      direction: order.direction,
      leverage: order.leverage,
      margin: Number(order.margin),
      price: mark,
    });
    result = check(
      await db.rpc("execute_open_order", {
        p_order: order.id,
        p_entry: mark,
        p_quantity: opened.quantity,
        p_liquidation: opened.liquidationPrice,
        p_fee: opened.fee,
      }),
      "ejecutar la orden",
    ) as RpcResult;
  } else {
    const position = order.position_id ? positions.get(order.position_id) : undefined;
    const close = position ? closePosition(toState(position), mark, "manual") : { pnl: 0, fee: 0 };
    result = check(
      await db.rpc("execute_close_order", {
        p_order: order.id,
        p_exit: mark,
        p_pnl: close.pnl,
        p_fee: close.fee,
        p_partial_seen: position ? position.partial_taken_at !== null : null,
      }),
      "cerrar la posición",
    ) as RpcResult;
    if (result.status === "ejecutada" && position) {
      summary.closed.push({ positionId: position.id, symbol: position.symbol, reason: "manual", pnl: money(close.pnl + Number(position.partial_pnl ?? 0)) });
    }
  }

  if (result.status === "ejecutada") {
    summary.executed.push({ orderId: order.id, symbol: order.symbol, kind: order.kind, price, orderType: waits ? (isStop ? "stop" : "limite") : "mercado" });
    touched.add(order.portfolio_id);
  } else if (result.status === "rechazada") {
    summary.rejected.push({ orderId: order.id, reason: result.reason ?? "Orden rechazada" });
  }
}

/** Cobra o paga el funding de los períodos que pasaron desde la última revisión. */
async function applyFunding(db: Db, summary: SyncSummary, position: PositionRow, mark: number, now: number, touched: Set<string>) {
  const checkedAt = position.funding_checked_at ? new Date(position.funding_checked_at).getTime() : 0;
  if (now - checkedAt < FUNDING_CHECK_MS) return;
  const since = new Date(position.funding_until ?? position.opened_at).getTime();
  const charges = await getFundingSince(position.symbol, since);
  if (charges.length === 0) {
    check(
      await db.from("positions").update({ funding_checked_at: new Date(now).toISOString() }).eq("id", position.id).eq("status", "abierta"),
      "revisar el funding",
    );
    return;
  }
  const quantity = Number(position.quantity);
  const amount = charges.reduce((sum, c) => sum + fundingPayment(position.direction, quantity, c.markPrice ?? mark, c.rate), 0);
  const applied = check(
    await db.rpc("apply_funding", {
      p_position: position.id,
      p_amount: amount,
      p_until: new Date(charges.at(-1)!.time).toISOString(),
    }),
    "aplicar el funding",
  ) as boolean;
  if (applied) {
    summary.funding.push({ positionId: position.id, symbol: position.symbol, amount: money(amount) });
    touched.add(position.portfolio_id);
  }
}

async function reviewPositions(
  db: Db,
  summary: SyncSummary,
  positions: PositionRow[],
  marks: Map<string, number>,
  minRefreshMs: number,
  touched: Set<string>,
) {
  const now = Date.now();
  for (const position of positions) {
    try {
      await reviewPosition(db, summary, position, marks, minRefreshMs, touched, now);
    } catch (error) {
      // Una posición con datos raros no puede frenar la revisión de las demás.
      console.error(`Posición ${position.id.slice(0, 8)} de ${position.symbol}:`, error instanceof Error ? error.message : error);
    }
  }
}

async function reviewPosition(
  db: Db,
  summary: SyncSummary,
  position: PositionRow,
  marks: Map<string, number>,
  minRefreshMs: number,
  touched: Set<string>,
  now: number,
) {
  const mark = marks.get(position.symbol);
  const since = Math.max(new Date(position.updated_at).getTime(), new Date(position.opened_at).getTime());
  if (!mark || now - since < minRefreshMs) return;

  // El funding se cobra antes de revisar el cierre, para no perder el último período.
  try {
    await applyFunding(db, summary, position, mark, now, touched);
  } catch (error) {
    console.error(`Funding de ${position.symbol}:`, error instanceof Error ? error.message : error);
  }

  // Nunca con precios de antes de abrir la posición.
  const fetched = (await getPriceRangeSince(position.symbol, since, now, new Date(position.opened_at).getTime())) ?? { high: mark, low: mark };
  const range = { high: Math.max(fetched.high, mark), low: Math.min(fetched.low, mark) };
  const plan = parseExitPlan(position.exit_plan);
  const entry = Number(position.entry_price);
  const long = position.direction === "long";
  // Lo más alto y lo más bajo que tocó desde que se abrió: cuánto llegó a ganar y a perder (MFE y MAE).
  const maxPrice = Math.max(range.high, position.max_price === null ? entry : Number(position.max_price));
  const minPrice = Math.min(range.low, position.min_price === null ? entry : Number(position.min_price));

  // Toma parcial: si el rango llegó a su precio sin tocar el stop (si tocó los dos, se asume lo peor:
  // el stop primero, como en la prueba con el pasado). El resto sigue con la misma revisión.
  const stored = plan?.partial && !position.partial_taken_at ? plan.partial : null;
  const initialStop = position.initial_stop === null ? null : Number(position.initial_stop);
  const pending = stored ? partialPrice(stored, position.direction, entry, initialStop) : null;
  if (stored && pending !== null && partialUsable(position.direction, entry, position.target === null ? null : Number(position.target), pending)) {
    const before = checkExit(toState(position), range);
    const adverse = before !== null && before.reason !== "objetivo" && before.reason !== "objetivo_movil";
    if (!adverse && (long ? range.high >= pending : range.low <= pending)) {
      const pnl = await takePartialInDb(db, summary, position, pending, stored.fraction);
      // Otra revisión la tomó (o cerró la posición) mientras tanto: con estos datos viejos no se sigue.
      if (pnl === null) return;
      touched.add(position.portfolio_id);
      const margin = Number(position.margin);
      const released = money(margin * stored.fraction);
      position = {
        ...position,
        quantity: Number(position.quantity) * (1 - stored.fraction),
        margin: money(margin - released),
        margin_released: money(Number(position.margin_released ?? 0) + released),
        partial_taken_at: new Date(now).toISOString(),
        partial_pnl: money(pnl),
      };
    }
  }

  let exit = checkExit(toState(position), range);
  if (!exit && position.max_hold_until && new Date(position.max_hold_until).getTime() <= now) {
    exit = { reason: "tiempo", price: mark };
  }
  // Objetivo que se acerca con el tiempo: el escalón nuevo rige desde ahora, así que se compara
  // con el precio de este momento y no con todo el rango (ese se revisó con el objetivo anterior).
  if (!exit && plan?.targetSteps && position.target !== null) {
    const current = Number(position.target);
    const initial = position.initial_target === null ? current : Number(position.initial_target);
    const hoursHeld = (now - new Date(position.opened_at).getTime()) / HOUR;
    // Redondeado a 10 cifras para no arrastrar decimales de la aritmética de punto flotante
    // (así el objetivo guardado y el calculado coinciden en la revisión siguiente).
    const next = Number(targetAt(position.direction, entry, initial, plan.targetSteps, hoursHeld).toPrecision(10));
    const long = position.direction === "long";
    if (long ? next < current : next > current) {
      check(await db.rpc("advance_position_target", { p_position: position.id, p_target: next }), "acercar el objetivo");
      summary.targetsMoved.push({ positionId: position.id, symbol: position.symbol, target: next });
      if (long ? mark >= next : mark <= next) exit = { reason: "objetivo_movil", price: mark };
    }
  }
  if (exit) {
    // Los extremos hasta el cierre: los de antes y el precio de salida, no los de todo el rango (que
    // puede seguir después de salir; se asume lo peor, el stop primero, como en el resto). Si no se
    // pueden anotar, el cierre sigue igual: son sólo para medir.
    const storedMax = position.max_price === null ? entry : Number(position.max_price);
    const storedMin = position.min_price === null ? entry : Number(position.min_price);
    try {
      check(
        await db
          .from("positions")
          .update({ max_price: Math.max(storedMax, exit.price), min_price: Math.min(storedMin, exit.price) })
          .eq("id", position.id)
          .eq("status", "abierta"),
        "anotar los extremos",
      );
    } catch (error) {
      console.error(`Extremos de ${position.symbol}:`, error instanceof Error ? error.message : error);
    }
    if (await closeInDb(db, summary, position, exit.price, exit.reason)) touched.add(position.portfolio_id);
    return;
  }

  // Sin cierre: se mueve el stop según el plan con el rango ya revisado (nunca a favor dentro del mismo rango).
  const bestPrice = position.best_price === null ? entry : Number(position.best_price);
  const stop = position.stop === null ? null : Number(position.stop);
  if (plan) {
    const update = advanceStop({ direction: position.direction, entryPrice: entry, stop, bestPrice }, plan, range);
    // Después de la toma parcial, el stop del resto pasa a la entrada (cubriendo las comisiones).
    if (position.partial_taken_at) {
      const breakeven = long ? entry * (1 + 2 * TAKER_FEE_RATE) : entry * (1 - 2 * TAKER_FEE_RATE);
      const current = update.stop ?? (long ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY);
      if (long ? breakeven > current : breakeven < current) {
        update.stop = Number(breakeven.toPrecision(10));
        update.moved = "entrada";
      }
    }
    if (update.stop !== stop || update.bestPrice !== bestPrice) {
      check(
        await db.rpc("advance_position_stop", { p_position: position.id, p_stop: update.stop, p_best: update.bestPrice }),
        "mover el stop",
      );
      if (update.moved && update.stop !== null) {
        summary.stopsMoved.push({ positionId: position.id, symbol: position.symbol, stop: update.stop, kind: update.moved });
      }
    }
  }

  const pnl = unrealizedPnl(position.direction, Number(position.quantity), entry, mark);
  const update = db
    .from("positions")
    .update({ last_price: mark, unrealized_pnl: money(pnl), max_price: maxPrice, min_price: minPrice, updated_at: new Date(now).toISOString() })
    .eq("id", position.id)
    .eq("status", "abierta");
  // El resultado se calculó con el tamaño leído: si otra revisión tomó la parte entretanto, no se guarda
  // (la próxima revisión lo calcula con el tamaño nuevo).
  check(
    await (position.partial_taken_at === null ? update.is("partial_taken_at", null) : update.not("partial_taken_at", "is", null)),
    "actualizar la posición",
  );
  summary.updated++;
}

async function saveSnapshots(db: Db, summary: SyncSummary, portfolioIds: readonly string[] | undefined, everyMs: number, touched: Set<string>) {
  // Sólo los que existen (uno recién borrado haría fallar la foto de todos).
  const existing = portfolioIds
    ? (
        await Promise.all(
          chunks(portfolioIds, ID_CHUNK).map((part) =>
            allRows<{ id: string }>((from, to) => db.from("portfolios").select("id").in("id", part).order("id").range(from, to), "leer los portafolios"),
          ),
        )
      ).flat()
    : await allRows<{ id: string }>((from, to) => db.from("portfolios").select("id").order("id").range(from, to), "leer los portafolios");
  const ids = existing.map((p) => p.id);
  const since = new Date(Date.now() - everyMs).toISOString();

  // De a tandas de portafolios, y cada consulta de a páginas: una foto mal sumada queda para
  // siempre en el historial (la peor caída y las ligas la leen).
  for (const part of chunks(ids, ID_CHUNK)) {
    const recent = await allRows<{ portfolio_id: string }>(
      (from, to) =>
        db.from("portfolio_snapshots").select("portfolio_id").in("portfolio_id", part).gte("taken_at", since).order("portfolio_id").order("taken_at").range(from, to),
      "leer el historial",
    );
    const fresh = new Set(recent.map((r) => r.portfolio_id));
    const due = part.filter((id) => touched.has(id) || !fresh.has(id));
    if (due.length === 0) continue;

    const [openRows, ledgerRows] = await Promise.all([
      allRows<{ portfolio_id: string; margin: number; unrealized_pnl: number }>(
        (from, to) =>
          db.from("positions").select("portfolio_id, margin, unrealized_pnl").eq("status", "abierta").in("portfolio_id", due).order("id").range(from, to),
        "leer las posiciones abiertas",
      ),
      // Sumado en la base (una fila por portafolio y tipo de movimiento), no movimiento por movimiento.
      allRows<{ portfolio_id: string; amount: number }>(
        (from, to) => db.from("ledger_totals").select("portfolio_id, amount").in("portfolio_id", due).order("portfolio_id").order("kind").range(from, to),
        "leer el registro contable",
      ),
    ]);

    const rows = due.map((id) => {
      const cash = ledgerRows.filter((l) => l.portfolio_id === id).reduce((sum, l) => sum + Number(l.amount), 0);
      const mine = openRows
        .filter((p) => p.portfolio_id === id)
        .map((p) => ({ margin: Number(p.margin), unrealizedPnl: Number(p.unrealized_pnl) }));
      return {
        portfolio_id: id,
        equity: money(portfolioEquity(cash, mine)),
        cash: money(cash),
        margin_used: money(mine.reduce((sum, p) => sum + p.margin, 0)),
        unrealized_pnl: money(mine.reduce((sum, p) => sum + p.unrealizedPnl, 0)),
      };
    });
    check(await db.from("portfolio_snapshots").insert(rows), "guardar el historial del balance");
    summary.snapshots += rows.length;
  }
}

export async function syncPortfolios(db: Db, options: SyncOptions = {}): Promise<SyncSummary> {
  const { portfolioIds, minRefreshMs = 0, snapshotEveryMs = 15 * 60_000 } = options;
  const summary: SyncSummary = {
    executed: [],
    rejected: [],
    expired: [],
    waiting: [],
    closed: [],
    stopsMoved: [],
    targetsMoved: [],
    funding: [],
    partials: [],
    updated: 0,
    snapshots: 0,
  };
  if (portfolioIds && portfolioIds.length === 0) return summary;

  // De a páginas: con más de 1000 posiciones abiertas entre todos, sin paginar algunas nunca
  // revisarían su stop.
  const [orders, positions] = await Promise.all([
    allRows<OrderRow>((from, to) => {
      const query = db.from("orders").select("*").eq("status", "pendiente");
      return (portfolioIds ? query.in("portfolio_id", portfolioIds) : query).order("created_at").order("id").range(from, to);
    }, "leer las órdenes"),
    allRows<PositionRow>((from, to) => {
      const query = db.from("positions").select("*").eq("status", "abierta");
      return (portfolioIds ? query.in("portfolio_id", portfolioIds) : query).order("id").range(from, to);
    }, "leer las posiciones"),
  ]);

  const touched = new Set<string>();
  const symbols = [...orders.map((o) => o.symbol), ...positions.map((p) => p.symbol)];
  if (symbols.length > 0) {
    const marks = await getMarkPrices(symbols);
    await executeOrders(db, summary, orders, new Map(positions.map((p) => [p.id, p])), marks, touched);
    const closedNow = new Set(summary.closed.map((c) => c.positionId));
    await reviewPositions(db, summary, positions.filter((p) => !closedNow.has(p.id)), marks, minRefreshMs, touched);
  }
  await saveSnapshots(db, summary, portfolioIds, snapshotEveryMs, touched);
  return summary;
}

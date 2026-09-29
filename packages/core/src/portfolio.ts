import { liquidationPrice, maintenanceMarginRate } from "./leverage";
import type { Direction } from "./types";

// Portafolio simulado: contratos perpetuos lineales en USDT, margen aislado.
// Las comisiones imitan las de Binance Futures para una cuenta normal: 0,05 % por lado con
// órdenes de mercado (taker) y 0,02 % con órdenes límite que esperan en el libro (maker).
export const TAKER_FEE_RATE = 0.0005;
export const MAKER_FEE_RATE = 0.0002;

/**
 * Por qué se cerró una posición. "stop_movil" es un stop que ya se había movido (a la entrada
 * o siguiendo al precio), "objetivo_movil" es un objetivo que se acercó con el tiempo y
 * "tiempo" es el cierre por plazo máximo.
 */
export type CloseReason = "stop" | "stop_movil" | "objetivo" | "objetivo_movil" | "liquidacion" | "tiempo" | "manual";

export interface OpenPositionInput {
  symbol: string;
  direction: Direction;
  leverage: number;
  margin: number;
  price: number;
  /** Comisión de entrada. Por defecto la de una orden de mercado. */
  feeRate?: number;
}

export interface OpenedPosition {
  entryPrice: number;
  quantity: number;
  notional: number;
  liquidationPrice: number | null;
  fee: number;
}

export function openPosition(input: OpenPositionInput): OpenedPosition {
  if (!(input.margin > 0)) throw new RangeError("El margen debe ser mayor que 0");
  if (!(input.price > 0)) throw new RangeError("El precio debe ser mayor que 0");
  const notional = input.margin * input.leverage;
  return {
    entryPrice: input.price,
    quantity: notional / input.price,
    notional,
    liquidationPrice: liquidationPrice(input.price, input.leverage, input.direction, maintenanceMarginRate(input.symbol)),
    fee: notional * (input.feeRate ?? TAKER_FEE_RATE),
  };
}

/** Ganancia o pérdida no realizada de una posición al precio dado. */
export function unrealizedPnl(direction: Direction, quantity: number, entryPrice: number, price: number): number {
  const diff = price - entryPrice;
  return (direction === "long" ? diff : -diff) * quantity;
}

export interface PositionState {
  direction: Direction;
  entryPrice: number;
  quantity: number;
  margin: number;
  liquidationPrice: number | null;
  stop: number | null;
  target: number | null;
  /** Stop con que se abrió. Si el stop actual es otro, es porque se movió. */
  initialStop?: number | null;
  /** Objetivo con que se abrió. Si el actual es otro, es porque se acercó con el tiempo. */
  initialTarget?: number | null;
}

export interface PriceRange {
  high: number;
  low: number;
}

/**
 * ¿La posición se cerró dentro del rango de precios observado? Si dentro del mismo
 * rango se tocaron varios niveles, asume lo peor: liquidación antes que stop, y stop
 * antes que objetivo.
 */
export function checkExit(position: PositionState, range: PriceRange): { reason: CloseReason; price: number } | null {
  const { high, low } = range;
  const { liquidationPrice: liq, stop, target } = position;
  const stopMoved = stop !== null && position.initialStop != null && stop !== position.initialStop;
  const stopReason: CloseReason = stopMoved ? "stop_movil" : "stop";
  const targetMoved = target !== null && position.initialTarget != null && target !== position.initialTarget;
  const targetReason: CloseReason = targetMoved ? "objetivo_movil" : "objetivo";
  // Si todo el rango quedó más allá de un nivel (el precio lo saltó), se sale al precio más
  // cercano del rango y no al nivel: es lo que habría pasado con una orden real.
  if (position.direction === "long") {
    if (liq !== null && low <= liq) return { reason: "liquidacion", price: liq };
    if (stop !== null && low <= stop) return { reason: stopReason, price: Math.min(stop, high) };
    if (target !== null && high >= target) return { reason: targetReason, price: Math.max(target, low) };
  } else {
    if (liq !== null && high >= liq) return { reason: "liquidacion", price: liq };
    if (stop !== null && high >= stop) return { reason: stopReason, price: Math.max(stop, low) };
    if (target !== null && low <= target) return { reason: targetReason, price: Math.min(target, high) };
  }
  return null;
}

/**
 * Cómo se maneja una posición después de abrirla. Las distancias van en precio y se miden
 * desde la entrada, así sirven igual para una orden de mercado que para una límite.
 */
export interface ExitPlan {
  /** Mover el stop a la entrada cuando el precio avance esta distancia a favor. */
  breakevenAfter: number | null;
  /** Stop móvil: sigue al mejor precio a esta distancia... */
  trailDistance: number | null;
  /** ...desde que el precio avance esta distancia a favor (0 = desde el principio). */
  trailAfter: number | null;
  /** Cerrar si pasan estas horas sin tocar el stop ni el objetivo. */
  maxHoldHours: number | null;
  /** Objetivo que se acerca con el tiempo (ordenados por hora). */
  targetSteps: TargetStep[] | null;
  /**
   * Toma parcial: al llegar a este precio se cierra esta parte de la posición y el stop del resto
   * pasa a la entrada (como las salidas por etapas de Hummingbot o Superalgos). Opcional.
   */
  partial?: PartialExit | null;
}

export interface PartialExit {
  /** Precio fijo en que se toma la parte (por ejemplo, el objetivo 1 de la idea)... */
  price?: number | null;
  /**
   * ...o a cuántas veces lo arriesgado desde la entrada (1 = 1R). Se calcula con la entrada real,
   * que en una orden de mercado se conoce recién al ejecutarla.
   */
  atR?: number | null;
  /** Qué parte de la posición se cierra ahí (0,5 = la mitad). */
  fraction: number;
}

/** El precio de la toma parcial: el fijo, o `atR` veces lo arriesgado desde la entrada (null si no se puede calcular). */
export function partialPrice(partial: PartialExit, direction: Direction, entry: number, initialStop: number | null): number | null {
  if (partial.price != null && partial.price > 0) return partial.price;
  if (partial.atR != null && partial.atR > 0 && initialStop !== null && initialStop > 0) {
    const move = partial.atR * Math.abs(entry - initialStop);
    return direction === "long" ? entry + move : entry - move;
  }
  return null;
}

/**
 * Una toma parcial sirve si queda estrictamente entre la entrada y el objetivo de ahora, del lado
 * de la ganancia (si el objetivo se acercó más allá, llegar al objetivo cierra todo antes).
 */
export function partialUsable(direction: Direction, entry: number, target: number | null, price: number): boolean {
  const long = direction === "long";
  const beyondEntry = long ? price > entry : price < entry;
  const beforeTarget = target === null || (long ? price < target : price > target);
  return beyondEntry && beforeTarget;
}

/**
 * Un escalón del objetivo que se acerca con el tiempo, como la tabla minimal_roi de freqtrade:
 * mientras más dura la operación, menos ganancia se le pide para cerrarla.
 */
export interface TargetStep {
  /** Desde cuántas horas después de la entrada rige. */
  afterHours: number;
  /** Qué parte del camino al objetivo alcanza: 1 = el objetivo entero, 0 = cerrar apenas no pierda. */
  fraction: number;
}

export const NO_EXIT_PLAN: ExitPlan = { breakevenAfter: null, trailDistance: null, trailAfter: null, maxHoldHours: null, targetSteps: null };

/**
 * Los escalones estándar para un plazo máximo: desde un tercio del plazo alcanza con la mitad
 * del camino al objetivo y desde dos tercios, con cerrar sin pérdida.
 */
export function standardTargetSteps(maxHoldHours: number): TargetStep[] {
  return [
    { afterHours: maxHoldHours / 3, fraction: 0.5 },
    { afterHours: (2 * maxHoldHours) / 3, fraction: 0 },
  ];
}

/**
 * El objetivo que rige después de `hoursHeld` horas desde la entrada. Nunca queda más cerca
 * que el precio que cubre la comisión de ida y vuelta, ni más lejos que el objetivo inicial.
 */
export function targetAt(
  direction: Direction,
  entryPrice: number,
  initialTarget: number,
  steps: readonly TargetStep[],
  hoursHeld: number,
  feeRate = TAKER_FEE_RATE,
): number {
  let fraction = 1;
  for (const step of steps) if (hoursHeld >= step.afterHours) fraction = Math.min(fraction, step.fraction);
  if (fraction >= 1) return initialTarget;
  const long = direction === "long";
  const breakeven = entryPrice * (long ? 1 + 2 * feeRate : 1 - 2 * feeRate);
  const partial = entryPrice + Math.max(0, fraction) * (initialTarget - entryPrice);
  return long ? Math.min(initialTarget, Math.max(partial, breakeven)) : Math.max(initialTarget, Math.min(partial, breakeven));
}

export interface StopState {
  direction: Direction;
  entryPrice: number;
  stop: number | null;
  /** El precio más favorable desde la entrada (el más alto en un long, el más bajo en un short). */
  bestPrice: number;
}

export interface StopUpdate {
  stop: number | null;
  bestPrice: number;
  /** Qué movió el stop en esta revisión, si algo lo movió. */
  moved: "entrada" | "movil" | null;
}

/**
 * Avanza el stop según el plan con el rango de precios ya revisado. Se llama después de
 * checkExit, así un máximo y un mínimo del mismo rango nunca se usan a favor. El stop sólo
 * se acerca al precio, nunca se aleja. Al moverlo a la entrada se suma la comisión de ida y
 * vuelta para que el cierre no deje pérdida.
 */
export function advanceStop(position: StopState, plan: ExitPlan, range: PriceRange, feeRate = TAKER_FEE_RATE): StopUpdate {
  const long = position.direction === "long";
  const bestPrice = long ? Math.max(position.bestPrice, range.high) : Math.min(position.bestPrice, range.low);
  const favorable = long ? bestPrice - position.entryPrice : position.entryPrice - bestPrice;
  let stop = position.stop;
  let moved: StopUpdate["moved"] = null;
  const tighter = (candidate: number) => stop === null || (long ? candidate > stop : candidate < stop);

  if (plan.breakevenAfter !== null && favorable >= plan.breakevenAfter) {
    const breakeven = position.entryPrice * (long ? 1 + 2 * feeRate : 1 - 2 * feeRate);
    if (tighter(breakeven)) {
      stop = breakeven;
      moved = "entrada";
    }
  }
  if (plan.trailDistance !== null && favorable >= (plan.trailAfter ?? 0)) {
    const trailing = long ? bestPrice - plan.trailDistance : bestPrice + plan.trailDistance;
    if (tighter(trailing)) {
      stop = trailing;
      moved = "movil";
    }
  }
  return { stop, bestPrice, moved };
}

export interface ClosedPosition {
  exitPrice: number;
  /** Resultado de la operación. En una liquidación es la pérdida total del margen. */
  pnl: number;
  fee: number;
}

export function closePosition(position: PositionState, exitPrice: number, reason: CloseReason): ClosedPosition {
  if (reason === "liquidacion") return { exitPrice, pnl: -position.margin, fee: 0 };
  // En margen aislado nunca se pierde más que el margen puesto.
  const pnl = Math.max(unrealizedPnl(position.direction, position.quantity, position.entryPrice, exitPrice), -position.margin);
  return { exitPrice, pnl, fee: position.quantity * exitPrice * TAKER_FEE_RATE };
}

/**
 * Funding de un período: los contratos perpetuos cobran o pagan cada pocas horas según la
 * tasa. Con tasa positiva los long pagan a los short, y al revés. Devuelve lo que se suma
 * al saldo (negativo si la posición paga).
 */
export function fundingPayment(direction: Direction, quantity: number, markPrice: number, rate: number): number {
  const notional = quantity * markPrice;
  return (direction === "long" ? -1 : 1) * notional * rate;
}

/** Valor total del portafolio: efectivo + margen en posiciones abiertas + resultado no realizado. */
export function portfolioEquity(cash: number, open: ReadonlyArray<{ margin: number; unrealizedPnl: number }>): number {
  return open.reduce((sum, p) => sum + p.margin + p.unrealizedPnl, cash);
}

/** El funding reciente de un perpetuo: la tasa promedio de los últimos cobros y cada cuántas horas se cobra. */
export interface RecentFunding {
  avgRate: number;
  intervalHours: number;
}

/**
 * Lo que costaría el funding de mantener una posición `days` días con la tasa promedio reciente, en
 * US$: positivo si la pagas, negativo si la cobras. Con la tasa positiva pagan los longs y cobran
 * los shorts (y al revés); se cobra sobre el tamaño de la posición, no sobre el margen.
 */
export function fundingCost(direction: Direction, notional: number, funding: RecentFunding, days: number): number {
  const periods = (days * 24) / Math.max(1, funding.intervalHours);
  const sign = direction === "long" ? 1 : -1;
  return sign * notional * funding.avgRate * periods;
}

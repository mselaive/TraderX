import { liquidationPrice, maintenanceMarginRate } from "./leverage";
import { TAKER_FEE_RATE, advanceStop, checkExit, partialPrice, partialUsable, standardTargetSteps, targetAt, type ExitPlan } from "./portfolio";
import { outcomeStats, type OutcomeStats } from "./stats";
import {
  STRATEGIES,
  STRATEGY_WARMUP,
  buildStrategyContext,
  strategyExitPlan,
  strategyLevels,
  strategySignal,
  type ExitRules,
  type StrategyContext,
  type StrategyId,
} from "./strategies";
import type { Candle, Direction } from "./types";

// Prueba con el pasado (backtesting): recorre las velas diarias una por una como si fuera
// cada día, sin mirar el futuro. Los supuestos son los de los bots de trading serios:
//   * la señal se ve al cierre de la vela y se entra en la apertura de la siguiente;
//   * dentro de una vela no se sabe qué llegó primero, así que se asume lo peor: el stop
//     antes que el objetivo, y el stop se mueve recién en la vela siguiente;
//   * el objetivo que se acerca con el tiempo cambia al abrir cada vela (nunca durante);
//   * si el precio abre más allá del stop o del objetivo, se sale a la apertura (no al nivel);
//   * se cobran las comisiones de entrada y salida y el funding de cada período;
//   * una operación a la vez por moneda y sin apalancamiento (los % son del precio).

export type BacktestExitReason = "stop" | "stop_movil" | "objetivo" | "objetivo_movil" | "tiempo" | "liquidacion";

export interface BacktestTrade {
  direction: Direction;
  /** Apertura de la vela de la señal (ms). */
  signalTime: number;
  /** Apertura de la vela de entrada (ms). */
  entryTime: number;
  entryPrice: number;
  /** Stop inicial. */
  stop: number;
  /** Objetivo inicial. */
  target: number;
  /** Cierre de la vela de salida (ms). */
  exitTime: number;
  exitPrice: number;
  reason: BacktestExitReason;
  /** Días (velas) dentro de la operación, contando la de entrada. */
  bars: number;
  /** Resultado neto en % del precio de entrada: movimiento − comisiones ± funding. */
  returnPct: number;
  /** Resultado en veces lo arriesgado hasta el stop inicial. */
  rMultiple: number;
  feesPct: number;
  fundingPct: number;
  /** Si tomó una parte antes de cerrar: a qué precio, cuándo y qué parte (el resultado ya la incluye). */
  partial?: { price: number; time: number; fraction: number };
}

/** Operación que la prueba todavía tiene abierta en la última vela. */
export interface OpenBacktestTrade {
  direction: Direction;
  signalTime: number;
  entryTime: number;
  entryPrice: number;
  initialStop: number;
  stop: number;
  /** Objetivo actual (se acerca con el tiempo si el plan lo pide). */
  target: number;
  bars: number;
  unrealizedPct: number;
}

export interface FundingEvent {
  time: number;
  rate: number;
}

export interface BacktestOptions {
  feeRate?: number;
  /** Historial de funding (ordenado por fecha). Sin esto, la prueba no cobra funding. */
  funding?: readonly FundingEvent[];
  /** Sólo para estrategias: probar con el objetivo que se acerca con el tiempo (los escalones estándar de su plazo). */
  shrinkingTarget?: boolean;
  /** Sólo para estrategias: otras reglas de salida (por ejemplo, el stop más lejos) en vez de las suyas. */
  exits?: ExitRules;
  /** Sólo para estrategias: los indicadores ya calculados de estas velas (para no repetirlos en cada prueba). */
  context?: StrategyContext;
  /** Sólo para estrategias: tomar esta parte de la posición al avanzar `atR` veces lo arriesgado. */
  partial?: { atR: number; fraction: number };
  /** Sólo para estrategias: un filtro más para la señal del día (por ejemplo, que vaya a favor de BTC). */
  allow?: (direction: Direction, day: number) => boolean;
}

export interface BacktestResult {
  trades: BacktestTrade[];
  open: OpenBacktestTrade | null;
  /** Señal al cierre de la última vela (para entrar hoy), aunque la prueba tenga una operación abierta. */
  lastSignal: Direction | null;
}

interface Active {
  direction: Direction;
  signalTime: number;
  entryIndex: number;
  entryPrice: number;
  initialStop: number;
  stop: number;
  initialTarget: number;
  target: number;
  bestPrice: number;
  liquidation: number | null;
  plan: ExitPlan;
  /** Precio y parte de la toma parcial, ya calculados con la entrada (null si no hay o no sirve). */
  partialPrice: number | null;
  partialFraction: number;
  /** La parte ya tomada (ver ExitPlan.partial): su resultado, en % del precio de entrada. */
  partialTaken: { returnPct: number; feesPct: number; fundingPct: number; price: number; time: number } | null;
}

const HOUR = 3_600_000;

/** Suma de las tasas de funding entre dos momentos (excluye el inicio, incluye el final). */
function fundingBetween(events: readonly FundingEvent[], from: number, to: number): number {
  let sum = 0;
  for (const event of events) {
    if (event.time > to) break;
    if (event.time > from) sum += event.rate;
  }
  return sum;
}

/** Stop y objetivo iniciales de una entrada, y el plan para mover el stop después. */
export interface EntrySetup {
  stop: number;
  target: number;
  plan: ExitPlan;
}

/** Las reglas que recorre la simulación. Una estrategia se traduce a esto. */
export interface SimulationRules {
  /** Primera vela en que puede haber señal. */
  warmup: number;
  /** Cierre por tiempo: velas máximas dentro de una operación. */
  maxBars: number;
  /** ¿Hay señal al cierre de la vela i? Sólo puede mirar velas hasta la i. */
  signal: (i: number) => Direction | null;
  /** Stop, objetivo y plan para una entrada a `entryPrice` por la señal de la vela i (null = no entrar). */
  setup: (i: number, direction: Direction, entryPrice: number) => EntrySetup | null;
}

/** Prueba de una estrategia con reglas en las velas de una moneda. */
export function backtestStrategy(symbol: string, candles: readonly Candle[], id: StrategyId, options: BacktestOptions = {}): BacktestResult {
  const ctx = options.context ?? buildStrategyContext(candles);
  const exits = options.exits ?? STRATEGIES[id].exits;
  return simulateTrades(
    symbol,
    candles,
    {
      warmup: STRATEGY_WARMUP,
      maxBars: exits.maxBars,
      signal: (i) => {
        const direction = strategySignal(id, ctx, i);
        return direction && options.allow && !options.allow(direction, candles[i]!.openTime) ? null : direction;
      },
      setup: (i, direction, entryPrice) => {
        const levels = strategyLevels(id, ctx, i, direction, entryPrice, exits);
        if (!levels) return null;
        const plan = strategyExitPlan(id, levels, exits);
        if (options.shrinkingTarget && plan.maxHoldHours !== null) plan.targetSteps = standardTargetSteps(plan.maxHoldHours);
        if (options.partial) plan.partial = { atR: options.partial.atR, fraction: options.partial.fraction };
        return { stop: levels.stop, target: levels.target, plan };
      },
    },
    options,
  );
}

/** El motor de la prueba: recorre las velas con las reglas dadas (ver los supuestos arriba). */
export function simulateTrades(symbol: string, candles: readonly Candle[], rules: SimulationRules, options: BacktestOptions = {}): BacktestResult {
  const feeRate = options.feeRate ?? TAKER_FEE_RATE;
  const funding = options.funding ?? [];
  const maxBars = rules.maxBars;
  const mmr = maintenanceMarginRate(symbol);
  const n = candles.length;
  const trades: BacktestTrade[] = [];
  let pos: Active | null = null;

  /** `when`: en qué parte de la vela se salió (en la apertura por un salto, durante la vela o al cierre). */
  const close = (p: Active, i: number, price: number, reason: BacktestExitReason, when: "apertura" | "durante" | "cierre") => {
    const candle = candles[i]!;
    const sign = p.direction === "long" ? 1 : -1;
    const grossPct = (sign * (price - p.entryPrice) * 100) / p.entryPrice;
    const feesPct = feeRate * 100 * (1 + price / p.entryPrice);
    // Si salió durante la vela no se sabe a qué hora: se cobra el funding hasta la mitad del día.
    const exitTime =
      when === "apertura" ? candle.openTime : when === "cierre" ? candle.closeTime : candle.openTime + (candle.closeTime - candle.openTime) / 2;
    const fundingPct = -sign * fundingBetween(funding, candles[p.entryIndex]!.openTime, exitTime) * 100;
    // Con una toma parcial, el resultado es la mezcla de la parte tomada y del resto.
    const part = p.partialTaken;
    const f = part ? p.partialFraction : 0;
    const mix = (taken: number, rest: number) => f * taken + (1 - f) * rest;
    const returnPct = part ? mix(part.returnPct, grossPct - feesPct + fundingPct) : grossPct - feesPct + fundingPct;
    const riskPct = (Math.abs(p.entryPrice - p.initialStop) * 100) / p.entryPrice;
    trades.push({
      direction: p.direction,
      signalTime: p.signalTime,
      entryTime: candles[p.entryIndex]!.openTime,
      entryPrice: p.entryPrice,
      stop: p.initialStop,
      target: p.initialTarget,
      exitTime,
      exitPrice: price,
      reason,
      bars: i - p.entryIndex + 1,
      returnPct,
      rMultiple: riskPct > 0 ? returnPct / riskPct : 0,
      feesPct: part ? mix(part.feesPct, feesPct) : feesPct,
      fundingPct: part ? mix(part.fundingPct, fundingPct) : fundingPct,
      ...(part ? { partial: { price: part.price, time: part.time, fraction: f } } : {}),
    });
  };

  /** Toma la parte del plan (ver ExitPlan.partial) a este precio. El resto sigue abierto. */
  const takePartial = (p: Active, i: number, price: number, when: "apertura" | "durante") => {
    const candle = candles[i]!;
    const sign = p.direction === "long" ? 1 : -1;
    const grossPct = (sign * (price - p.entryPrice) * 100) / p.entryPrice;
    const feesPct = feeRate * 100 * (1 + price / p.entryPrice);
    const time = when === "apertura" ? candle.openTime : candle.openTime + (candle.closeTime - candle.openTime) / 2;
    const fundingPct = -sign * fundingBetween(funding, candles[p.entryIndex]!.openTime, time) * 100;
    p.partialTaken = { returnPct: grossPct - feesPct + fundingPct, feesPct, fundingPct, price, time };
  };

  for (let i = Math.max(1, rules.warmup); i < n; i++) {
    if (pos) {
      const candle = candles[i]!;
      const long = pos.direction === "long";
      if (pos.plan.targetSteps) {
        const hoursHeld = (candle.openTime - candles[pos.entryIndex]!.openTime) / HOUR;
        pos.target = targetAt(pos.direction, pos.entryPrice, pos.initialTarget, pos.plan.targetSteps, hoursHeld, feeRate);
      }
      const targetReason = pos.target === pos.initialTarget ? "objetivo" : "objetivo_movil";
      // La toma parcial pendiente, si todavía queda antes del objetivo (que pudo acercarse con el tiempo).
      const pending =
        pos.partialPrice !== null && !pos.partialTaken && partialUsable(pos.direction, pos.entryPrice, pos.target, pos.partialPrice) ? pos.partialPrice : null;
      const reaches = (price: number, extreme: number) => (long ? extreme >= price : extreme <= price);
      let exit: { reason: BacktestExitReason; price: number; when: "apertura" | "durante" | "cierre" } | null = null;
      if (long ? candle.open <= pos.stop : candle.open >= pos.stop) {
        exit = { reason: pos.stop === pos.initialStop ? "stop" : "stop_movil", price: candle.open, when: "apertura" };
      } else if (long ? candle.open >= pos.target : candle.open <= pos.target) {
        // Abrió más allá del objetivo: si también pasó la toma parcial, la parte sale a la apertura.
        if (pending !== null && reaches(pending, candle.open)) takePartial(pos, i, candle.open, "apertura");
        exit = { reason: targetReason, price: candle.open, when: "apertura" };
      } else {
        // Abrió más allá de la toma parcial: se toma a la apertura (mejor precio que el pedido).
        if (pending !== null && reaches(pending, candle.open)) takePartial(pos, i, candle.open, "apertura");
        const hit = checkExit(
          {
            direction: pos.direction,
            entryPrice: pos.entryPrice,
            quantity: 1,
            margin: pos.entryPrice,
            liquidationPrice: pos.liquidation,
            stop: pos.stop,
            target: pos.target,
            initialStop: pos.initialStop,
            initialTarget: pos.initialTarget,
          },
          candle,
        );
        if (hit && hit.reason !== "manual") {
          // Si llegó al objetivo, pasó antes por la toma parcial. Si tocó el stop, se asume lo peor:
          // el stop primero, sin tomar la parte.
          const favorable = hit.reason === "objetivo" || hit.reason === "objetivo_movil";
          if (favorable && pending !== null && !pos.partialTaken) takePartial(pos, i, pending, "durante");
          exit = { reason: hit.reason as BacktestExitReason, price: hit.price, when: "durante" };
        } else if (pending !== null && !pos.partialTaken && reaches(pending, long ? candle.high : candle.low)) {
          takePartial(pos, i, pending, "durante");
        }
      }
      if (!exit && i - pos.entryIndex + 1 >= maxBars) exit = { reason: "tiempo", price: candle.close, when: "cierre" };

      if (exit) {
        close(pos, i, exit.price, exit.reason, exit.when);
        pos = null;
        // Sin `continue`: la misma vela puede dar la señal de la operación siguiente.
      } else {
        const update = advanceStop({ direction: pos.direction, entryPrice: pos.entryPrice, stop: pos.stop, bestPrice: pos.bestPrice }, pos.plan, candle, feeRate);
        pos.bestPrice = update.bestPrice;
        if (update.stop !== null) pos.stop = update.stop;
        // Después de la toma parcial, el stop del resto pasa a la entrada (cubriendo las comisiones).
        if (pos.partialTaken) {
          const breakeven = long ? pos.entryPrice * (1 + 2 * feeRate) : pos.entryPrice * (1 - 2 * feeRate);
          pos.stop = long ? Math.max(pos.stop, breakeven) : Math.min(pos.stop, breakeven);
        }
        continue;
      }
    }

    if (i >= n - 1) break;
    const direction = rules.signal(i);
    if (!direction) continue;
    const entryPrice = candles[i + 1]!.open;
    const setup = rules.setup(i, direction, entryPrice);
    if (!setup) continue;
    pos = {
      direction,
      signalTime: candles[i]!.openTime,
      entryIndex: i + 1,
      entryPrice,
      initialStop: setup.stop,
      stop: setup.stop,
      initialTarget: setup.target,
      target: setup.target,
      bestPrice: entryPrice,
      liquidation: liquidationPrice(entryPrice, 1, direction, mmr),
      plan: setup.plan,
      partialPrice: setup.plan.partial ? partialPrice(setup.plan.partial, direction, entryPrice, setup.stop) : null,
      partialFraction: setup.plan.partial?.fraction ?? 0,
      partialTaken: null,
    };
  }

  const last = candles[n - 1];
  const open: OpenBacktestTrade | null =
    pos && last
      ? {
          direction: pos.direction,
          signalTime: pos.signalTime,
          entryTime: candles[pos.entryIndex]!.openTime,
          entryPrice: pos.entryPrice,
          initialStop: pos.initialStop,
          stop: pos.stop,
          target: pos.target,
          bars: n - pos.entryIndex,
          unrealizedPct: ((pos.direction === "long" ? 1 : -1) * (last.close - pos.entryPrice) * 100) / pos.entryPrice,
        }
      : null;

  return { trades, open, lastSignal: n > rules.warmup ? rules.signal(n - 1) : null };
}

/** Estadísticas de operaciones de una prueba (los resultados en % del precio). */
export function backtestStats(trades: readonly BacktestTrade[]): OutcomeStats {
  return outcomeStats(trades.map((t) => ({ value: t.returnPct, r: t.rMultiple, reason: t.reason, bars: t.bars })));
}

export interface YearResult {
  year: number;
  trades: number;
  winRatePct: number | null;
  avgPct: number | null;
  totalPct: number;
}

/** Resultado por año (según el año de salida): muestra si la estrategia sólo funcionó en una época. */
export function yearlyBreakdown(trades: readonly BacktestTrade[]): YearResult[] {
  const byYear = new Map<number, BacktestTrade[]>();
  for (const trade of trades) {
    const year = new Date(trade.exitTime).getUTCFullYear();
    byYear.set(year, [...(byYear.get(year) ?? []), trade]);
  }
  return [...byYear.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, list]) => {
      const stats = backtestStats(list);
      return { year, trades: stats.trades, winRatePct: stats.winRatePct, avgPct: stats.avg, totalPct: stats.total };
    });
}

export type EvidenceLevel = "solida" | "debil" | "negativa" | "insuficiente";

export const MIN_TRADES_FOR_EVIDENCE = 15;

/**
 * Qué tan confiable es el resultado de la prueba:
 *   * insuficiente: muy pocas operaciones para concluir algo;
 *   * negativa: en promedio perdió plata (con comisiones y funding);
 *   * sólida: ganó con margen (factor de ganancia de 1,25 o más) y no perdió en el último año;
 *   * débil: ganó, pero por poco o no en el último año.
 */
export function evidenceLevel(all: OutcomeStats, lastYear: OutcomeStats, minTrades = MIN_TRADES_FOR_EVIDENCE): EvidenceLevel {
  if (all.trades < minTrades) return "insuficiente";
  if ((all.avg ?? 0) <= 0 || (all.profitFactor !== null && all.profitFactor < 1)) return "negativa";
  const recentOk = lastYear.trades < 5 || (lastYear.avg ?? 0) > 0;
  if ((all.profitFactor === null || all.profitFactor >= 1.25) && recentOk) return "solida";
  return "debil";
}

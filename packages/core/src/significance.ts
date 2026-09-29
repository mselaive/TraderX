import { simulateTrades, type BacktestOptions, type BacktestTrade } from "./backtest";
import { clusteredEdge } from "./clustered";
import { STRATEGIES, STRATEGY_WARMUP, strategyExitPlan, strategyLevels, type ExitRules, type StrategyContext, type StrategyId } from "./strategies";
import type { Candle, Direction } from "./types";

// Dos pruebas de robustez sacadas de Jesse (otro bot de trading de código abierto):
//   * ¿Suerte o señal? ("Rule Significance Testing"): la misma estrategia, con las mismas salidas,
//     pero entrando en días al azar. Si no le gana con claridad al azar, lo que gana viene de las
//     salidas o de que el mercado subió, no de la señal.
//   * Qué aguantar (Monte Carlo por orden de operaciones): las mismas operaciones en otro orden.
//     La peor racha y la peor caída reales dependen del orden en que llegaron; con miles de órdenes
//     posibles se ve qué tan malo puede ponerse con la misma estrategia.

/** Generador de números al azar con semilla (mulberry32): la misma semilla da siempre lo mismo. */
export function seededRandom(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Un número fijo a partir de un texto (FNV-1a), para dar una semilla distinta a cada moneda. */
function hashText(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/** En qué velas la estrategia aceptaría entrar en cada dirección (sus niveles tienen sentido ese día). */
export interface EntryAcceptance {
  long: boolean[];
  short: boolean[];
}

/**
 * Algunas estrategias sólo aceptan ciertos días (por ejemplo, con el objetivo en la media, la media
 * tiene que quedar lejos del precio). Se calcula una vez por moneda y sirve para todos los sorteos.
 */
export function entryAcceptance(
  id: StrategyId,
  candles: readonly Candle[],
  ctx: StrategyContext,
  exits = STRATEGIES[id].exits,
): EntryAcceptance {
  const n = candles.length;
  const long = new Array<boolean>(n).fill(false);
  const short = new Array<boolean>(n).fill(false);
  // Con el objetivo en el mástil de la bandera, cualquier día sirve: al azar se usan objetivos en ATR.
  const rules: ExitRules = exits.target.kind === "mastil" ? { ...exits, target: { kind: "atr", atr: 3 } } : exits;
  for (let i = STRATEGY_WARMUP; i < n - 1; i++) {
    const entry = candles[i + 1]!.open;
    long[i] = strategyLevels(id, ctx, i, "long", entry, rules) !== null;
    short[i] = strategyLevels(id, ctx, i, "short", entry, rules) !== null;
  }
  return { long, short };
}

/**
 * El objetivo de la bandera es el largo de su mástil, y un día al azar no tiene mástil: las entradas
 * al azar usan los objetivos de las operaciones de la estrategia (medidos en ATR), sorteando uno
 * para cada entrada. Así tienen las mismas salidas que la estrategia, que es lo que se compara.
 */
function referenceTargetAtrs(reference: readonly BacktestTrade[], stopAtr: number): number[] {
  return reference.flatMap((t) => {
    const atrValue = Math.abs(t.entryPrice - t.stop) / stopAtr;
    const distance = Math.abs(t.target - t.entryPrice);
    return atrValue > 0 && distance > 0 ? [distance / atrValue] : [];
  });
}

/**
 * La estrategia con sus mismas salidas, pero entrando en días al azar. Entra más o menos la misma
 * cantidad de veces que la estrategia en esa moneda (`reference`) y con la misma proporción de
 * long y short, así la comparación no premia ni castiga el sesgo del mercado. Sólo entra en días
 * que la estrategia aceptaría (ver entryAcceptance), y la frecuencia lo compensa.
 */
export function randomEntryBacktest(
  symbol: string,
  candles: readonly Candle[],
  id: StrategyId,
  ctx: StrategyContext,
  reference: readonly BacktestTrade[],
  seed: number,
  options: BacktestOptions = {},
  acceptance?: EntryAcceptance,
): BacktestTrade[] {
  if (reference.length === 0) return [];
  const exits = options.exits ?? STRATEGIES[id].exits;
  const accepted = acceptance ?? entryAcceptance(id, candles, ctx, exits);
  const n = candles.length;
  const longShare = reference.filter((t) => t.direction === "long").length / reference.length;
  // Días en que se puede entrar, sin contar los que la estrategia pasó dentro de una operación,
  // y qué parte de ellos aceptaría la estrategia (según la dirección que salga en el sorteo).
  const eligible = Math.max(0, n - 1 - STRATEGY_WARMUP);
  let acceptedWeight = 0;
  for (let i = STRATEGY_WARMUP; i < n - 1; i++) {
    acceptedWeight += longShare * (accepted.long[i] ? 1 : 0) + (1 - longShare) * (accepted.short[i] ? 1 : 0);
  }
  const acceptedShare = eligible > 0 ? acceptedWeight / eligible : 0;
  const busy = reference.reduce((sum, t) => sum + t.bars, 0);
  const rate = Math.min(1, reference.length / Math.max(1, (eligible - busy) * acceptedShare));
  const random = seededRandom(hashText(`${seed}|${symbol}|${id}`));
  // Se sortea de antemano cada vela: la señal de una vela no depende de cuántas veces se consultó.
  const draws: Array<Direction | null> = Array.from({ length: n }, (_, i) => {
    const enter = random() < rate;
    const direction: Direction = random() < longShare ? "long" : "short";
    return enter && accepted[direction][i] ? direction : null;
  });
  const targetAtrs = exits.target.kind === "mastil" ? referenceTargetAtrs(reference, exits.stopAtr) : null;
  if (targetAtrs && targetAtrs.length === 0) return [];
  const targetDraws = targetAtrs ? Array.from({ length: n }, () => targetAtrs[Math.floor(random() * targetAtrs.length)]!) : null;
  return simulateTrades(
    symbol,
    candles,
    {
      warmup: STRATEGY_WARMUP,
      maxBars: exits.maxBars,
      signal: (i) => draws[i] ?? null,
      setup: (i, direction, entryPrice) => {
        const rules: ExitRules = targetDraws ? { ...exits, target: { kind: "atr", atr: targetDraws[i]! } } : exits;
        const levels = strategyLevels(id, ctx, i, direction, entryPrice, rules);
        return levels ? { stop: levels.stop, target: levels.target, plan: strategyExitPlan(id, levels, rules) } : null;
      },
    },
    options,
  ).trades;
}

export interface SignificanceResult {
  runs: number;
  strategyAvgPct: number;
  /** Promedio por operación de las entradas al azar: el sorteo del medio y el rango de 90 de cada 100. */
  randomAvgPct: { p5: number; p50: number; p95: number };
  /** Operaciones al azar por sorteo, en promedio (para ver que se comparan cantidades parecidas). */
  randomTrades: number;
  /** Sorteos en que la estrategia promedió más por operación que las entradas al azar. */
  beatsRuns: number;
  /**
   * La certeza de que le gana al azar (de 0 a 100), contando juntas las operaciones que entran en una
   * misma semana: los sorteos las tratan como independientes y dan una certeza de más. Es la que
   * decide si la estrategia da ideas (las pruebas anteriores no la tienen).
   */
  confidencePct?: number;
  /** En cuántas semanas distintas entraron las operaciones de la estrategia. */
  periods?: number;
}

/** Las operaciones que entran en una misma semana cuentan juntas al medir la certeza. */
export const SIGNIFICANCE_CLUSTER_DAYS = 7;

const percentile = (sorted: readonly number[], p: number): number => {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[index]!;
};

/**
 * Junta los sorteos al azar (el promedio por operación y cuántas hubo en cada uno) contra la
 * estrategia. Con sus operaciones, mide además la certeza contando juntas las de una misma semana
 * (contra el promedio de todas las operaciones al azar).
 */
export function summarizeSignificance(
  strategyAvgPct: number,
  randomRuns: ReadonlyArray<{ avgPct: number; trades: number }>,
  trades?: ReadonlyArray<Pick<BacktestTrade, "entryTime" | "returnPct">>,
): SignificanceResult | null {
  const valid = randomRuns.filter((r) => r.trades > 0 && Number.isFinite(r.avgPct));
  if (valid.length === 0 || !Number.isFinite(strategyAvgPct)) return null;
  const sorted = valid.map((r) => r.avgPct).sort((a, b) => a - b);
  const randomTotal = valid.reduce((sum, r) => sum + r.trades, 0);
  const randomMean = valid.reduce((sum, r) => sum + r.avgPct * r.trades, 0) / randomTotal;
  const test =
    trades && trades.length > 0
      ? clusteredEdge(
          trades.map((t) => ({ time: t.entryTime, excess: t.returnPct - randomMean })),
          SIGNIFICANCE_CLUSTER_DAYS * 86_400_000,
        )
      : null;
  return {
    runs: valid.length,
    strategyAvgPct,
    randomAvgPct: { p5: percentile(sorted, 0.05), p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95) },
    randomTrades: randomTotal / valid.length,
    beatsRuns: valid.filter((r) => strategyAvgPct > r.avgPct).length,
    ...(test ? { confidencePct: test.confidencePct, periods: test.periods } : {}),
  };
}

export interface ShuffleResult {
  runs: number;
  /** Parte del portafolio en cada operación (una tras otra, reinvirtiendo). */
  stakeFraction: number;
  /** La peor racha de pérdidas seguidas: la real, la típica y la que no se pasa en 95 de cada 100 órdenes. */
  lossStreak: { actual: number; p50: number; p95: number };
  /** La peor caída (%), igual. */
  drawdownPct: { actual: number; p50: number; p95: number };
}

function worstRun(returnsPct: readonly number[], stakeFraction: number): { streak: number; drawdown: number } {
  let streak = 0;
  let worstStreak = 0;
  let equity = 1;
  let peak = 1;
  let worstDrawdown = 0;
  for (const r of returnsPct) {
    streak = r <= 0 ? streak + 1 : 0;
    worstStreak = Math.max(worstStreak, streak);
    equity *= 1 + (stakeFraction * r) / 100;
    peak = Math.max(peak, equity);
    worstDrawdown = Math.max(worstDrawdown, peak > 0 ? ((peak - equity) / peak) * 100 : 0);
  }
  return { streak: worstStreak, drawdown: worstDrawdown };
}

/**
 * Las mismas operaciones (en % del precio, en el orden en que cerraron) barajadas muchas veces: qué
 * racha de pérdidas y qué caída hay que estar dispuesto a aguantar con la misma estrategia.
 */
export function shuffleTrades(
  returnsPct: readonly number[],
  options: { runs?: number; stakeFraction?: number; seed?: number } = {},
): ShuffleResult | null {
  if (returnsPct.length < 2) return null;
  const runs = options.runs ?? 1000;
  const stakeFraction = options.stakeFraction ?? 0.2;
  const random = seededRandom(options.seed ?? 1);
  const actual = worstRun(returnsPct, stakeFraction);
  const streaks: number[] = [];
  const drawdowns: number[] = [];
  const order = [...returnsPct];
  for (let run = 0; run < runs; run++) {
    // Fisher–Yates.
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const result = worstRun(order, stakeFraction);
    streaks.push(result.streak);
    drawdowns.push(result.drawdown);
  }
  streaks.sort((a, b) => a - b);
  drawdowns.sort((a, b) => a - b);
  return {
    runs,
    stakeFraction,
    lossStreak: { actual: actual.streak, p50: percentile(streaks, 0.5), p95: percentile(streaks, 0.95) },
    drawdownPct: { actual: actual.drawdown, p50: percentile(drawdowns, 0.5), p95: percentile(drawdowns, 0.95) },
  };
}

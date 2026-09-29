import {
  DEFAULT_PROTECTIONS,
  STRATEGIES,
  STRATEGY_IDS,
  STRATEGY_WARMUP,
  backtestStats,
  backtestStrategy,
  btcRegime,
  buildStrategyContext,
  compareProtections,
  compoundedCurve,
  entryAcceptance,
  randomEntryBacktest,
  recentPatterns,
  resultsBySentiment,
  riskOfRuin,
  RUIN_RISK_LEVELS,
  shuffleTrades,
  summarizeSignificance,
  describeSignal,
  evidenceLevel,
  fmt,
  fmtPrice,
  maxDrawdownPct,
  scaledExits,
  simulatePortfolioRange,
  strategyExitPlan,
  studyPatterns,
  strategyLevels,
  withMarket,
  yearlyBreakdown,
  type BacktestTrade,
  type Candle,
  type Direction,
  type EvidenceLevel,
  type ExitPlan,
  type FundingEvent,
  type IdeaDraft,
  type OpenBacktestTrade,
  type OutcomeStats,
  type PatternHorizonStat,
  type PatternReport,
  type PatternStudy,
  type StrategyId,
  type YearResult,
  type CoinRun,
  type EvidenceStats,
  type PairVerdict,
  type RuinResult,
  type SensitivityCell,
  type StrategyIdeaMeta,
  type StrategyReport,
  type StrategySummary,
  type StrategyVariant,
  type TodaySignal,
} from "@tradex/core";

export type { CoinRun, EvidenceStats, StrategyIdeaMeta, StrategyReport, StrategySummary, TodaySignal } from "@tradex/core";

// Estrategias con reglas y su prueba con el pasado. Todo esto es código: no usa la IA.
// Por cada moneda y estrategia: la prueba completa (con comisiones y funding), el resumen por
// año y la señal de hoy. Por estrategia: el resultado sumando todas las monedas, que es la
// evidencia principal (en una sola moneda suele haber pocas operaciones).

const DAY = 86_400_000;
const YEAR = 365 * DAY;
/** Operaciones que se guardan por moneda para los gráficos (las más recientes). */
const TRADES_KEPT = 50;
/** Historia mínima de una moneda para probar estrategias en ella. */
export const MIN_HISTORY_DAYS = 260;
/** Si el precio ya se alejó de la entrada más que esto (en ATR), la señal se descarta. */
const MAX_CHASE_ATR = 0.75;
/** Prueba de sensibilidad: el stop y el objetivo un 25 % más cerca, iguales y un 25 % más lejos. */
const SENSITIVITY_FACTORS = [0.75, 1, 1.25] as const;

export interface StrategyInput {
  symbol: string;
  baseAsset: string;
  candles: readonly Candle[];
  funding: readonly FundingEvent[];
  verdict: PairVerdict;
  lastPrice: number;
}

const round = (value: number, digits = 4) => Number(value.toFixed(digits));

function roundTrade(t: BacktestTrade): BacktestTrade {
  return {
    ...t,
    entryPrice: Number(t.entryPrice.toPrecision(8)),
    stop: Number(t.stop.toPrecision(8)),
    target: Number(t.target.toPrecision(8)),
    exitPrice: Number(t.exitPrice.toPrecision(8)),
    returnPct: round(t.returnPct),
    rMultiple: round(t.rMultiple, 3),
    feesPct: round(t.feesPct),
    fundingPct: round(t.fundingPct),
  };
}

/** Puntaje para elegir entre señales de la misma moneda: primero la evidencia, después el promedio. */
function signalScore(summary: StrategySummary, run: CoinRun): number {
  const level = { solida: 3, debil: 2, insuficiente: 1, negativa: 0 } as const;
  return level[summary.evidence] * 100 + level[run.evidence] * 10 + (summary.stats.avg ?? 0);
}

/**
 * Prueba las estrategias en todas las monedas y revisa las señales de hoy. Con el historial del
 * Fear & Greed, mide también cómo le va a cada una según el sentimiento del día de la señal. Mide
 * además los patrones de velas y banderas contra el azar.
 */
export function buildStrategyReport(inputs: readonly StrategyInput[], now = Date.now(), fearGreed?: ReadonlyMap<number, number>): StrategyReport {
  const runs: CoinRun[] = [];
  // La misma prueba con el objetivo que se acerca con el tiempo: sólo para comparar, no se guarda por moneda.
  const shrinking: VariantRun[] = [];
  // Tomando la mitad a 1R (las salidas por etapas de Hummingbot o Superalgos).
  const partials: VariantRun[] = [];
  // Sólo las señales a favor de BTC (el filtro de mercado): con BTC sobre su EMA de 200 días, longs; bajo ella, shorts.
  const withBtc: VariantRun[] = [];
  const btc = inputs.find((input) => input.symbol === "BTCUSDT");
  const regime = btc && btc.candles.length >= MIN_HISTORY_DAYS ? btcRegime(btc.candles) : null;
  // Todas las operaciones de cada estrategia (no sólo las guardadas), para el portafolio simulado.
  const allTrades = new Map<StrategyId, Array<BacktestTrade & { symbol: string }>>();
  // Prueba de sensibilidad: las operaciones de cada combinación de stop y objetivo, sumando monedas.
  const sensitivity = new Map<string, BacktestTrade[]>();
  const cellKey = (id: StrategyId, stopFactor: number, targetFactor: number) => `${id}|${stopFactor}|${targetFactor}`;
  // ¿Suerte o señal?: la suma y la cantidad de las operaciones al azar de cada estrategia en cada sorteo.
  const randomRuns = new Map<string, { sum: number; trades: number }>();
  const signals: TodaySignal[] = [];
  const filtered: PairVerdict[] = [];
  let from = Number.POSITIVE_INFINITY;
  let to = 0;

  for (const input of inputs) {
    const { candles, symbol, baseAsset } = input;
    const verdict: PairVerdict = { ...input.verdict, reasons: [...input.verdict.reasons] };
    if (candles.length < MIN_HISTORY_DAYS) {
      verdict.reasons.push({
        key: "nueva",
        detail: `Tiene ${candles.length} días de historia: las estrategias necesitan al menos ${MIN_HISTORY_DAYS} para probarse.`,
      });
      filtered.push(verdict);
      continue;
    }
    if (verdict.reasons.length > 0) filtered.push(verdict);

    const ctx = buildStrategyContext(candles);
    const n = candles.length;
    const last = candles[n - 1]!;
    const start = candles[STRATEGY_WARMUP]!;
    from = Math.min(from, start.openTime);
    to = Math.max(to, last.closeTime);
    const buyHoldPct = ((last.close - start.open) / start.open) * 100;

    for (const id of STRATEGY_IDS) {
      const result = backtestStrategy(symbol, candles, id, { funding: input.funding, context: ctx });
      const stats = backtestStats(result.trades);
      const lastYear = backtestStats(result.trades.filter((t) => t.exitTime >= now - YEAR));
      const curve = compoundedCurve(result.trades.map((t) => t.returnPct));
      runs.push({
        strategy: id,
        symbol,
        baseAsset,
        candles: n,
        from: start.openTime,
        to: last.closeTime,
        stats,
        lastYear,
        compounded: { totalReturnPct: curve.totalReturnPct, maxDrawdownPct: curve.maxDrawdownPct },
        buyHoldPct,
        years: yearlyBreakdown(result.trades),
        evidence: evidenceLevel(stats, lastYear, 8),
        trades: result.trades.slice(-TRADES_KEPT).map(roundTrade),
        open: result.open,
      });
      allTrades.set(id, [...(allTrades.get(id) ?? []), ...result.trades.map((t) => ({ ...t, symbol }))]);
      const acceptance = entryAcceptance(id, candles, ctx);
      for (let run = 0; run < SIGNIFICANCE_RUNS; run++) {
        const key = `${id}|${run}`;
        const total = randomRuns.get(key) ?? { sum: 0, trades: 0 };
        for (const trade of randomEntryBacktest(symbol, candles, id, ctx, result.trades, run, { funding: input.funding }, acceptance)) {
          total.sum += trade.returnPct;
          total.trades++;
        }
        randomRuns.set(key, total);
      }
      const variant = backtestStrategy(symbol, candles, id, { funding: input.funding, shrinkingTarget: true, context: ctx });
      shrinking.push({ strategy: id, symbol, stats: backtestStats(variant.trades), trades: variant.trades });
      const scaled = backtestStrategy(symbol, candles, id, { funding: input.funding, partial: PARTIAL_AT_1R, context: ctx });
      partials.push({ strategy: id, symbol, stats: backtestStats(scaled.trades), trades: scaled.trades });
      if (regime) {
        const filtered = backtestStrategy(symbol, candles, id, {
          funding: input.funding,
          context: ctx,
          allow: (direction, day) => withMarket(regime, direction, day),
        });
        withBtc.push({ strategy: id, symbol, stats: backtestStats(filtered.trades), trades: filtered.trades });
      }
      for (const [stopFactor, targetFactor] of sensitivityGrid(id)) {
        const trades =
          stopFactor === 1 && targetFactor === 1
            ? result.trades
            : backtestStrategy(symbol, candles, id, {
                funding: input.funding,
                context: ctx,
                exits: scaledExits(STRATEGIES[id].exits, stopFactor, targetFactor),
              }).trades;
        const key = cellKey(id, stopFactor, targetFactor);
        sensitivity.set(key, [...(sensitivity.get(key) ?? []), ...trades]);
      }

      // La señal de hoy: al cierre de la última vela, o la de ayer si la prueba entró y sigue dentro.
      let today: Omit<TodaySignal, "accepted" | "rejection" | "alsoAgree"> | null = null;
      if (result.lastSignal) {
        const levels = strategyLevels(id, ctx, n - 1, result.lastSignal, last.close);
        if (levels) {
          today = {
            strategy: id,
            symbol,
            baseAsset,
            direction: result.lastSignal,
            age: 0,
            signalTime: last.openTime,
            entry: last.close,
            stop: levels.stop,
            target: levels.target,
            atr: levels.atr,
            atrPct: (levels.atr / last.close) * 100,
            plan: strategyExitPlan(id, levels),
            reason: describeSignal(id, ctx, n - 1, result.lastSignal),
          };
        }
      } else if (result.open && result.open.entryTime === last.openTime) {
        const levels = strategyLevels(id, ctx, n - 2, result.open.direction, result.open.entryPrice);
        if (levels) {
          today = {
            strategy: id,
            symbol,
            baseAsset,
            direction: result.open.direction,
            age: 1,
            signalTime: result.open.signalTime,
            entry: result.open.entryPrice,
            stop: result.open.stop,
            target: result.open.target,
            atr: levels.atr,
            atrPct: (levels.atr / result.open.entryPrice) * 100,
            plan: strategyExitPlan(id, levels),
            reason: describeSignal(id, ctx, n - 2, result.open.direction),
          };
        }
      }
      if (today) signals.push({ ...today, accepted: false, rejection: null, alsoAgree: [] });
    }
  }

  // Resultado de cada estrategia sumando todas las monedas.
  const summaries: StrategySummary[] = STRATEGY_IDS.map((id) => {
    const mine = runs.filter((r) => r.strategy === id);
    const trades = mine.flatMap((r) => r.trades);
    const all = mine.flatMap((r) => (r.stats.trades > 0 ? [r] : []));
    const stats = combineStats(all.map((r) => r.stats), trades);
    // Con todas las operaciones (no sólo las guardadas por moneda), igual que en las variantes.
    const lastYear = backtestStats((allTrades.get(id) ?? []).filter((t) => t.exitTime >= now - YEAR));
    return {
      strategy: id,
      coins: mine.length,
      stats,
      lastYear,
      years: combineYears(mine.map((r) => r.years)),
      evidence: evidenceLevel(stats, lastYear),
      buyHoldMedianPct: median(mine.map((r) => r.buyHoldPct)),
      shrinkingTarget: variantSummary(shrinking.filter((v) => v.strategy === id), now),
      partialTakeProfit: variantSummary(partials.filter((v) => v.strategy === id), now),
      ...(regime ? { btcFilter: variantSummary(withBtc.filter((v) => v.strategy === id), now) } : {}),
      portfolio: portfolioSummary(allTrades.get(id) ?? [], inputs),
      significance: significanceSummary(id, allTrades.get(id) ?? [], randomRuns),
      shuffle: shuffleSummary(allTrades.get(id) ?? []),
      outliers: outlierSummary(allTrades.get(id) ?? []),
      ruin: ruinSummary(allTrades.get(id) ?? []),
      ...(fearGreed && fearGreed.size > 0
        ? {
            bySentiment: resultsBySentiment(allTrades.get(id) ?? [], fearGreed).map((row) => ({
              ...row,
              avgPct: row.avgPct === null ? null : round(row.avgPct, 3),
              winRatePct: row.winRatePct === null ? null : round(row.winRatePct, 1),
            })),
          }
        : {}),
      sensitivity: sensitivityGrid(id).map(([stopFactor, targetFactor]): SensitivityCell => {
        const stats = backtestStats(sensitivity.get(cellKey(id, stopFactor, targetFactor)) ?? []);
        return {
          stopFactor,
          targetFactor,
          trades: stats.trades,
          avgPct: stats.avg === null ? null : round(stats.avg, 3),
          winRatePct: stats.winRatePct === null ? null : round(stats.winRatePct, 1),
          profitFactor: stats.profitFactor === null ? null : round(stats.profitFactor, 2),
        };
      }),
    };
  });

  reviewSignals(signals, summaries, runs, inputs);

  return {
    generatedAt: new Date(now).toISOString(),
    timeframe: "1d",
    from: Number.isFinite(from) ? from : now,
    to: to || now,
    coins: new Set(runs.map((r) => r.symbol)).size,
    summaries,
    runs,
    signals,
    filtered,
    patterns: patternReport(inputs, filtered),
  };
}

/**
 * Los patrones de velas y banderas: si le ganan al azar en todas las monedas (también las nuevas:
 * los patrones no necesitan tanta historia) y los de los últimos días en las monedas que sirven.
 */
function patternReport(inputs: readonly StrategyInput[], filtered: readonly PairVerdict[]): PatternReport {
  const study = studyPatterns(inputs.map((input) => ({ candles: input.candles })));
  // Las mismas monedas que hoy sirven para las estrategias (también fuera las nuevas, con poca historia).
  const excluded = new Set(filtered.filter((v) => v.reasons.length > 0).map((v) => v.symbol));
  const recent = inputs
    .filter((input) => !excluded.has(input.symbol))
    .flatMap((input) => recentPatterns(input.symbol, input.baseAsset, input.candles))
    .map((p) => ({ ...p, sincePct: round(p.sincePct, 3) }));
  return { study: roundStudy(study), recent };
}

/** Los números de la prueba de patrones con menos decimales (se guarda en la base). */
function roundStudy(study: PatternStudy): PatternStudy {
  const r = (value: number | null, digits: number) => (value === null ? null : round(value, digits));
  const stat = <T extends PatternHorizonStat>(h: T): T => ({
    ...h,
    hitRatePct: round(h.hitRatePct, 1),
    avgPct: round(h.avgPct, 3),
    baseHitRatePct: r(h.baseHitRatePct, 1),
    baseAvgPct: r(h.baseAvgPct, 3),
    beatsRandomPct: r(h.beatsRandomPct, 1),
  });
  return {
    ...study,
    stats: study.stats.map((s) => ({
      ...s,
      horizons: s.horizons.map(stat),
      halves: s.halves.map(stat),
      ...(s.byDirection ? { byDirection: s.byDirection.map(stat) } : {}),
    })),
  };
}

/**
 * Estadísticas de una estrategia en todas las monedas. Las cuentas, los extremos, las rachas y lo que
 * sumó cada salida vienen de la prueba completa de cada moneda; sólo el SQN sale de las operaciones
 * guardadas (las últimas de cada moneda).
 */
function combineStats(perCoin: readonly OutcomeStats[], kept: readonly BacktestTrade[]): OutcomeStats {
  const keptStats = backtestStats(kept);
  const trades = perCoin.reduce((s, x) => s + x.trades, 0);
  if (trades === 0) return keptStats;
  const wins = perCoin.reduce((s, x) => s + x.wins, 0);
  const losses = perCoin.reduce((s, x) => s + x.losses, 0);
  const total = perCoin.reduce((s, x) => s + x.total, 0);
  const sumWins = perCoin.reduce((s, x) => s + (x.avgWin ?? 0) * x.wins, 0);
  const sumLosses = perCoin.reduce((s, x) => s + (x.avgLoss ?? 0) * x.losses, 0);
  const weighted = (pick: (x: OutcomeStats) => number | null) => {
    let sum = 0;
    let count = 0;
    for (const x of perCoin) {
      const value = pick(x);
      if (value !== null) {
        sum += value * x.trades;
        count += x.trades;
      }
    }
    return count > 0 ? sum / count : null;
  };
  const byReason: Record<string, number> = {};
  for (const x of perCoin) for (const [reason, count] of Object.entries(x.byReason)) byReason[reason] = (byReason[reason] ?? 0) + count;
  // Lo que sumó cada salida, también de la prueba completa (no de las operaciones guardadas).
  const byReasonTotal: Record<string, number> = {};
  for (const x of perCoin) for (const [reason, sum] of Object.entries(x.byReasonTotal ?? {})) byReasonTotal[reason] = (byReasonTotal[reason] ?? 0) + sum;
  return {
    ...keptStats,
    trades,
    wins,
    losses,
    winRatePct: (wins / trades) * 100,
    avg: total / trades,
    avgWin: wins > 0 ? sumWins / wins : null,
    avgLoss: losses > 0 ? sumLosses / losses : null,
    total,
    profitFactor: losses > 0 ? sumWins / Math.abs(sumLosses) : null,
    expectancyR: weighted((x) => x.expectancyR),
    avgBars: weighted((x) => x.avgBars),
    best: Math.max(...perCoin.map((x) => x.best ?? Number.NEGATIVE_INFINITY)),
    worst: Math.min(...perCoin.map((x) => x.worst ?? Number.POSITIVE_INFINITY)),
    maxLossStreak: Math.max(...perCoin.map((x) => x.maxLossStreak)),
    maxWinStreak: Math.max(...perCoin.map((x) => x.maxWinStreak)),
    byReason,
    byReasonTotal,
  };
}

/**
 * El portafolio simulado de una estrategia, con BTC comprado y mantenido en el mismo período y el
 * mismo portafolio respetando los frenos de seguridad por defecto.
 */
function portfolioSummary(trades: ReadonlyArray<BacktestTrade & { symbol: string }>, inputs: readonly StrategyInput[]): StrategySummary["portfolio"] {
  const found = simulatePortfolioRange(trades);
  if (!found) return undefined;
  const { blocked: _none, ...result } = found;
  const effect = compareProtections(trades, DEFAULT_PROTECTIONS);
  const btc = inputs.find((i) => i.symbol === "BTCUSDT")?.candles ?? [];
  const start = btc.find((c) => c.openTime >= result.from);
  const end = [...btc].reverse().find((c) => c.openTime <= result.to);
  const held = start && end ? btc.filter((c) => c.openTime >= start.openTime && c.openTime <= end.openTime).map((c) => c.close) : [];
  return {
    ...result,
    endEquity: round(result.endEquity, 2),
    totalReturnPct: round(result.totalReturnPct, 2),
    cagrPct: result.cagrPct === null ? null : round(result.cagrPct, 2),
    maxDrawdownPct: round(result.maxDrawdownPct, 2),
    curve: result.curve.map((p) => ({ t: p.t, equity: round(p.equity, 2) })),
    range: { minReturnPct: round(result.range.minReturnPct, 2), maxReturnPct: round(result.range.maxReturnPct, 2), runs: result.range.runs },
    btcHoldPct: start && end && end.openTime > start.openTime ? round(((end.close - start.open) / start.open) * 100, 2) : null,
    btcHoldDrawdownPct: held.length > 1 ? round(maxDrawdownPct(held), 2) : null,
    protections: effect
      ? {
          settings: DEFAULT_PROTECTIONS,
          endEquity: round(effect.braked.endEquity, 2),
          totalReturnPct: round(effect.braked.totalReturnPct, 2),
          maxDrawdownPct: round(effect.braked.maxDrawdownPct, 2),
          taken: effect.braked.taken,
          blocked: effect.braked.blocked,
          range: {
            minReturnPct: round(effect.braked.range.minReturnPct, 2),
            maxReturnPct: round(effect.braked.range.maxReturnPct, 2),
            runs: effect.braked.range.runs,
          },
          runs: effect.runs,
          betterReturnRuns: effect.betterReturnRuns,
          worseReturnRuns: effect.worseReturnRuns,
          lowerDrawdownRuns: effect.lowerDrawdownRuns,
          higherDrawdownRuns: effect.higherDrawdownRuns,
          medianReturnGapPct: round(effect.medianReturnGapPct, 2),
          medianDrawdownGapPct: round(effect.medianDrawdownGapPct, 2),
        }
      : undefined,
  };
}

/**
 * ¿Depende de una sola moneda o de una sola operación? Las 30 monedas más líquidas cambian de un día
 * a otro, y una moneda nueva con una sola operación grande puede mover todo el resultado.
 */
function outlierSummary(trades: ReadonlyArray<BacktestTrade & { symbol: string }>): StrategySummary["outliers"] {
  if (trades.length < 2) return undefined;
  const byCoin = new Map<string, { sum: number; trades: number }>();
  for (const t of trades) {
    const coin = byCoin.get(t.symbol) ?? { sum: 0, trades: 0 };
    coin.sum += t.returnPct;
    coin.trades++;
    byCoin.set(t.symbol, coin);
  }
  const [bestSymbol, best] = [...byCoin.entries()].sort((a, b) => b[1].sum - a[1].sum)[0]!;
  const total = trades.reduce((sum, t) => sum + t.returnPct, 0);
  const bestTrade = Math.max(...trades.map((t) => t.returnPct));
  const rest = trades.length - best.trades;
  return {
    bestCoin: bestSymbol.replace(/USDT$/, ""),
    bestCoinTrades: best.trades,
    withoutBestCoinAvgPct: rest > 0 ? round((total - best.sum) / rest, 3) : null,
    bestTradePct: round(bestTrade, 2),
    withoutBestTradeAvgPct: round((total - bestTrade) / (trades.length - 1), 3),
  };
}

/** La toma parcial que se prueba: la mitad de la posición al ganar lo que arriesga. */
const PARTIAL_AT_1R = { atR: 1, fraction: 0.5 };

/** Sorteos de entradas al azar por estrategia y moneda (ver significance.ts en @tradex/core). */
const SIGNIFICANCE_RUNS = 40;

/** ¿Suerte o señal?: el promedio por operación de la estrategia contra entradas al azar con sus mismas salidas. */
function significanceSummary(
  id: StrategyId,
  trades: readonly BacktestTrade[],
  randomRuns: ReadonlyMap<string, { sum: number; trades: number }>,
): StrategySummary["significance"] {
  if (trades.length === 0) return undefined;
  const strategyAvg = trades.reduce((sum, t) => sum + t.returnPct, 0) / trades.length;
  const runs = Array.from({ length: SIGNIFICANCE_RUNS }, (_, run) => {
    const total = randomRuns.get(`${id}|${run}`);
    return total && total.trades > 0 ? { avgPct: total.sum / total.trades, trades: total.trades } : { avgPct: Number.NaN, trades: 0 };
  });
  const result = summarizeSignificance(strategyAvg, runs, trades);
  if (!result) return undefined;
  return {
    ...result,
    strategyAvgPct: round(result.strategyAvgPct, 3),
    randomAvgPct: { p5: round(result.randomAvgPct.p5, 3), p50: round(result.randomAvgPct.p50, 3), p95: round(result.randomAvgPct.p95, 3) },
    randomTrades: Math.round(result.randomTrades),
    ...(result.confidencePct === undefined ? {} : { confidencePct: round(result.confidencePct, 1) }),
  };
}

/** Qué aguantar: las mismas operaciones, en el orden en que cerraron y barajadas (1/5 del portafolio en cada una). */
function shuffleSummary(trades: readonly BacktestTrade[]): StrategySummary["shuffle"] {
  const returns = [...trades].sort((a, b) => a.exitTime - b.exitTime).map((t) => t.returnPct);
  const result = shuffleTrades(returns, { runs: 1000, seed: 7 });
  if (!result) return undefined;
  return {
    ...result,
    drawdownPct: { actual: round(result.drawdownPct.actual, 2), p50: round(result.drawdownPct.p50, 2), p95: round(result.drawdownPct.p95, 2) },
  };
}

/** Las combinaciones de la prueba de sensibilidad (con el objetivo en la media, sólo cambia el stop). */
function sensitivityGrid(id: StrategyId): Array<[number, number]> {
  const targets = STRATEGIES[id].exits.target.kind === "media" ? ([1] as const) : SENSITIVITY_FACTORS;
  return SENSITIVITY_FACTORS.flatMap((stopFactor) => targets.map((targetFactor): [number, number] => [stopFactor, targetFactor]));
}

/**
 * ¿Cuánto arriesgar por operación? El riesgo de ruina con sus operaciones en el orden en que cerraron
 * (sumando monedas), para sortear tramos reales de operaciones seguidas.
 */
function ruinSummary(trades: readonly BacktestTrade[]): RuinResult[] | undefined {
  const results = [...trades]
    .sort((a, b) => a.exitTime - b.exitTime)
    .map((t) => t.rMultiple)
    .filter(Number.isFinite);
  const rows = RUIN_RISK_LEVELS.flatMap((risk) => {
    const row = riskOfRuin(results, risk);
    return row
      ? [
          {
            riskPct: row.riskPct,
            drawdownOdds: row.drawdownOdds.map((o) => ({ drawdownPct: o.drawdownPct, probabilityPct: round(o.probabilityPct, 1) })),
            medianReturnPct: round(row.medianReturnPct, 1),
          },
        ]
      : [];
  });
  return rows.length > 0 ? rows : undefined;
}

/** La prueba de una variante en una moneda (para sumarla después). */
interface VariantRun {
  strategy: StrategyId;
  symbol: string;
  stats: OutcomeStats;
  trades: BacktestTrade[];
}

/** Resumen de una variante de la estrategia en todas las monedas (con todas sus operaciones). */
function variantSummary(perCoin: readonly VariantRun[], now: number): StrategyVariant {
  const trades = perCoin.flatMap((v) => v.trades);
  const stats = combineStats(
    perCoin.filter((v) => v.stats.trades > 0).map((v) => v.stats),
    trades,
  );
  const lastYear = backtestStats(trades.filter((t) => t.exitTime >= now - YEAR));
  // El mismo portafolio de 10.000 US$ que la estrategia como está, con los mismos sorteos.
  const portfolio = simulatePortfolioRange(perCoin.flatMap((v) => v.trades.map((t) => ({ ...t, symbol: v.symbol }))));
  return {
    stats,
    lastYear,
    evidence: evidenceLevel(stats, lastYear),
    ...(portfolio
      ? {
          portfolio: {
            totalReturnPct: round(portfolio.totalReturnPct, 2),
            maxDrawdownPct: round(portfolio.maxDrawdownPct, 2),
            minReturnPct: round(portfolio.range.minReturnPct, 2),
            maxReturnPct: round(portfolio.range.maxReturnPct, 2),
          },
        }
      : {}),
  };
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Suma los resultados por año de todas las monedas. */
function combineYears(perCoin: ReadonlyArray<readonly YearResult[]>): YearResult[] {
  const byYear = new Map<number, { trades: number; wins: number; total: number }>();
  for (const years of perCoin) {
    for (const y of years) {
      const acc = byYear.get(y.year) ?? { trades: 0, wins: 0, total: 0 };
      acc.trades += y.trades;
      acc.wins += Math.round(((y.winRatePct ?? 0) * y.trades) / 100);
      acc.total += y.totalPct;
      byYear.set(y.year, acc);
    }
  }
  return [...byYear.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, acc]) => ({
      year,
      trades: acc.trades,
      winRatePct: acc.trades > 0 ? (acc.wins / acc.trades) * 100 : null,
      avgPct: acc.trades > 0 ? acc.total / acc.trades : null,
      totalPct: acc.total,
    }));
}

/**
 * Una estrategia tiene que ganarle a entrar al azar con al menos esta certeza para dar ideas (de 100,
 * contando juntas las operaciones de una misma semana).
 */
export const MIN_CONFIDENCE = 80;
/** Lo mismo con los sorteos, para las pruebas guardadas antes de medir la certeza agrupada. */
export const MIN_BEATS_RANDOM = 0.8;

/**
 * Por qué se descarta la señal de hoy de una estrategia que no pasó las pruebas de robustez (null
 * si las pasó, o si el reporte es de antes de ellas): si no le gana con claridad a entrar al azar
 * con sus mismas salidas, o si todo lo que gana viene de una sola moneda.
 */
export function randomEntryRejection(summary: Pick<StrategySummary, "strategy" | "significance" | "outliers" | "stats">): string | null {
  const name = STRATEGIES[summary.strategy].name;
  const test = summary.significance;
  if (test?.confidencePct !== undefined) {
    // Redondeada como se muestra ("80 de 100"), para que el número y la decisión no se contradigan.
    const confidence = Math.round(test.confidencePct);
    if (confidence < MIN_CONFIDENCE) {
      return `En la prueba, ${name} no le gana con claridad a entrar al azar con las mismas salidas: contando juntas las operaciones de una misma semana, le gana en ${confidence} de cada 100 casos.`;
    }
  } else if (test && test.runs > 0 && test.beatsRuns < test.runs * MIN_BEATS_RANDOM) {
    return `En la prueba, ${name} no le gana con claridad a entrar al azar con las mismas salidas (le gana en ${test.beatsRuns} de ${test.runs} sorteos).`;
  }
  const outliers = summary.outliers;
  if (outliers && (summary.stats.avg ?? 0) > 0 && outliers.withoutBestCoinAvgPct !== null && outliers.withoutBestCoinAvgPct <= 0) {
    return `En la prueba, todo lo que gana ${name} viene de ${outliers.bestCoin}: sin esa moneda, pierde (${pct(outliers.withoutBestCoinAvgPct)} por operación).`;
  }
  return null;
}

function reviewSignals(signals: TodaySignal[], summaries: readonly StrategySummary[], runs: readonly CoinRun[], inputs: readonly StrategyInput[]) {
  const summaryOf = new Map(summaries.map((s) => [s.strategy, s]));
  const runOf = (s: TodaySignal) => runs.find((r) => r.strategy === s.strategy && r.symbol === s.symbol)!;
  const inputOf = new Map(inputs.map((i) => [i.symbol, i]));

  for (const signal of signals) {
    const summary = summaryOf.get(signal.strategy)!;
    const run = runOf(signal);
    const input = inputOf.get(signal.symbol)!;
    const name = STRATEGIES[signal.strategy].name;
    const chase = Math.abs(input.lastPrice - signal.entry) / signal.atr;
    const beyondStop = signal.direction === "long" ? input.lastPrice <= signal.stop : input.lastPrice >= signal.stop;
    if (input.verdict.reasons.length > 0) {
      signal.rejection = input.verdict.reasons.map((r) => r.detail).join(" ");
    } else if (summary.evidence === "negativa") {
      signal.rejection = `En la prueba con el pasado, ${name} perdió en promedio (${pct(summary.stats.avg)} por operación sumando todas las monedas).`;
    } else if (summary.evidence === "insuficiente") {
      signal.rejection = `${name} tiene muy pocas operaciones en la prueba para confiar en ella.`;
    } else if (randomEntryRejection(summary)) {
      signal.rejection = randomEntryRejection(summary);
    } else if (run.evidence === "negativa") {
      signal.rejection = `En ${signal.baseAsset}, ${name} perdió en el pasado: ${pct(run.stats.avg)} por operación en ${run.stats.trades} operaciones.`;
    } else if (beyondStop) {
      signal.rejection = "El precio ya pasó el stop de la señal.";
    } else if (chase > MAX_CHASE_ATR) {
      signal.rejection = `El precio ya se alejó ${fmt((Math.abs(input.lastPrice - signal.entry) / signal.entry) * 100)}% de la entrada: perseguirlo empeora el riesgo.`;
    } else {
      signal.accepted = true;
    }
  }

  // En una misma moneda, se queda la señal con mejor historial. Las que coinciden la respaldan.
  const bySymbol = new Map<string, TodaySignal[]>();
  for (const s of signals.filter((x) => x.accepted)) bySymbol.set(s.symbol, [...(bySymbol.get(s.symbol) ?? []), s]);
  for (const group of bySymbol.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => signalScore(summaryOf.get(b.strategy)!, runOf(b)) - signalScore(summaryOf.get(a.strategy)!, runOf(a)));
    const [best, ...others] = group;
    for (const other of others) {
      other.accepted = false;
      if (other.direction === best!.direction) {
        best!.alsoAgree.push(other.strategy);
        other.rejection = `Coincide con ${STRATEGIES[best!.strategy].name}: se muestra en esa idea.`;
      } else {
        other.rejection = `${STRATEGIES[best!.strategy].name}, con mejor historial, da la dirección contraria.`;
      }
    }
  }
}

function pct(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return "n/d";
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${fmt(Math.abs(value), digits)}%`;
}

export type StrategyIdeaDraft = IdeaDraft & { strategy: StrategyIdeaMeta };

function compact(stats: OutcomeStats): EvidenceStats {
  return {
    trades: stats.trades,
    winRatePct: stats.winRatePct === null ? null : round(stats.winRatePct, 1),
    avgPct: stats.avg === null ? null : round(stats.avg, 3),
    profitFactor: stats.profitFactor === null ? null : round(stats.profitFactor, 2),
    maxLossStreak: stats.maxLossStreak,
  };
}

const dayFormat = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", timeZone: "UTC" });

/** Apalancamiento sugerido: menos mientras más se mueve la moneda o más débil es la evidencia. */
function suggestedLeverage(atrPct: number, evidence: EvidenceLevel, maxLeverage: number): number {
  let leverage = atrPct < 2.5 ? 3 : atrPct < 4 ? 2 : 1;
  if (evidence !== "solida") leverage = Math.min(leverage, 2);
  return Math.max(1, Math.min(maxLeverage, leverage));
}

/** Convierte las señales aceptadas de hoy en ideas, con el mismo formato que las de la IA. */
export function strategyIdeaDrafts(report: StrategyReport, maxLeverage: number): StrategyIdeaDraft[] {
  const summaryOf = new Map(report.summaries.map((s) => [s.strategy, s]));
  const years = Math.max(1, Math.round((report.to - report.from) / YEAR));
  return report.signals
    .filter((s) => s.accepted)
    .map((signal) => {
      const info = STRATEGIES[signal.strategy];
      const summary = summaryOf.get(signal.strategy)!;
      const run = report.runs.find((r) => r.strategy === signal.strategy && r.symbol === signal.symbol)!;
      const base = signal.baseAsset;
      const long = signal.direction === "long";
      const zone = 0.25 * signal.atr;
      const confidence = Math.round(
        Math.min(
          85,
          Math.max(
            35,
            (summary.evidence === "solida" ? 64 : 52) +
              (run.evidence === "solida" ? 8 : run.evidence === "debil" ? 2 : run.evidence === "insuficiente" ? -4 : -10) +
              5 * signal.alsoAgree.length,
          ),
        ),
      );
      const coinText =
        run.stats.trades > 0
          ? `En la prueba con ${years} ${years === 1 ? "año" : "años"} de velas, en ${base} ganó ${fmt(run.stats.winRatePct ?? 0, 0)}% de sus ${run.stats.trades} operaciones (${pct(run.stats.avg, 1)} por operación)`
          : `En ${base} no dio señales en la prueba`;
      const pooledText = `; en las ${summary.coins} monedas, ${fmt(summary.stats.winRatePct ?? 0, 0)}% de ${summary.stats.trades}.`;
      const agree =
        signal.alsoAgree.length > 0
          ? ` ${signal.alsoAgree.map((id) => STRATEGIES[id].name).join(" y ")} ${signal.alsoAgree.length === 1 ? "dice" : "dicen"} lo mismo.`
          : "";
      const when =
        signal.age === 0
          ? `al cierre del ${dayFormat.format(signal.signalTime)}`
          : `el ${dayFormat.format(signal.signalTime)} y la entrada sigue vigente`;
      const timeLimit = info.exits.maxBars;

      return {
        symbol: signal.symbol,
        direction: signal.direction,
        entryLow: Number((signal.entry - zone).toPrecision(8)),
        entryHigh: Number((signal.entry + zone).toPrecision(8)),
        stop: Number(signal.stop.toPrecision(8)),
        target1: Number(signal.target.toPrecision(8)),
        target2: null,
        leverage: suggestedLeverage(signal.atrPct, summary.evidence, maxLeverage),
        horizon: timeLimit >= 20 ? ("posicion" as const) : ("swing" as const),
        confidence,
        thesis: `${info.name} dio señal ${long ? "Long" : "Short"} en ${base} ${when}. ${coinText}${pooledText}${agree}`,
        technicalReason: signal.reason,
        fundamentalReason: "Es una estrategia con reglas: no mira noticias. Revisa las noticias de la moneda antes de entrar.",
        invalidation: `Se descarta si el precio toca ${fmtPrice(signal.stop)} (el stop, a ${fmt(info.exits.stopAtr)} días normales) o si pasan ${timeLimit} días sin llegar al objetivo.`,
        strategy: {
          id: signal.strategy,
          name: info.name,
          origin: "propia" as const,
          evidence: summary.evidence,
          coinEvidence: run.evidence,
          coin: { ...compact(run.stats), totalPct: round(run.compounded.totalReturnPct, 2), maxDrawdownPct: round(run.compounded.maxDrawdownPct, 2) },
          pooled: { ...compact(summary.stats), coins: summary.coins },
          alsoAgree: signal.alsoAgree,
          age: signal.age,
          signalReason: signal.reason,
          plan: signal.plan,
          period: { from: report.from, to: report.to },
        },
      };
    });
}

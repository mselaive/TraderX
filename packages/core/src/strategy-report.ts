import type { PatternReport } from "./pattern-study";
import type { RuinResult } from "./ruin";
import type { SentimentRow } from "./sentiment";
import type { BacktestTrade, EvidenceLevel, OpenBacktestTrade, YearResult } from "./backtest";
import type { PortfolioRangeResult } from "./portfolio-backtest";
import type { ExitPlan } from "./portfolio";
import type { ProtectionSettings } from "./protections";
import type { ShuffleResult, SignificanceResult } from "./significance";
import type { OutcomeStats } from "./stats";
import type { StrategyId } from "./strategies";
import type { Direction } from "./types";

// Forma de los resultados de las estrategias: los arma el motor, se guardan en la base
// (strategy_reports, strategy_runs e ideas.strategy_meta) y los muestra la web.

export type PairFilterKey = "nueva" | "deslistado" | "volatil" | "movimiento";

export interface PairFilterReason {
  key: PairFilterKey;
  detail: string;
}

/** Una moneda revisada con los filtros. Sin motivos, sirve para las estrategias. */
export interface PairVerdict {
  symbol: string;
  baseAsset: string;
  reasons: PairFilterReason[];
}

/** Una estrategia en una moneda: su prueba con el pasado completa. */
export interface CoinRun {
  strategy: StrategyId;
  symbol: string;
  baseAsset: string;
  candles: number;
  /** Período probado (ms): desde la primera vela con señal posible hasta la última. */
  from: number;
  to: number;
  stats: OutcomeStats;
  lastYear: OutcomeStats;
  /** Reinvirtiendo todo en cada operación, sin apalancamiento. */
  compounded: { totalReturnPct: number; maxDrawdownPct: number };
  /** Comprar y mantener en el mismo período, para comparar. */
  buyHoldPct: number;
  years: YearResult[];
  evidence: EvidenceLevel;
  trades: BacktestTrade[];
  open: OpenBacktestTrade | null;
}

/** Una señal de hoy y si se convirtió en idea. */
export interface TodaySignal {
  strategy: StrategyId;
  symbol: string;
  baseAsset: string;
  direction: Direction;
  /** 0: señal al cierre de la última vela. 1: señal del día anterior que sigue vigente. */
  age: 0 | 1;
  signalTime: number;
  entry: number;
  stop: number;
  target: number;
  atr: number;
  atrPct: number;
  plan: ExitPlan;
  /** La señal en palabras, con los valores del día. */
  reason: string;
  accepted: boolean;
  /** Por qué no se convirtió en idea (si no se aceptó). */
  rejection: string | null;
  /** Otras estrategias que dan la misma señal en la misma moneda. */
  alsoAgree: StrategyId[];
}

/** La misma estrategia probada con un cambio en su manejo (sumando todas las monedas). */
export interface StrategyVariant {
  stats: OutcomeStats;
  lastYear: OutcomeStats;
  evidence: EvidenceLevel;
  /**
   * El mismo portafolio de 10.000 US$ con la variante (el resultado del medio de los sorteos). Un
   * filtro deja menos operaciones: lo que importa es si el portafolio gana más o cae menos. No
   * existe en reportes anteriores.
   */
  portfolio?: { totalReturnPct: number; maxDrawdownPct: number; minReturnPct: number; maxReturnPct: number };
}

/**
 * Una combinación de la prueba de sensibilidad: el stop y el objetivo multiplicados por estos
 * factores (1 = los de la estrategia), sumando todas las monedas.
 */
export interface SensitivityCell {
  stopFactor: number;
  targetFactor: number;
  trades: number;
  avgPct: number | null;
  winRatePct: number | null;
  profitFactor: number | null;
}

/** Una estrategia sumando todas las monedas. */
export interface StrategySummary {
  strategy: StrategyId;
  coins: number;
  stats: OutcomeStats;
  lastYear: OutcomeStats;
  years: YearResult[];
  evidence: EvidenceLevel;
  /** Comprar y mantener en las mismas monedas y período: la moneda del medio (mediana), para que una sola no lo distorsione. */
  buyHoldMedianPct: number | null;
  /**
   * La misma prueba con el objetivo que se acerca con el tiempo (los escalones estándar de su
   * plazo). No existe en reportes guardados antes de esta opción.
   */
  shrinkingTarget?: StrategyVariant;
  /**
   * La misma prueba tomando la mitad de la posición al ganar lo que arriesga (1R) y dejando el
   * resto, con el stop en la entrada, hasta sus salidas normales. No existe en reportes anteriores.
   */
  partialTakeProfit?: StrategyVariant;
  /**
   * La misma prueba tomando sólo las señales a favor de BTC (longs con BTC sobre su EMA de 200 días,
   * shorts bajo ella), como los "informative pairs" de freqtrade. No existe en reportes anteriores.
   */
  btcFilter?: StrategyVariant;
  /**
   * Prueba de sensibilidad: la misma estrategia con el stop y el objetivo un 25 % más cerca o más
   * lejos. Si gana en casi todas las combinaciones, no depende de números exactos.
   */
  sensitivity?: SensitivityCell[];
  /**
   * Un portafolio simulado que sigue la estrategia en todas las monedas (10.000 US$, hasta 5
   * operaciones a la vez): el resultado típico de varios sorteos de qué señales se toman cuando no
   * hay lugar, con el rango, y comprar BTC y mantener en el mismo período para comparar.
   */
  portfolio?: Omit<PortfolioRangeResult, "range" | "blocked"> & {
    range?: PortfolioRangeResult["range"];
    btcHoldPct: number | null;
    btcHoldDrawdownPct: number | null;
    /**
     * El mismo portafolio respetando los frenos de seguridad que vienen por defecto, y en cuántos
     * sorteos terminó mejor o peor que sin ellos (ver compareProtections). No existe en reportes
     * guardados antes de esta prueba.
     */
    protections?: PortfolioProtections;
  };
  /**
   * ¿Suerte o señal? (la "Rule Significance Testing" de Jesse): el promedio por operación contra el
   * de entrar en días al azar con las mismas salidas. No existe en reportes anteriores.
   */
  significance?: SignificanceResult;
  /** Qué aguantar: las mismas operaciones barajadas en miles de órdenes (Monte Carlo). */
  shuffle?: ShuffleResult;
  /** ¿Depende de una sola moneda o de una sola operación? El promedio sin la mejor de cada una. */
  outliers?: StrategyOutliers;
  /**
   * ¿Cuánto arriesgar por operación? El riesgo de ruina de Van Tharp con sus operaciones en R, para
   * varios % por operación (ver riskOfRuin). No existe en reportes anteriores.
   */
  ruin?: RuinResult[];
  /**
   * Los resultados según el sentimiento del día de la señal (el Fear & Greed de alternative.me), por
   * dirección. No existe en reportes anteriores.
   */
  bySentiment?: SentimentRow[];
}

export interface StrategyOutliers {
  /** La moneda que más sumó y cuántas operaciones tuvo. */
  bestCoin: string;
  bestCoinTrades: number;
  /** Promedio por operación sin esa moneda (null si no queda ninguna operación). */
  withoutBestCoinAvgPct: number | null;
  bestTradePct: number;
  withoutBestTradeAvgPct: number | null;
}

export interface PortfolioProtections {
  /** Los frenos con que se probó (no existe en reportes guardados antes de guardarlos). */
  settings?: ProtectionSettings;
  endEquity: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  taken: number;
  /** Señales que los frenos no dejaron tomar (en el sorteo del medio). */
  blocked: number;
  range: PortfolioRangeResult["range"];
  runs: number;
  betterReturnRuns: number;
  worseReturnRuns: number;
  lowerDrawdownRuns: number;
  higherDrawdownRuns: number;
  /** Diferencia típica de cada sorteo consigo mismo (no existe en reportes anteriores). */
  medianReturnGapPct?: number;
  medianDrawdownGapPct?: number;
}

export interface StrategyReport {
  generatedAt: string;
  timeframe: "1d";
  from: number;
  to: number;
  coins: number;
  summaries: StrategySummary[];
  runs: CoinRun[];
  signals: TodaySignal[];
  /** Monedas que hoy no sirven para las estrategias, con el motivo. */
  filtered: PairVerdict[];
  /** Los patrones de velas y banderas: si le ganan al azar y cuáles aparecieron en los últimos días. */
  patterns?: PatternReport;
}

/** Resumen corto de una prueba, para guardarlo junto a la idea. */
export interface EvidenceStats {
  trades: number;
  winRatePct: number | null;
  avgPct: number | null;
  profitFactor: number | null;
  maxLossStreak: number;
  totalPct?: number;
  maxDrawdownPct?: number;
  coins?: number;
}

/** Lo que se guarda de la estrategia junto a una idea: de dónde sale y qué tan probada está. */
export interface StrategyIdeaMeta {
  id: StrategyId;
  name: string;
  /** "propia": la idea es la señal de la estrategia. "respaldo": la idea es de un análisis y la estrategia coincide. */
  origin: "propia" | "respaldo";
  evidence: EvidenceLevel;
  coinEvidence: EvidenceLevel;
  coin: EvidenceStats;
  pooled: EvidenceStats;
  alsoAgree: StrategyId[];
  age: 0 | 1;
  signalReason: string;
  /** Plan de salida de la estrategia, en precio. */
  plan: ExitPlan;
  period: { from: number; to: number };
}

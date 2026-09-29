import type { BacktestTrade } from "./backtest";
import { activeProtections, locksFor, protectionLookbackMs, type ClosedTradeInfo, type ProtectionSettings } from "./protections";
import { drawdownPeriods, type DrawdownPeriod } from "./drawdowns";
import { maxDrawdownPct } from "./stats";

// Un portafolio que sigue una estrategia en todas las monedas a la vez, como el resumen de
// freqtrade: capital inicial, un máximo de operaciones abiertas y el mismo tamaño para cada una
// (una parte del valor del portafolio, reinvirtiendo lo ganado). Contesta la pregunta que todos
// hacen: "¿cuánto habría ganado con 10.000 US$?", junto con la peor caída que habría aguantado.

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const YEAR = 365 * DAY;

export interface PortfolioBacktestOptions {
  startEquity: number;
  /** Operaciones abiertas a la vez como máximo: cada una usa 1/maxOpen del portafolio. */
  maxOpen: number;
  /** Sorteo para desempatar señales del mismo día (ver tieBreak). */
  seed?: number;
  /**
   * Frenos de seguridad que se respetan, como `--enable-protections` de freqtrade: una señal que
   * llega con una pausa activa (para todas las monedas o para la suya) no se toma.
   */
  protections?: ProtectionSettings;
}

export const DEFAULT_PORTFOLIO_BACKTEST: PortfolioBacktestOptions = { startEquity: 10_000, maxOpen: 5 };

export interface PortfolioBacktestResult {
  startEquity: number;
  endEquity: number;
  totalReturnPct: number;
  /** Rendimiento anual compuesto (null si el período es muy corto para anualizar). */
  cagrPct: number | null;
  /** Peor caída del valor del portafolio (con lo abierto valorizado a lo que costó). */
  maxDrawdownPct: number;
  maxOpen: number;
  /** Operaciones que tomó y señales que no cupieron porque ya tenía el máximo abierto. */
  taken: number;
  skipped: number;
  /** Señales que los frenos no dejaron tomar (0 sin frenos). */
  blocked: number;
  from: number;
  to: number;
  /** Valor del portafolio al final de cada semana con cierres (para el gráfico). */
  curve: Array<{ t: number; equity: number }>;
  /** Las peores caídas (hasta 3) y cuándo se recuperó cada una, con todos los cierres (no sólo los del gráfico). */
  drawdowns?: DrawdownPeriod[];
}

/** El resultado típico de varios sorteos, con el peor y el mejor (ver simulatePortfolioRange). */
export interface PortfolioRangeResult extends PortfolioBacktestResult {
  range: { minReturnPct: number; maxReturnPct: number; runs: number };
}

type SymbolTrade = BacktestTrade & { symbol: string };

/**
 * Un número fijo para desempatar señales del mismo día (FNV-1a del sorteo, la moneda y la fecha):
 * el orden parece sorteado, no favorece a ninguna moneda por su nombre y no cambia de una prueba a
 * otra con el mismo sorteo.
 */
function tieBreak(trade: SymbolTrade, seed: number): number {
  let hash = 0x811c9dc5;
  for (const ch of `${seed}|${trade.symbol}|${trade.entryTime}`) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

/**
 * Simula el portafolio con las operaciones ya probadas de cada moneda. Si el mismo día hay más
 * señales que lugares, se toman en un orden fijo (ver tieBreak): no depende del orden en que
 * llegan, que sale del volumen de hoy y cambiaría el resultado de una foto a otra. Una operación
 * que termina el mismo día en que empieza otra libera su lugar antes.
 */
export function simulatePortfolio(
  trades: readonly SymbolTrade[],
  options: PortfolioBacktestOptions = DEFAULT_PORTFOLIO_BACKTEST,
): PortfolioBacktestResult | null {
  if (trades.length === 0) return null;
  const seed = options.seed ?? 0;
  const entries = [...trades].sort((a, b) => a.entryTime - b.entryTime || tieBreak(a, seed) - tieBreak(b, seed));
  let cash = options.startEquity;
  let open: Array<{ trade: SymbolTrade; stake: number }> = [];
  const points: Array<{ t: number; equity: number }> = [{ t: entries[0]!.entryTime, equity: options.startEquity }];
  let taken = 0;
  let skipped = 0;
  let blocked = 0;
  // Lo cerrado, en orden, para los frenos: cada señal mira sólo lo reciente (desde `recentFrom`).
  const closed: ClosedTradeInfo[] = [];
  let recentFrom = 0;

  const invested = () => open.reduce((sum, o) => sum + o.stake, 0);
  const closeUntil = (time: number) => {
    const closing = open.filter((o) => o.trade.exitTime <= time).sort((a, b) => a.trade.exitTime - b.trade.exitTime);
    for (const o of closing) {
      cash += o.stake * (1 + o.trade.returnPct / 100);
      open = open.filter((x) => x !== o);
      closed.push({ symbol: o.trade.symbol, closedAt: o.trade.exitTime, reason: o.trade.reason, pnl: (o.stake * o.trade.returnPct) / 100 });
      points.push({ t: o.trade.exitTime, equity: cash + invested() });
    }
  };
  const paused = (trade: SymbolTrade): boolean => {
    const settings = options.protections;
    if (!settings?.enabled) return false;
    const since = trade.entryTime - protectionLookbackMs(settings);
    while (recentFrom < closed.length && closed[recentFrom]!.closedAt < since) recentFrom++;
    // El valor del portafolio con lo abierto a lo que costó, igual que el resto de la simulación.
    const locks = activeProtections(closed.slice(recentFrom), trade.entryTime, settings, cash + invested(), open.length);
    return locksFor(trade.symbol, locks).length > 0;
  };

  for (const trade of entries) {
    closeUntil(trade.entryTime);
    if (open.length >= options.maxOpen) {
      skipped++;
      continue;
    }
    if (paused(trade)) {
      blocked++;
      continue;
    }
    const stake = Math.min(cash, (cash + invested()) / options.maxOpen);
    if (!(stake > 0)) {
      skipped++;
      continue;
    }
    cash -= stake;
    open.push({ trade, stake });
    taken++;
  }
  closeUntil(Number.POSITIVE_INFINITY);

  const endEquity = cash;
  const from = entries[0]!.entryTime;
  const to = Math.max(...trades.map((t) => t.exitTime));
  const years = (to - from) / YEAR;
  // El gráfico guarda el último valor de cada semana y de cada mes (una semana que cruza de mes
  // guarda los dos: así el mes a mes cierra cada mes en su fecha). Con años de operaciones, unos
  // 250 puntos.
  const weekly = new Map<string, { t: number; equity: number }>();
  for (const point of points) {
    const date = new Date(point.t);
    weekly.set(`${Math.floor(point.t / WEEK)}|${date.getUTCFullYear()}-${date.getUTCMonth()}`, point);
  }
  return {
    startEquity: options.startEquity,
    endEquity,
    totalReturnPct: (endEquity / options.startEquity - 1) * 100,
    cagrPct: years >= 0.5 && endEquity > 0 ? ((endEquity / options.startEquity) ** (1 / years) - 1) * 100 : null,
    maxDrawdownPct: maxDrawdownPct(points.map((p) => p.equity)),
    maxOpen: options.maxOpen,
    taken,
    skipped,
    blocked,
    from,
    to,
    curve: [...weekly.values()],
    drawdowns: drawdownPeriods(points).slice(0, 3),
  };
}

/**
 * Cuando hay más señales que lugares, cuáles se toman cambia bastante el resultado. En vez de un
 * solo número, se simula con varios sorteos del desempate y se devuelve el del medio (con su
 * gráfico), junto con el peor y el mejor resultado.
 */
export function simulatePortfolioRange(
  trades: readonly SymbolTrade[],
  options: PortfolioBacktestOptions = DEFAULT_PORTFOLIO_BACKTEST,
  runs = 20,
): PortfolioRangeResult | null {
  const results: PortfolioBacktestResult[] = [];
  for (let seed = 0; seed < runs; seed++) {
    const result = simulatePortfolio(trades, { ...options, seed });
    if (result) results.push(result);
  }
  return medianRun(results);
}

/** El sorteo del medio (por el valor final), con el peor y el mejor resultado. */
function medianRun(results: readonly PortfolioBacktestResult[]): PortfolioRangeResult | null {
  if (results.length === 0) return null;
  const sorted = [...results].sort((a, b) => a.endEquity - b.endEquity);
  const median = sorted[Math.floor((sorted.length - 1) / 2)]!;
  return {
    ...median,
    range: { minReturnPct: sorted[0]!.totalReturnPct, maxReturnPct: sorted.at(-1)!.totalReturnPct, runs: sorted.length },
  };
}

/** Qué cambian los frenos en el portafolio simulado (ver compareProtections). */
export interface ProtectionsEffect {
  /** El resultado del medio con los frenos, con su rango (como simulatePortfolioRange). */
  braked: PortfolioRangeResult;
  runs: number;
  /** Sorteos en que terminó con más (o menos) plata con los frenos que sin ellos. */
  betterReturnRuns: number;
  worseReturnRuns: number;
  /** Sorteos en que su peor caída fue menor (o mayor) con los frenos. */
  lowerDrawdownRuns: number;
  higherDrawdownRuns: number;
  /**
   * La diferencia típica (mediana) de cada sorteo consigo mismo, con frenos menos sin frenos: en
   * puntos del resultado total y de la peor caída. Los resultados del medio con y sin frenos suelen
   * ser sorteos distintos, así que restarlos no mide bien lo que hacen los frenos.
   */
  medianReturnGapPct: number;
  medianDrawdownGapPct: number;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/**
 * La misma simulación con y sin frenos, sorteo por sorteo: comparar cada sorteo consigo mismo
 * separa el efecto de los frenos del efecto del desempate (que mueve el resultado varios puntos).
 */
export function compareProtections(
  trades: readonly SymbolTrade[],
  protections: ProtectionSettings,
  options: PortfolioBacktestOptions = DEFAULT_PORTFOLIO_BACKTEST,
  runs = 20,
): ProtectionsEffect | null {
  const effect = { runs: 0, betterReturnRuns: 0, worseReturnRuns: 0, lowerDrawdownRuns: 0, higherDrawdownRuns: 0 };
  const brakedRuns: PortfolioBacktestResult[] = [];
  const returnGaps: number[] = [];
  const drawdownGaps: number[] = [];
  // Diferencias de redondeo no cuentan como mejor ni peor.
  const EPSILON = 1e-9;
  for (let seed = 0; seed < runs; seed++) {
    const base = simulatePortfolio(trades, { ...options, protections: undefined, seed });
    const braked = simulatePortfolio(trades, { ...options, protections, seed });
    if (!base || !braked) continue;
    brakedRuns.push(braked);
    returnGaps.push(braked.totalReturnPct - base.totalReturnPct);
    drawdownGaps.push(braked.maxDrawdownPct - base.maxDrawdownPct);
    effect.runs++;
    if (braked.endEquity > base.endEquity * (1 + EPSILON)) effect.betterReturnRuns++;
    if (braked.endEquity < base.endEquity * (1 - EPSILON)) effect.worseReturnRuns++;
    if (braked.maxDrawdownPct < base.maxDrawdownPct - EPSILON) effect.lowerDrawdownRuns++;
    if (braked.maxDrawdownPct > base.maxDrawdownPct + EPSILON) effect.higherDrawdownRuns++;
  }
  const braked = medianRun(brakedRuns);
  return braked ? { braked, ...effect, medianReturnGapPct: median(returnGaps), medianDrawdownGapPct: median(drawdownGaps) } : null;
}

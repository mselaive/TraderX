import type { Direction } from "./types";

// ¿Tus posiciones se mueven juntas? En cripto casi todo sigue a BTC: tres longs en monedas que se
// mueven igual son, en la práctica, una sola apuesta más grande (y el riesgo abierto de verdad es
// mayor de lo que parece). Es el análisis de correlación de los motores de riesgo de bots como Jesse.

export interface DailyCloseLike {
  /** Apertura de la vela diaria (ms). */
  t: number;
  close: number;
}

/** Los rendimientos diarios (logarítmicos) de las fechas que tienen las dos series, en el mismo orden. */
export function alignedReturns(a: readonly DailyCloseLike[], b: readonly DailyCloseLike[]): [number[], number[]] {
  const closesB = new Map(b.map((c) => [c.t, c.close]));
  const common = [...a].sort((x, y) => x.t - y.t).filter((c) => closesB.has(c.t) && c.close > 0 && closesB.get(c.t)! > 0);
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 1; i < common.length; i++) {
    const previous = common[i - 1]!;
    const current = common[i]!;
    x.push(Math.log(current.close / previous.close));
    y.push(Math.log(closesB.get(current.t)! / closesB.get(previous.t)!));
  }
  return [x, y];
}

/** Correlación de Pearson (de −1 a 1), o null con menos de 20 datos o si una serie no se mueve. */
export function correlation(x: readonly number[], y: readonly number[]): number | null {
  const n = Math.min(x.length, y.length);
  if (n < 20) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += x[i]!;
    sumY += y[i]!;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i]! - meanX;
    const dy = y[i]! - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX <= 0 || varY <= 0) return null;
  return Math.max(-1, Math.min(1, cov / Math.sqrt(varX * varY)));
}

/**
 * Cuánto se mueve una moneda cuando el mercado (BTC) se mueve 1 %: la beta, con los rendimientos
 * diarios de las fechas que tienen las dos, y su correlación. null con menos de 20 días.
 */
export function betaTo(market: readonly DailyCloseLike[], coin: readonly DailyCloseLike[]): { beta: number; correlation: number } | null {
  const [x, y] = alignedReturns(market, coin);
  const r = correlation(x, y);
  if (r === null) return null;
  const n = Math.min(x.length, y.length);
  const meanX = x.reduce((sum, v) => sum + v, 0) / n;
  const meanY = y.reduce((sum, v) => sum + v, 0) / n;
  let cov = 0;
  let varX = 0;
  for (let i = 0; i < n; i++) {
    cov += (x[i]! - meanX) * (y[i]! - meanY);
    varX += (x[i]! - meanX) ** 2;
  }
  return varX > 0 ? { beta: cov / varX, correlation: r } : null;
}

export interface CorrelatedPosition {
  symbol: string;
  direction: Direction;
  /** Correlación de los precios en los últimos días (de −1 a 1). */
  correlation: number;
  /** "suma": gana y pierde junto con la nueva (la misma apuesta); "cubre": una compensa a la otra. */
  effect: "suma" | "cubre";
}

/** Desde cuánta correlación dos posiciones cuentan como la misma apuesta (o como una cobertura). */
export const CORRELATION_THRESHOLD = 0.7;

/**
 * Qué posiciones abiertas se mueven con una operación nueva. Dos longs (o dos shorts) en monedas
 * que suben y bajan juntas suman riesgo; un long y un short en monedas así se cubren entre sí.
 * Se miran las fechas que tienen las dos (lo normal: los últimos 90 días).
 */
export function correlatedPositions(
  trade: { symbol: string; direction: Direction; closes: readonly DailyCloseLike[] },
  positions: ReadonlyArray<{ symbol: string; direction: Direction; closes: readonly DailyCloseLike[] }>,
  threshold = CORRELATION_THRESHOLD,
): CorrelatedPosition[] {
  const found: CorrelatedPosition[] = [];
  for (const position of positions) {
    const value = position.symbol === trade.symbol ? 1 : correlation(...alignedReturns(trade.closes, position.closes));
    if (value === null) continue;
    // Si van en sentidos contrarios, que los precios suban juntos significa que una compensa a la otra.
    const effective = trade.direction === position.direction ? value : -value;
    if (Math.abs(effective) < threshold) continue;
    found.push({ symbol: position.symbol, direction: position.direction, correlation: value, effect: effective > 0 ? "suma" : "cubre" });
  }
  return found.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));
}

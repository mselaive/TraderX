import type { Candle } from "./types";

// Todas las series devuelven un arreglo del mismo largo que la entrada,
// con NaN en las posiciones donde todavía no hay datos suficientes.

function nanArray(length: number): number[] {
  return new Array<number>(length).fill(Number.NaN);
}

export function sma(values: readonly number[], period: number): number[] {
  const out = nanArray(values.length);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** Media móvil exponencial, sembrada con la media simple de los primeros `period` valores. */
export function ema(values: readonly number[], period: number): number[] {
  const out = nanArray(values.length);
  if (period <= 0 || values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += values[i]!;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function toRsi(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

/** RSI con el suavizado de Wilder. */
export function rsi(closes: readonly number[], period = 14): number[] {
  const out = nanArray(closes.length);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i]! - closes[i - 1]!;
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = toRsi(avgGain, avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i]! - closes[i - 1]!;
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
    out[i] = toRsi(avgGain, avgLoss);
  }
  return out;
}

export function trueRange(candles: readonly Candle[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prevClose = candles[i - 1]!.close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
}

/** ATR con el suavizado de Wilder. */
export function atr(candles: readonly Candle[], period = 14): number[] {
  const out = nanArray(candles.length);
  if (candles.length <= period) return out;
  const tr = trueRange(candles);
  let prev = 0;
  for (let i = 1; i <= period; i++) prev += tr[i]!;
  prev /= period;
  out[period] = prev;
  for (let i = period + 1; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr[i]!) / period;
    out[i] = prev;
  }
  return out;
}

export interface MacdSeries {
  macd: number[];
  signal: number[];
  histogram: number[];
}

export function macd(closes: readonly number[], fast = 12, slow = 26, signalPeriod = 9): MacdSeries {
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const line = closes.map((_, i) => emaFast[i]! - emaSlow[i]!);
  const signal = nanArray(closes.length);
  const firstValid = line.findIndex((v) => !Number.isNaN(v));
  if (firstValid >= 0) {
    ema(line.slice(firstValid), signalPeriod).forEach((v, j) => {
      signal[firstValid + j] = v;
    });
  }
  const histogram = line.map((v, i) => v - signal[i]!);
  return { macd: line, signal, histogram };
}

export interface BollingerSeries {
  middle: number[];
  upper: number[];
  lower: number[];
}

export function bollinger(closes: readonly number[], period = 20, mult = 2): BollingerSeries {
  const middle = sma(closes, period);
  const upper = nanArray(closes.length);
  const lower = nanArray(closes.length);
  for (let i = period - 1; i < closes.length; i++) {
    const mean = middle[i]!;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) variance += (closes[j]! - mean) ** 2;
    const sd = Math.sqrt(variance / period);
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { middle, upper, lower };
}

export interface AdxSeries {
  adx: number[];
  plusDi: number[];
  minusDi: number[];
}

/**
 * ADX de Wilder: qué tan fuerte es la tendencia (no su dirección). Sobre 20-25 hay tendencia;
 * bajo 20 el mercado está de lado. +DI y −DI dicen quién manda: compradores o vendedores.
 */
export function adx(candles: readonly Candle[], period = 14): AdxSeries {
  const n = candles.length;
  const out: AdxSeries = { adx: nanArray(n), plusDi: nanArray(n), minusDi: nanArray(n) };
  if (n <= period * 2) return out;
  const tr = trueRange(candles);
  let smoothTr = 0;
  let smoothPlus = 0;
  let smoothMinus = 0;
  const dx = nanArray(n);
  for (let i = 1; i < n; i++) {
    const up = candles[i]!.high - candles[i - 1]!.high;
    const down = candles[i - 1]!.low - candles[i]!.low;
    const plusDm = up > down && up > 0 ? up : 0;
    const minusDm = down > up && down > 0 ? down : 0;
    if (i <= period) {
      smoothTr += tr[i]!;
      smoothPlus += plusDm;
      smoothMinus += minusDm;
      if (i < period) continue;
    } else {
      smoothTr = smoothTr - smoothTr / period + tr[i]!;
      smoothPlus = smoothPlus - smoothPlus / period + plusDm;
      smoothMinus = smoothMinus - smoothMinus / period + minusDm;
    }
    const plusDi = smoothTr === 0 ? 0 : (100 * smoothPlus) / smoothTr;
    const minusDi = smoothTr === 0 ? 0 : (100 * smoothMinus) / smoothTr;
    out.plusDi[i] = plusDi;
    out.minusDi[i] = minusDi;
    const sum = plusDi + minusDi;
    dx[i] = sum === 0 ? 0 : (100 * Math.abs(plusDi - minusDi)) / sum;
  }
  // El primer ADX es el promedio de los primeros `period` DX; después se suaviza igual que el RSI.
  let prev = 0;
  for (let i = period; i < period * 2; i++) prev += dx[i]!;
  prev /= period;
  out.adx[period * 2 - 1] = prev;
  for (let i = period * 2; i < n; i++) {
    prev = (prev * (period - 1) + dx[i]!) / period;
    out.adx[i] = prev;
  }
  return out;
}

/** Máximo de los últimos `period` valores (incluye el actual). */
export function rollingMax(values: readonly number[], period: number): number[] {
  const out = nanArray(values.length);
  for (let i = period - 1; i < values.length; i++) {
    let max = Number.NEGATIVE_INFINITY;
    for (let j = i - period + 1; j <= i; j++) max = Math.max(max, values[j]!);
    out[i] = max;
  }
  return out;
}

/** Mínimo de los últimos `period` valores (incluye el actual). */
export function rollingMin(values: readonly number[], period: number): number[] {
  const out = nanArray(values.length);
  for (let i = period - 1; i < values.length; i++) {
    let min = Number.POSITIVE_INFINITY;
    for (let j = i - period + 1; j <= i; j++) min = Math.min(min, values[j]!);
    out[i] = min;
  }
  return out;
}

/** Último valor finito de una serie, o NaN si no hay ninguno. */
export function lastValue(values: readonly number[]): number {
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i]!;
    if (Number.isFinite(v)) return v;
  }
  return Number.NaN;
}

/** Variación porcentual entre el cierre de hace `bars` velas y el último cierre. */
export function pctChange(closes: readonly number[], bars: number): number {
  const n = closes.length;
  if (n <= bars) return Number.NaN;
  const from = closes[n - 1 - bars]!;
  return ((closes[n - 1]! - from) / from) * 100;
}

export type Trend = "alcista" | "bajista" | "lateral";

export interface TechnicalSnapshot {
  price: number;
  change1Pct: number;
  change7Pct: number;
  change30Pct: number;
  ema20: number;
  ema50: number;
  ema200: number | null;
  rsi14: number;
  macd: number;
  macdSignal: number;
  macdHistogram: number;
  atr14: number;
  atrPct: number;
  bbWidthPct: number;
  volumeRatio: number;
  high20: number;
  low20: number;
  distToHigh20Pct: number;
  distToLow20Pct: number;
  trend: Trend;
  candles: number;
}

export const MIN_CANDLES_FOR_SNAPSHOT = 60;

/** Resume una serie de velas cerradas en los números que usa el análisis técnico. */
export function technicalSnapshot(candles: readonly Candle[]): TechnicalSnapshot {
  if (candles.length < MIN_CANDLES_FOR_SNAPSHOT) {
    throw new RangeError(`Se necesitan al menos ${MIN_CANDLES_FOR_SNAPSHOT} velas; hay ${candles.length}`);
  }
  const closes = candles.map((c) => c.close);
  const n = closes.length;
  const price = closes[n - 1]!;

  const ema20 = ema(closes, 20);
  const ema50 = ema(closes, 50);
  const ema200 = n >= 200 ? lastValue(ema(closes, 200)) : null;
  const m = macd(closes);
  const atrValue = lastValue(atr(candles, 14));
  const bb = bollinger(closes, 20, 2);
  const bbMiddle = lastValue(bb.middle);

  const recent = candles.slice(-20);
  const high20 = Math.max(...recent.map((c) => c.high));
  const low20 = Math.min(...recent.map((c) => c.low));
  const avgVolume20 = recent.reduce((sum, c) => sum + c.quoteVolume, 0) / recent.length;

  const e20 = lastValue(ema20);
  const e50 = lastValue(ema50);
  const ema50Slope = e50 - ema50[n - 6]!;
  let trend: Trend = "lateral";
  if (price > e50 && e20 > e50 && ema50Slope > 0) trend = "alcista";
  else if (price < e50 && e20 < e50 && ema50Slope < 0) trend = "bajista";

  return {
    price,
    change1Pct: pctChange(closes, 1),
    change7Pct: pctChange(closes, 7),
    change30Pct: pctChange(closes, 30),
    ema20: e20,
    ema50: e50,
    ema200,
    rsi14: lastValue(rsi(closes, 14)),
    macd: lastValue(m.macd),
    macdSignal: lastValue(m.signal),
    macdHistogram: lastValue(m.histogram),
    atr14: atrValue,
    atrPct: (atrValue / price) * 100,
    bbWidthPct: ((lastValue(bb.upper) - lastValue(bb.lower)) / bbMiddle) * 100,
    volumeRatio: avgVolume20 > 0 ? candles[n - 1]!.quoteVolume / avgVolume20 : Number.NaN,
    high20,
    low20,
    distToHigh20Pct: ((high20 - price) / price) * 100,
    distToLow20Pct: ((price - low20) / price) * 100,
    trend,
    candles: n,
  };
}

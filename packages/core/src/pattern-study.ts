import { clusteredEdge } from "./clustered";
import { atr } from "./indicators";
import { PATTERN_IDS, candlePatternsAt, flagAt, type FlagPattern, type PatternId } from "./patterns";
import type { Candle, Direction } from "./types";

// ¿Funcionan de verdad los patrones? Para cada uno, en todas las monedas: cuánto se movió el precio
// 1, 3, 5 y 10 días después, hacia donde anticipaba, contra lo mismo en días elegidos al azar de la
// misma moneda (con la misma mezcla de alcistas y bajistas). En un mercado que subió, cualquier
// señal alcista se ve bien: la comparación con el azar separa el patrón de la subida. Y para no
// creerle a una casualidad, se mira también si se sostiene en las dos mitades del historial.
//
// La comparación no se sortea (así el veredicto no cambia por la suerte del sorteo): es una prueba
// t de la diferencia contra el promedio de los días de cada moneda. Las veces cercanas en el tiempo
// no son independientes (cuando el mercado se mueve, se mueve todo junto, y los plazos de días
// vecinos se pisan), así que la incertidumbre se calcula agrupando las veces por tramos de tiempo
// (errores estándar agrupados): diez monedas con el mismo patrón la misma semana pesan casi como una.

export const PATTERN_HORIZONS = [1, 3, 5, 10] as const;
/** El plazo con que se juzga cada patrón: una semana. */
export const PATTERN_MAIN_HORIZON = 5;
/** Con menos veces que esto no hay veredicto (y con menos de la mitad, una mitad no se compara). */
export const MIN_PATTERN_OCCURRENCES = 30;
/** Le gana al azar: en 95 de cada 100 sorteos a una semana, y en 75 de cada 100 en cada mitad del historial. */
const BEATS_MAIN = 95;
const BEATS_HALF = 75;
/** Un mismo patrón en la misma moneda dentro de estas velas cuenta una vez (tres velas verdes seguidas no son dos patrones). */
const DEDUPE_BARS = 3;
const DAY = 86_400_000;
/** Largo de los tramos en que se agrupan las veces para medir la incertidumbre: una semana, o el doble del plazo. */
const clusterDays = (days: number) => Math.max(7, 2 * days);

/** Un patrón que termina en una vela, con la dirección que anticipa (y la bandera, si es una). */
export interface PatternHit {
  id: PatternId;
  direction: Direction;
  flag?: FlagPattern;
}

/** Los patrones que terminan en la vela i: los de velas y la bandera. Sólo mira velas hasta la i. */
export function patternsAt(candles: readonly Candle[], atrs: readonly number[], i: number): PatternHit[] {
  const hits: PatternHit[] = candlePatternsAt(candles, i, atrs[i] ?? Number.NaN);
  const flag = flagAt(candles, atrs, i);
  if (flag) hits.push({ id: flag.direction === "long" ? "bandera_alcista" : "bandera_bajista", direction: flag.direction, flag });
  return hits;
}

export interface PatternHorizonStat {
  days: number;
  /** Veces que se comparó (todas, o las de una mitad). */
  occurrences: number;
  /** % de veces que el precio fue hacia donde anticipaba el patrón. */
  hitRatePct: number;
  /** Movimiento promedio hacia donde anticipaba, en % (negativo: fue en contra). */
  avgPct: number;
  /** Lo mismo en días al azar de las mismas monedas; null sin suficientes veces. */
  baseHitRatePct: number | null;
  baseAvgPct: number | null;
  /** En cuántos de cada 100 sorteos de días al azar le ganaría el patrón (null sin suficientes veces). */
  beatsRandomPct: number | null;
  /** En cuántos tramos de tiempo distintos cayeron esas veces (las de un mismo tramo cuentan juntas). */
  periods?: number;
}

/**
 * le_gana: le gana al azar y se sostiene en las dos mitades del historial. inconstante: le gana en
 * el total, pero no en las dos mitades. peor: le va peor que al azar, en el total y en las dos
 * mitades. azar: no se distingue del azar. pocos: muy pocas veces para saber.
 */
export type PatternVerdict = "le_gana" | "inconstante" | "azar" | "peor" | "pocos";

export const PATTERN_VERDICT_LABEL: Record<PatternVerdict, string> = {
  le_gana: "Le gana al azar",
  inconstante: "Ganó en el total, no en las dos mitades",
  azar: "No se distingue del azar",
  peor: "Le va peor que al azar",
  pocos: "Muy pocas veces para saber",
};

export interface PatternStat {
  id: PatternId;
  occurrences: number;
  /** A 1, 3, 5 y 10 días. */
  horizons: PatternHorizonStat[];
  /** A una semana, en la primera y en la segunda mitad del historial. */
  halves: PatternHorizonStat[];
  /** El doji anticipa las dos direcciones (según lo que venía antes): a una semana, cada una. */
  byDirection?: Array<PatternHorizonStat & { direction: Direction }>;
  verdict: PatternVerdict;
}

export interface PatternStudy {
  coins: number;
  /** Días que se revisaron, sumando monedas. */
  days: number;
  from: number;
  to: number;
  /** Dónde se parte el historial en dos mitades (apertura de la vela, ms). */
  splitTime: number;
  mainHorizon: number;
  stats: PatternStat[];
}

interface Occurrence {
  coin: number;
  index: number;
  direction: Direction;
  half: 0 | 1;
}

/** Los movimientos de todos los días de una moneda a un plazo: el promedio y en qué parte subió o bajó. */
interface MoveStats {
  mean: number;
  up: number;
  down: number;
}

/** Cuánto cambió el cierre `days` velas después, en %. */
function move(candles: readonly Candle[], index: number, days: number): number {
  return (candles[index + days]!.close / candles[index]!.close - 1) * 100;
}

function moveStats(candles: readonly Candle[], from: number, to: number, days: number): MoveStats | null {
  const n = to - from + 1;
  if (n <= 0) return null;
  let sum = 0;
  let up = 0;
  let down = 0;
  for (let i = from; i <= to; i++) {
    const value = move(candles, i, days);
    sum += value;
    if (value > 0) up++;
    else if (value < 0) down++;
  }
  return { mean: sum / n, up: up / n, down: down / n };
}

/** Mide cada patrón en todas las monedas (sólo velas con los 10 días siguientes conocidos). */
export function studyPatterns(series: ReadonlyArray<{ candles: readonly Candle[] }>, options: { warmup?: number } = {}): PatternStudy {
  const { warmup = 30 } = options;
  const longest = PATTERN_HORIZONS.at(-1)!;
  // Los días de cada moneda que se miran: [first, last], y desde `split` la segunda mitad.
  const ranges = series.map(({ candles }) => {
    const last = candles.length - longest - 1;
    return last >= warmup ? { first: warmup, last, split: warmup } : null;
  });

  // La mitad del historial: la fecha que deja la mitad de los días (sumando monedas) a cada lado.
  const times = series.flatMap(({ candles }, coin) => {
    const range = ranges[coin];
    return range ? candles.slice(range.first, range.last + 1).map((c) => c.openTime) : [];
  });
  times.sort((a, b) => a - b);
  const splitTime = times.length > 0 ? times[Math.floor(times.length / 2)]! : 0;
  series.forEach(({ candles }, coin) => {
    const range = ranges[coin];
    if (!range) return;
    while (range.split <= range.last && candles[range.split]!.openTime < splitTime) range.split++;
  });

  // Los movimientos de cada moneda a cada plazo: en todo el historial y en cada mitad.
  const moves = series.map(({ candles }, coin) => {
    const range = ranges[coin];
    if (!range) return null;
    const parts: Array<[number, number]> = [
      [range.first, range.last],
      [range.first, range.split - 1],
      [range.split, range.last],
    ];
    return parts.map(([from, to]) => PATTERN_HORIZONS.map((days) => moveStats(candles, from, to, days)));
  });

  const found = new Map<PatternId, Occurrence[]>(PATTERN_IDS.map((id) => [id, []]));
  series.forEach(({ candles }, coin) => {
    const range = ranges[coin];
    if (!range) return;
    const atrs = atr(candles, 14);
    // Por patrón y dirección: un doji alcista y uno bajista seguidos son dos veces distintas.
    const last = new Map<string, number>();
    for (let i = range.first; i <= range.last; i++) {
      for (const hit of patternsAt(candles, atrs, i)) {
        const key = `${hit.id}|${hit.direction}`;
        const previous = last.get(key);
        if (previous !== undefined && i - previous <= DEDUPE_BARS) continue;
        last.set(key, i);
        found.get(hit.id)!.push({ coin, index: i, direction: hit.direction, half: i < range.split ? 0 : 1 });
      }
    }
  });

  /** El patrón contra días al azar de las mismas monedas (y de la misma mitad, si se pide). */
  const compare = (occurrences: readonly Occurrence[], days: number, sameHalf: boolean, minimum: number): PatternHorizonStat => {
    const h = PATTERN_HORIZONS.findIndex((d) => d === days);
    const signOf = (o: Occurrence) => (o.direction === "long" ? 1 : -1);
    const values = occurrences.map((o) => signOf(o) * move(series[o.coin]!.candles, o.index, days));
    const n = values.length;
    const avgPct = n > 0 ? values.reduce((sum, v) => sum + v, 0) / n : 0;
    const hitRatePct = n > 0 ? (values.filter((v) => v > 0).length / n) * 100 : 0;
    const base = { days, occurrences: n, hitRatePct, avgPct };
    const none = { ...base, baseHitRatePct: null, baseAvgPct: null, beatsRandomPct: null };
    if (n < minimum) return none;
    // Lo que hacen los días de cada moneda hacia el lado del patrón, y cuánto se apartó cada vez de eso.
    let baseMean = 0;
    let hits = 0;
    const excess = occurrences.map((o, k) => {
      const stats = moves[o.coin]![sameHalf ? 1 + o.half : 0]![h]!;
      const sign = signOf(o);
      baseMean += sign * stats.mean;
      hits += sign > 0 ? stats.up : stats.down;
      return values[k]! - sign * stats.mean;
    });
    baseMean /= n;
    // La certeza de esa diferencia, agrupando por tramo de tiempo (las veces de un tramo se mueven juntas).
    const test = clusteredEdge(
      occurrences.map((o, k) => ({ time: series[o.coin]!.candles[o.index]!.openTime, excess: excess[k]! })),
      clusterDays(days) * DAY,
    );
    if (!test) return none;
    // Con un decimal: el mismo número que se guarda y se muestra decide el veredicto.
    return {
      ...base,
      periods: test.periods,
      baseHitRatePct: (hits / n) * 100,
      baseAvgPct: baseMean,
      beatsRandomPct: Math.round(test.confidencePct * 10) / 10,
    };
  };

  const halfMinimum = Math.ceil(MIN_PATTERN_OCCURRENCES / 2);
  const stats = PATTERN_IDS.map((id): PatternStat => {
    const occurrences = found.get(id)!;
    const horizons = PATTERN_HORIZONS.map((days) => compare(occurrences, days, false, MIN_PATTERN_OCCURRENCES));
    const halves = ([0, 1] as const).map((half) =>
      compare(
        occurrences.filter((o) => o.half === half),
        PATTERN_MAIN_HORIZON,
        true,
        halfMinimum,
      ),
    );
    const longs = occurrences.filter((o) => o.direction === "long");
    const shorts = occurrences.filter((o) => o.direction === "short");
    const byDirection =
      longs.length > 0 && shorts.length > 0
        ? (["long", "short"] as const).map((direction) => ({
            direction,
            ...compare(direction === "long" ? longs : shorts, PATTERN_MAIN_HORIZON, false, halfMinimum),
          }))
        : undefined;
    const main = horizons.find((h) => h.days === PATTERN_MAIN_HORIZON)!;
    return { id, occurrences: occurrences.length, horizons, halves, ...(byDirection ? { byDirection } : {}), verdict: patternVerdict(main, halves) };
  });

  return {
    coins: ranges.filter(Boolean).length,
    days: times.length,
    from: times[0] ?? 0,
    to: times.at(-1) ?? 0,
    splitTime,
    mainHorizon: PATTERN_MAIN_HORIZON,
    stats,
  };
}

/** El veredicto: a una semana contra el azar, y que se sostenga en las dos mitades del historial. */
export function patternVerdict(main: PatternHorizonStat, halves: readonly PatternHorizonStat[]): PatternVerdict {
  if (main.occurrences < MIN_PATTERN_OCCURRENCES || main.beatsRandomPct === null) return "pocos";
  // Redondeados como se muestran ("95 de 100"), para que el número y el veredicto nunca se contradigan.
  const beats = Math.round(main.beatsRandomPct);
  const halvesBeat = halves.map((h) => (h.beatsRandomPct === null ? null : Math.round(h.beatsRandomPct)));
  if (beats >= BEATS_MAIN) {
    return halvesBeat.length > 0 && halvesBeat.every((b) => b !== null && b >= BEATS_HALF) ? "le_gana" : "inconstante";
  }
  if (beats <= 100 - BEATS_MAIN && halvesBeat.length > 0 && halvesBeat.every((b) => b !== null && b <= 100 - BEATS_HALF)) return "peor";
  return "azar";
}

/** Días hacia atrás en que se buscan los patrones recientes (el de hoy, el de ayer y el de anteayer). */
export const RECENT_PATTERN_DAYS = 3;

/** Un patrón de los últimos días en una moneda. */
export interface RecentPattern {
  symbol: string;
  baseAsset: string;
  id: PatternId;
  direction: Direction;
  /** Apertura de la vela del patrón (ms) y su cierre, en precio. */
  time: number;
  close: number;
  /** Velas cerradas desde el patrón (0: la última). */
  age: number;
  /** Cuánto se movió desde el cierre del patrón hasta el último cierre, hacia donde anticipaba (en %). */
  sincePct: number;
  /** Con la bandera: el mástil y la pausa (las velas, por su apertura en ms). */
  flag?: Omit<FlagPattern, "poleFrom" | "flagFrom"> & { poleFromTime: number; flagFromTime: number };
}

/** La prueba de los patrones en todas las monedas y los que aparecieron en los últimos días. */
export interface PatternReport {
  study: PatternStudy;
  recent: RecentPattern[];
}

/** Los patrones de las últimas velas cerradas de una moneda (del más nuevo al más viejo). */
export function recentPatterns(symbol: string, baseAsset: string, candles: readonly Candle[], days = RECENT_PATTERN_DAYS): RecentPattern[] {
  const n = candles.length;
  if (n === 0) return [];
  const atrs = atr(candles, 14);
  const lastClose = candles[n - 1]!.close;
  const out: RecentPattern[] = [];
  for (let age = 0; age < days && n - 1 - age >= 0; age++) {
    const i = n - 1 - age;
    const candle = candles[i]!;
    for (const hit of patternsAt(candles, atrs, i)) {
      const sign = hit.direction === "long" ? 1 : -1;
      out.push({
        symbol,
        baseAsset,
        id: hit.id,
        direction: hit.direction,
        time: candle.openTime,
        close: candle.close,
        age,
        sincePct: sign * (lastClose / candle.close - 1) * 100,
        ...(hit.flag
          ? {
              flag: {
                direction: hit.flag.direction,
                poleStart: hit.flag.poleStart,
                poleEnd: hit.flag.poleEnd,
                poleHeight: hit.flag.poleHeight,
                flagHigh: hit.flag.flagHigh,
                flagLow: hit.flag.flagLow,
                poleFromTime: candles[hit.flag.poleFrom]!.openTime,
                flagFromTime: candles[hit.flag.flagFrom]!.openTime,
              },
            }
          : {}),
      });
    }
  }
  return out;
}

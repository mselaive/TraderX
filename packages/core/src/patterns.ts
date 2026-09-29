import type { Candle, Direction } from "./types";

// Patrones de velas y banderas: formas que se repiten en el gráfico y que, según los libros,
// anticipan hacia dónde va el precio. Aquí se detectan con reglas fijas y mirando sólo las velas
// hasta el día del patrón, para poder medir con años de datos si de verdad funcionan en cripto.
// Como el cripto opera todo el día, casi nunca hay saltos entre una vela y la siguiente: las
// reglas no piden saltos (los libros de acciones sí).

export type CandlePatternId =
  | "martillo"
  | "estrella_fugaz"
  | "envolvente_alcista"
  | "envolvente_bajista"
  | "estrella_manana"
  | "estrella_atardecer"
  | "tres_soldados"
  | "tres_cuervos"
  | "doji";

/** La bandera alcista (rompe hacia arriba) y la bajista (hacia abajo) se miden por separado. */
export type FlagPatternId = "bandera_alcista" | "bandera_bajista";
export type PatternId = CandlePatternId | FlagPatternId;

export interface PatternInfo {
  id: PatternId;
  name: string;
  /** Hacia dónde apunta según los libros (el doji depende de lo que venía antes). */
  bias: "alcista" | "bajista" | "giro";
  /** Cuántas velas usa, en palabras. */
  size: string;
  /** Cómo se ve. */
  looks: string;
  /** Qué dicen los libros que significa. */
  meaning: string;
}

export const PATTERNS: Record<PatternId, PatternInfo> = {
  martillo: {
    id: "martillo",
    name: "Martillo",
    bias: "alcista",
    size: "Una vela",
    looks: "Después de una caída, una vela de cuerpo chico arriba y una mecha larga hacia abajo (al menos el doble del cuerpo).",
    meaning: "Los vendedores empujaron fuerte, pero los compradores devolvieron el precio arriba: la caída podría estar terminando.",
  },
  estrella_fugaz: {
    id: "estrella_fugaz",
    name: "Estrella fugaz",
    bias: "bajista",
    size: "Una vela",
    looks: "Después de una subida, una vela de cuerpo chico abajo y una mecha larga hacia arriba.",
    meaning: "Los compradores empujaron fuerte, pero los vendedores bajaron el precio de vuelta: la subida podría estar terminando.",
  },
  envolvente_alcista: {
    id: "envolvente_alcista",
    name: "Envolvente alcista",
    bias: "alcista",
    size: "Dos velas",
    looks: "Después de una caída, una vela roja y luego una verde más grande que cierra sobre la apertura de la roja.",
    meaning: "Los compradores tomaron el control en un solo día.",
  },
  envolvente_bajista: {
    id: "envolvente_bajista",
    name: "Envolvente bajista",
    bias: "bajista",
    size: "Dos velas",
    looks: "Después de una subida, una vela verde y luego una roja más grande que cierra bajo la apertura de la verde.",
    meaning: "Los vendedores tomaron el control en un solo día.",
  },
  estrella_manana: {
    id: "estrella_manana",
    name: "Estrella de la mañana",
    bias: "alcista",
    size: "Tres velas",
    looks: "Después de una caída: una vela roja grande, una vela chica de duda y una verde que cierra sobre la mitad de la roja.",
    meaning: "La caída pierde fuerza, duda y se da vuelta.",
  },
  estrella_atardecer: {
    id: "estrella_atardecer",
    name: "Estrella del atardecer",
    bias: "bajista",
    size: "Tres velas",
    looks: "Después de una subida: una vela verde grande, una vela chica de duda y una roja que cierra bajo la mitad de la verde.",
    meaning: "La subida pierde fuerza, duda y se da vuelta.",
  },
  tres_soldados: {
    id: "tres_soldados",
    name: "Tres soldados blancos",
    bias: "alcista",
    size: "Tres velas",
    looks: "Tres velas verdes grandes seguidas, cada una cerrando más arriba y con mechas cortas arriba.",
    meaning: "Compras firmes durante tres días: impulso alcista.",
  },
  tres_cuervos: {
    id: "tres_cuervos",
    name: "Tres cuervos negros",
    bias: "bajista",
    size: "Tres velas",
    looks: "Tres velas rojas grandes seguidas, cada una cerrando más abajo y con mechas cortas abajo.",
    meaning: "Ventas firmes durante tres días: impulso bajista.",
  },
  doji: {
    id: "doji",
    name: "Doji",
    bias: "giro",
    size: "Una vela",
    looks: "Una vela casi sin cuerpo: abrió y cerró en el mismo precio, con mechas a los dos lados.",
    meaning: "Indecisión. Después de una subida o una caída, avisaría que el movimiento se agota.",
  },
  bandera_alcista: {
    id: "bandera_alcista",
    name: "Bandera alcista",
    bias: "alcista",
    size: "De 7 a 23 velas",
    looks: "Una subida fuerte (el mástil), una pausa corta y estrecha que no devuelve más de la mitad (la bandera) y un cierre sobre la pausa.",
    meaning: "El impulso sólo se tomó un respiro: la subida seguiría, más o menos otro largo del mástil.",
  },
  bandera_bajista: {
    id: "bandera_bajista",
    name: "Bandera bajista",
    bias: "bajista",
    size: "De 7 a 23 velas",
    looks: "Una caída fuerte (el mástil), una pausa corta y estrecha que no recupera más de la mitad y un cierre bajo la pausa.",
    meaning: "La caída sólo se tomó un respiro: seguiría bajando, más o menos otro largo del mástil.",
  },
};

export const PATTERN_IDS = Object.keys(PATTERNS) as PatternId[];
export const CANDLE_PATTERN_IDS = PATTERN_IDS.filter((id): id is CandlePatternId => !id.startsWith("bandera"));

/** El nombre de un patrón. */
export function patternName(id: PatternId): string {
  return PATTERNS[id].name;
}

/** Un patrón encontrado en una vela, con la dirección que anticipa. */
export interface CandlePatternHit {
  id: CandlePatternId;
  direction: Direction;
}

/** Cuánto se movió el precio en los 5 días antes de la vela `start` (en %), o null sin historia. */
function priorChangePct(candles: readonly Candle[], start: number): number | null {
  if (start < 6) return null;
  const before = candles[start - 1]!.close;
  const earlier = candles[start - 6]!.close;
  return earlier > 0 ? (before / earlier - 1) * 100 : null;
}

/** Una caída (o subida) previa: al menos 2 % en los 5 días anteriores. */
const PRIOR_MOVE_PCT = 2;

const body = (c: Candle) => Math.abs(c.close - c.open);
const range = (c: Candle) => c.high - c.low;
const upper = (c: Candle) => c.high - Math.max(c.open, c.close);
const lower = (c: Candle) => Math.min(c.open, c.close) - c.low;
const green = (c: Candle) => c.close > c.open;
const red = (c: Candle) => c.close < c.open;

/**
 * Los patrones de velas que terminan en la vela `i` (sólo mira velas hasta la i). `atr` es el
 * movimiento de un día normal en esa vela: las velas muy chicas no cuentan.
 */
export function candlePatternsAt(candles: readonly Candle[], i: number, atr: number): CandlePatternHit[] {
  const c = candles[i];
  if (!c || !(atr > 0) || !(range(c) > 0)) return [];
  const hits: CandlePatternHit[] = [];
  const add = (id: CandlePatternId, direction: Direction) => hits.push({ id, direction });
  const r = range(c);
  const b = body(c);

  // De una vela: martillo, estrella fugaz y doji.
  const prior1 = priorChangePct(candles, i);
  if (prior1 !== null && r >= 0.5 * atr) {
    if (prior1 <= -PRIOR_MOVE_PCT && b <= 0.35 * r && lower(c) >= 2 * b && lower(c) >= 0.55 * r && upper(c) <= 0.15 * r) add("martillo", "long");
    if (prior1 >= PRIOR_MOVE_PCT && b <= 0.35 * r && upper(c) >= 2 * b && upper(c) >= 0.55 * r && lower(c) <= 0.15 * r) add("estrella_fugaz", "short");
    if (b <= 0.1 * r && Math.abs(prior1) >= PRIOR_MOVE_PCT) add("doji", prior1 > 0 ? "short" : "long");
  }

  // De dos velas: envolventes. En cripto la vela abre casi siempre donde cerró la anterior, pero
  // no exacto (unos centavos arriba o abajo): se tolera una diferencia mínima para no descartarlas al azar.
  const p = candles[i - 1];
  const prior2 = priorChangePct(candles, i - 1);
  const openSlack = 0.05 * atr;
  if (p && prior2 !== null && b >= 0.5 * atr && b > body(p)) {
    if (prior2 <= -PRIOR_MOVE_PCT && red(p) && green(c) && c.close > p.open && c.open <= p.close + openSlack) add("envolvente_alcista", "long");
    if (prior2 >= PRIOR_MOVE_PCT && green(p) && red(c) && c.close < p.open && c.open >= p.close - openSlack) add("envolvente_bajista", "short");
  }

  // De tres velas: estrellas y soldados o cuervos.
  const a = candles[i - 2];
  if (a && p) {
    const prior3 = priorChangePct(candles, i - 2);
    const bigFirst = body(a) >= 0.6 * atr;
    const smallMiddle = body(p) <= 0.3 * atr && body(p) <= 0.5 * body(a);
    if (prior3 !== null && bigFirst && smallMiddle && b >= 0.5 * body(a)) {
      const middleOfFirst = (a.open + a.close) / 2;
      if (prior3 <= -PRIOR_MOVE_PCT && red(a) && green(c) && c.close > middleOfFirst) add("estrella_manana", "long");
      if (prior3 >= PRIOR_MOVE_PCT && green(a) && red(c) && c.close < middleOfFirst) add("estrella_atardecer", "short");
    }
    const three = [a, p, c];
    const strong = three.every((x) => body(x) >= 0.4 * atr);
    if (strong && three.every(green) && a.close < p.close && p.close < c.close && three.every((x) => upper(x) <= 0.3 * body(x))) add("tres_soldados", "long");
    if (strong && three.every(red) && a.close > p.close && p.close > c.close && three.every((x) => lower(x) <= 0.3 * body(x))) add("tres_cuervos", "short");
  }
  return hits;
}

/** Una bandera que rompe en una vela: el mástil (el impulso fuerte), la pausa y la ruptura. */
export interface FlagPattern {
  direction: Direction;
  /** Índice de la primera vela del mástil y de la primera de la bandera (la pausa). */
  poleFrom: number;
  flagFrom: number;
  /** Desde dónde y hasta dónde fue el mástil, en precio (para un long, de abajo hacia arriba). */
  poleStart: number;
  poleEnd: number;
  /** El largo del mástil, en precio: el objetivo clásico es repetirlo desde la ruptura. */
  poleHeight: number;
  /** El techo y el piso de la bandera. */
  flagHigh: number;
  flagLow: number;
}

/** Largo de la bandera (la pausa) y del mástil, en velas. */
const FLAG_BARS = [3, 12] as const;
const POLE_BARS = [3, 10] as const;
/** El mástil tiene que moverse al menos esto, en días normales (ATR). */
const POLE_ATR = 3;

/**
 * ¿Rompe una bandera en la vela `i`? Sólo mira velas hasta la i. Bandera alcista: un mástil (una
 * subida de al menos 3 días normales en 3 a 10 velas, que termina en su máximo), una pausa de 3 a
 * 12 velas desde ese máximo que no lo pasa, no devuelve más de la mitad y es estrecha (su rango es
 * a lo más la mitad del mástil), y hoy un cierre sobre el techo de la pausa. La bajista es al revés.
 */
export function flagAt(candles: readonly Candle[], atrs: readonly number[], i: number): FlagPattern | null {
  const today = candles[i];
  if (!today) return null;
  for (let flagLen = FLAG_BARS[0]; flagLen <= FLAG_BARS[1]; flagLen++) {
    const flagFrom = i - flagLen;
    if (flagFrom < 1) break;
    let flagHigh = Number.NEGATIVE_INFINITY;
    let flagLow = Number.POSITIVE_INFINITY;
    for (let k = flagFrom; k < i; k++) {
      flagHigh = Math.max(flagHigh, candles[k]!.high);
      flagLow = Math.min(flagLow, candles[k]!.low);
    }
    const poleAtr = atrs[flagFrom - 1];
    if (poleAtr === undefined || !(poleAtr > 0)) continue;
    // Entre los mástiles que calzan, el más alto: el impulso completo, desde donde partió.
    let best: FlagPattern | null = null;
    for (let poleLen = POLE_BARS[0]; poleLen <= POLE_BARS[1]; poleLen++) {
      const poleFrom = flagFrom - poleLen;
      if (poleFrom < 0) break;
      let top = Number.NEGATIVE_INFINITY;
      let topAt = poleFrom;
      let bottom = Number.POSITIVE_INFINITY;
      let bottomAt = poleFrom;
      // Con empates, la última vela: el extremo del mástil tiene que ser su última vela.
      for (let k = poleFrom; k < flagFrom; k++) {
        const candle = candles[k]!;
        if (candle.high >= top) {
          top = candle.high;
          topAt = k;
        }
        if (candle.low <= bottom) {
          bottom = candle.low;
          bottomAt = k;
        }
      }
      const height = top - bottom;
      if (height < POLE_ATR * poleAtr || (best && height <= best.poleHeight)) continue;
      const tight = flagHigh - flagLow <= 0.5 * height;
      // La pausa empieza justo después del extremo del mástil: así el retroceso y el largo de la
      // pausa se miden desde ahí (si no, un retroceso grande podría esconderse dentro del mástil).
      const poleEnd = flagFrom - 1;
      // Alcista: el mástil sube (el piso antes que el techo) y la pausa se queda arriba.
      if (topAt === poleEnd && bottomAt < topAt && tight && flagHigh <= top + 0.25 * poleAtr && flagLow >= top - 0.5 * height && today.close > flagHigh) {
        best = { direction: "long", poleFrom, flagFrom, poleStart: bottom, poleEnd: top, poleHeight: height, flagHigh, flagLow };
      }
      // Bajista: el mástil baja y la pausa se queda abajo.
      if (bottomAt === poleEnd && topAt < bottomAt && tight && flagLow >= bottom - 0.25 * poleAtr && flagHigh <= bottom + 0.5 * height && today.close < flagLow) {
        best = { direction: "short", poleFrom, flagFrom, poleStart: top, poleEnd: bottom, poleHeight: height, flagHigh, flagLow };
      }
    }
    if (best) return best;
  }
  return null;
}

export function isPatternId(value: unknown): value is PatternId {
  return typeof value === "string" && Object.hasOwn(PATTERNS, value);
}

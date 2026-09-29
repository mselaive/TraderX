import { fmt, fmtPrice } from "./format";
import { adx, atr, bollinger, ema, macd, rollingMax, rollingMin, rsi, sma } from "./indicators";
import { flagAt, type FlagPattern } from "./patterns";
import type { ExitPlan } from "./portfolio";
import type { Candle, Direction } from "./types";

// Estrategias con reglas fijas: el código decide cuándo hay señal, sin IA. Los parámetros son
// los clásicos de cada estrategia y no se ajustan mirando el pasado, para no engañarnos: una
// estrategia afinada con la historia se ve perfecta en la prueba y falla en el futuro. (La
// bandera es la excepción: quedó sólo alcista después de ver que la bajista perdía.)
// Todas usan velas diarias cerradas: la señal aparece al cierre y se entra en la vela siguiente.

export const STRATEGY_IDS = ["cruce-medias", "retroceso", "ruptura", "rebote-bandas", "giro-macd", "bandera"] as const;
export type StrategyId = (typeof STRATEGY_IDS)[number];

export function isStrategyId(value: unknown): value is StrategyId {
  return typeof value === "string" && (STRATEGY_IDS as readonly string[]).includes(value);
}

export interface ExitRules {
  /** Stop inicial, en ATR diarios ("días normales") desde la entrada. */
  stopAtr: number;
  /**
   * Objetivo en ATR desde la entrada, la media de 20 días (para volver a la media) o el largo del
   * mástil de la bandera desde la entrada (`factor` veces).
   */
  target: { kind: "atr"; atr: number } | { kind: "media" } | { kind: "mastil"; factor: number };
  /** Mover el stop a la entrada cuando la ganancia llegue a N veces lo arriesgado (R). */
  breakevenAtR: number | null;
  /** Stop móvil a N ATR del mejor precio, desde que la ganancia llegue a `afterR` veces lo arriesgado. */
  trailing: { atr: number; afterR: number } | null;
  /** Cierre por tiempo: días máximos dentro de la operación. */
  maxBars: number;
}

export interface StrategyInfo {
  id: StrategyId;
  name: string;
  /** El tipo de estrategia, en palabras simples. */
  style: string;
  summary: string;
  long: string[];
  short: string[];
  exits: ExitRules;
  worksWhen: string;
  failsWhen: string;
  lesson: string;
}

export const STRATEGIES: Record<StrategyId, StrategyInfo> = {
  "cruce-medias": {
    id: "cruce-medias",
    name: "Cruce de medias",
    style: "Seguir la tendencia",
    summary: "Entra cuando la media de 20 días cruza la de 50 y la tendencia tiene fuerza.",
    long: [
      "La media móvil de 20 días (EMA 20) cruza hacia arriba la de 50 días (EMA 50).",
      "El ADX está sobre 20: la tendencia tiene fuerza.",
      "El precio cierra sobre la EMA 50.",
    ],
    short: [
      "La EMA 20 cruza hacia abajo la EMA 50.",
      "El ADX está sobre 20: la tendencia tiene fuerza.",
      "El precio cierra bajo la EMA 50.",
    ],
    exits: { stopAtr: 2, target: { kind: "atr", atr: 5 }, breakevenAtR: null, trailing: { atr: 2.5, afterR: 1 }, maxBars: 30 },
    worksWhen: "Cuando el mercado avanza en una dirección durante semanas.",
    failsWhen: "En mercados de lado: las medias se cruzan una y otra vez y cada señal termina en el stop.",
    lesson: "Gana pocas veces, pero cuando gana suele ganar más de lo que pierde. Aguantar varios stops seguidos es parte del plan.",
  },
  retroceso: {
    id: "retroceso",
    name: "Retroceso en tendencia",
    style: "Comprar la caída dentro de una subida",
    summary: "Dentro de una tendencia larga, entra cuando el RSI sale de un retroceso corto.",
    long: [
      "El precio y la EMA 50 están sobre la EMA 200: la tendencia de fondo es alcista.",
      "El RSI había bajado de 40 (un retroceso) y hoy vuelve a cerrar sobre 40.",
    ],
    short: [
      "El precio y la EMA 50 están bajo la EMA 200: la tendencia de fondo es bajista.",
      "El RSI había subido de 60 (un rebote) y hoy vuelve a cerrar bajo 60.",
    ],
    exits: { stopAtr: 1.5, target: { kind: "atr", atr: 3 }, breakevenAtR: 1, trailing: null, maxBars: 15 },
    worksWhen: "En tendencias sanas que avanzan con pausas.",
    failsWhen: "Cuando la tendencia de fondo se da vuelta: el retroceso sigue y se vuelve una caída.",
    lesson: "Entrar a favor de la tendencia grande, pero a mejor precio, mejora lo que ganas por cada peso que arriesgas.",
  },
  ruptura: {
    id: "ruptura",
    name: "Ruptura de 20 días",
    style: "Ruptura",
    summary: "Entra cuando el precio cierra sobre el máximo (o bajo el mínimo) de 20 días con volumen alto.",
    long: [
      "El cierre supera el máximo de los 20 días anteriores.",
      "El volumen del día es al menos 1,5 veces su promedio de 20 días.",
      "Es el primer día de la ruptura.",
    ],
    short: [
      "El cierre rompe el mínimo de los 20 días anteriores.",
      "El volumen del día es al menos 1,5 veces su promedio de 20 días.",
      "Es el primer día de la ruptura.",
    ],
    exits: { stopAtr: 2, target: { kind: "atr", atr: 5 }, breakevenAtR: null, trailing: { atr: 3, afterR: 1 }, maxBars: 25 },
    worksWhen: "Cuando el precio sale con fuerza de un rango y empieza una tendencia nueva.",
    failsWhen: "En rupturas falsas: el precio supera el máximo un día y vuelve a entrar al rango.",
    lesson: "Es la idea de las «Tortugas», un grupo de traders famoso en los 80. Pedir volumen alto filtra muchas rupturas falsas.",
  },
  "rebote-bandas": {
    id: "rebote-bandas",
    name: "Rebote en las bandas",
    style: "Volver a la media",
    summary: "Sin tendencia fuerte, compra el exceso de caída y vende el exceso de subida.",
    long: [
      "El cierre queda bajo la banda inferior de Bollinger (20 días, 2 desviaciones).",
      "El RSI está bajo 30: sobreventa.",
      "El ADX está bajo 25: no hay una tendencia fuerte que empuje más abajo.",
    ],
    short: [
      "El cierre queda sobre la banda superior de Bollinger.",
      "El RSI está sobre 70: sobrecompra.",
      "El ADX está bajo 25: no hay una tendencia fuerte que empuje más arriba.",
    ],
    exits: { stopAtr: 1.5, target: { kind: "media" }, breakevenAtR: null, trailing: null, maxBars: 10 },
    worksWhen: "En mercados de lado, donde el precio va y vuelve alrededor de su promedio.",
    failsWhen: "Cuando empieza una tendencia: lo «barato» se pone más barato.",
    lesson: "Acierta seguido, pero con ganancias chicas: un solo stop puede borrar varias ganancias.",
  },
  "giro-macd": {
    id: "giro-macd",
    name: "Giro del MACD",
    style: "Impulso",
    summary: "Entra cuando el impulso (MACD) vuelve a favor de la tendencia de fondo.",
    long: [
      "El MACD cruza hacia arriba su línea de señal, todavía bajo cero: el impulso recién se da vuelta.",
      "El precio está sobre la EMA 200: la tendencia de fondo es alcista.",
    ],
    short: [
      "El MACD cruza hacia abajo su línea de señal, todavía sobre cero.",
      "El precio está bajo la EMA 200: la tendencia de fondo es bajista.",
    ],
    exits: { stopAtr: 2, target: { kind: "atr", atr: 4 }, breakevenAtR: 1, trailing: null, maxBars: 20 },
    worksWhen: "Después de una corrección, cuando la tendencia de fondo retoma.",
    failsWhen: "En mercados sin dirección: el MACD da giros falsos seguidos.",
    lesson: "El MACD sólo mide impulso. Filtrarlo con la tendencia de fondo evita operar contra la corriente.",
  },
  bandera: {
    id: "bandera",
    name: "Bandera alcista",
    style: "Patrón del gráfico",
    summary: "Después de una subida fuerte y una pausa corta y estrecha, compra cuando el precio rompe la pausa hacia arriba.",
    long: [
      "Un mástil: el precio subió al menos 3 días normales (ATR) en 3 a 10 velas.",
      "Una bandera: después, de 3 a 12 velas de pausa estrecha (su rango es a lo más la mitad del mástil), sin pasar el techo del mástil ni devolver más de la mitad de la subida.",
      "Hoy el precio cierra sobre el techo de la pausa.",
    ],
    short: [
      "No opera la bandera bajista (una caída, una pausa y una ruptura hacia abajo): en la prueba perdió plata y le fue peor que a entrar al azar.",
    ],
    exits: { stopAtr: 1.5, target: { kind: "mastil", factor: 1 }, breakevenAtR: 1, trailing: null, maxBars: 20 },
    worksWhen: "Cuando una subida fuerte sólo se toma un respiro y sigue.",
    failsWhen: "Cuando la pausa era el final de la subida: rompe un día y se devuelve.",
    lesson:
      "El objetivo clásico es repetir el largo del mástil desde la ruptura (la «regla de medida» de los libros de patrones). Ojo: al principio operaba también la bandera bajista, y se dejó fuera después de ver que perdía. Esa decisión se tomó mirando el pasado, así que el resultado puede verse algo mejor de lo que será.",
  },
};

/** Velas necesarias antes de la primera señal (la EMA 200 necesita historia para estabilizarse). */
export const STRATEGY_WARMUP = 210;

/** Indicadores de toda la serie. El valor en la vela i sólo usa velas hasta la i. */
export interface StrategyContext {
  candles: readonly Candle[];
  close: number[];
  ema20: number[];
  ema50: number[];
  ema200: number[];
  rsi14: number[];
  atr14: number[];
  adx14: number[];
  bbMiddle: number[];
  bbUpper: number[];
  bbLower: number[];
  macd: number[];
  macdSignal: number[];
  volumeAvg20: number[];
  high20: number[];
  low20: number[];
  /** La bandera que rompe en cada vela (o null). */
  flags: Array<FlagPattern | null>;
}

export function buildStrategyContext(candles: readonly Candle[]): StrategyContext {
  const close = candles.map((c) => c.close);
  const bb = bollinger(close, 20, 2);
  const m = macd(close);
  const atr14 = atr(candles, 14);
  return {
    candles,
    close,
    ema20: ema(close, 20),
    ema50: ema(close, 50),
    ema200: ema(close, 200),
    rsi14: rsi(close, 14),
    atr14,
    adx14: adx(candles, 14).adx,
    bbMiddle: bb.middle,
    bbUpper: bb.upper,
    bbLower: bb.lower,
    macd: m.macd,
    macdSignal: m.signal,
    volumeAvg20: sma(
      candles.map((c) => c.quoteVolume),
      20,
    ),
    high20: rollingMax(
      candles.map((c) => c.high),
      20,
    ),
    low20: rollingMin(
      candles.map((c) => c.low),
      20,
    ),
    flags: candles.map((_, i) => flagAt(candles, atr14, i)),
  };
}

const ok = (...values: number[]) => values.every(Number.isFinite);

type SignalRule = (ctx: StrategyContext, i: number) => Direction | null;

const SIGNALS: Record<StrategyId, SignalRule> = {
  "cruce-medias": (c, i) => {
    const [f0, f1, s0, s1, a, p] = [c.ema20[i - 1]!, c.ema20[i]!, c.ema50[i - 1]!, c.ema50[i]!, c.adx14[i]!, c.close[i]!];
    if (!ok(f0, f1, s0, s1, a) || a < 20) return null;
    if (f0 <= s0 && f1 > s1 && p > s1) return "long";
    if (f0 >= s0 && f1 < s1 && p < s1) return "short";
    return null;
  },
  retroceso: (c, i) => {
    const [p, e50, e200, r0, r1] = [c.close[i]!, c.ema50[i]!, c.ema200[i]!, c.rsi14[i - 1]!, c.rsi14[i]!];
    if (!ok(e50, e200, r0, r1)) return null;
    if (p > e200 && e50 > e200 && r0 < 40 && r1 >= 40) return "long";
    if (p < e200 && e50 < e200 && r0 > 60 && r1 <= 60) return "short";
    return null;
  },
  ruptura: (c, i) => {
    // Máximo y mínimo de los 20 días ANTERIORES (sin contar el de hoy).
    const [p0, p1, hi0, hi1, lo0, lo1, avgVol] = [c.close[i - 1]!, c.close[i]!, c.high20[i - 2]!, c.high20[i - 1]!, c.low20[i - 2]!, c.low20[i - 1]!, c.volumeAvg20[i - 1]!];
    if (!ok(p0, hi0, hi1, lo0, lo1, avgVol) || avgVol <= 0) return null;
    const strongVolume = c.candles[i]!.quoteVolume >= 1.5 * avgVol;
    if (!strongVolume) return null;
    if (p1 > hi1 && p0 <= hi0) return "long";
    if (p1 < lo1 && p0 >= lo0) return "short";
    return null;
  },
  "rebote-bandas": (c, i) => {
    const [p, lower, upper, r, a] = [c.close[i]!, c.bbLower[i]!, c.bbUpper[i]!, c.rsi14[i]!, c.adx14[i]!];
    if (!ok(lower, upper, r, a) || a >= 25) return null;
    if (p < lower && r < 30) return "long";
    if (p > upper && r > 70) return "short";
    return null;
  },
  "giro-macd": (c, i) => {
    const [m0, m1, s0, s1, p, e200] = [c.macd[i - 1]!, c.macd[i]!, c.macdSignal[i - 1]!, c.macdSignal[i]!, c.close[i]!, c.ema200[i]!];
    if (!ok(m0, m1, s0, s1, e200)) return null;
    if (m0 <= s0 && m1 > s1 && m1 < 0 && p > e200) return "long";
    if (m0 >= s0 && m1 < s1 && m1 > 0 && p < e200) return "short";
    return null;
  },
  // Sólo la bandera alcista: la bajista perdió en la prueba (ver la lección de la estrategia).
  bandera: (c, i) => (c.flags[i]?.direction === "long" ? "long" : null),
};

/** ¿La estrategia da señal al cierre de la vela i? Sólo mira velas hasta la i. */
export function strategySignal(id: StrategyId, ctx: StrategyContext, i: number): Direction | null {
  if (i < STRATEGY_WARMUP || i >= ctx.candles.length) return null;
  return SIGNALS[id](ctx, i);
}

/** La señal en una frase, con los valores de ese día (para la idea y la pantalla de la operación). */
export function describeSignal(id: StrategyId, ctx: StrategyContext, i: number, direction: Direction): string {
  const long = direction === "long";
  const close = fmtPrice(ctx.close[i]!);
  switch (id) {
    case "cruce-medias":
      return `La EMA 20 (${fmtPrice(ctx.ema20[i]!)}) cruzó ${long ? "sobre" : "bajo"} la EMA 50 (${fmtPrice(ctx.ema50[i]!)}) con el ADX en ${fmt(ctx.adx14[i]!, 0)}.`;
    case "retroceso":
      return `Precio ${long ? "sobre" : "bajo"} la EMA 200 (${fmtPrice(ctx.ema200[i]!)}) y el RSI volvió de ${fmt(ctx.rsi14[i - 1]!, 0)} a ${fmt(ctx.rsi14[i]!, 0)}.`;
    case "ruptura": {
      const level = long ? ctx.high20[i - 1]! : ctx.low20[i - 1]!;
      const volume = ctx.candles[i]!.quoteVolume / ctx.volumeAvg20[i - 1]!;
      return `Cerró en ${close}, ${long ? "sobre el máximo" : "bajo el mínimo"} de 20 días (${fmtPrice(level)}), con ${fmt(volume, 1)} veces el volumen normal.`;
    }
    case "rebote-bandas":
      return `Cerró en ${close}, ${long ? "bajo la banda inferior" : "sobre la banda superior"} (${fmtPrice(long ? ctx.bbLower[i]! : ctx.bbUpper[i]!)}), con RSI ${fmt(ctx.rsi14[i]!, 0)} y ADX ${fmt(ctx.adx14[i]!, 0)}.`;
    case "giro-macd":
      return `El MACD cruzó ${long ? "sobre" : "bajo"} su señal ${long ? "bajo" : "sobre"} cero, con el precio ${long ? "sobre" : "bajo"} la EMA 200 (${fmtPrice(ctx.ema200[i]!)}).`;
    case "bandera": {
      const flag = ctx.flags[i];
      if (!flag) return `Cerró en ${close}, rompiendo una bandera.`;
      return `${long ? "Subió" : "Bajó"} de ${fmtPrice(flag.poleStart)} a ${fmtPrice(flag.poleEnd)} (el mástil), hizo una pausa de ${i - flag.flagFrom} días entre ${fmtPrice(flag.flagLow)} y ${fmtPrice(flag.flagHigh)} y cerró en ${close}, ${long ? "sobre" : "bajo"} la pausa.`;
    }
  }
}

export interface StrategyLevels {
  stop: number;
  target: number;
  /** ATR de la vela de la señal, en precio. */
  atr: number;
  /** Lo que se arriesga hasta el stop, en precio (1 R). */
  risk: number;
}

// Si el objetivo de "volver a la media" queda a menos de esto, no vale la pena entrar.
const MIN_TARGET_ATR = 0.75;

/**
 * Las mismas reglas de salida con el stop y el objetivo más cerca o más lejos (0,75 = un 25 % más
 * cerca). Sirve para ver si una estrategia gana sólo con sus números exactos. Un objetivo en la
 * media no se escala: depende del precio, no de una distancia. El del mástil sí (es una distancia).
 */
export function scaledExits(exits: ExitRules, stopFactor: number, targetFactor: number): ExitRules {
  return {
    ...exits,
    stopAtr: exits.stopAtr * stopFactor,
    target:
      exits.target.kind === "atr"
        ? { kind: "atr", atr: exits.target.atr * targetFactor }
        : exits.target.kind === "mastil"
          ? { kind: "mastil", factor: exits.target.factor * targetFactor }
          : exits.target,
  };
}

/** Stop y objetivo para una entrada, según las reglas de salida de la estrategia (o las indicadas). */
export function strategyLevels(
  id: StrategyId,
  ctx: StrategyContext,
  i: number,
  direction: Direction,
  entry: number,
  exits: ExitRules = STRATEGIES[id].exits,
): StrategyLevels | null {
  const rules = exits;
  const atrValue = ctx.atr14[i]!;
  if (!Number.isFinite(atrValue) || atrValue <= 0 || !(entry > 0)) return null;
  const sign = direction === "long" ? 1 : -1;
  const risk = rules.stopAtr * atrValue;
  const stop = entry - sign * risk;
  let target: number;
  if (rules.target.kind === "atr") {
    target = entry + sign * rules.target.atr * atrValue;
  } else if (rules.target.kind === "mastil") {
    const flag = ctx.flags[i];
    if (!flag) return null;
    target = entry + sign * rules.target.factor * flag.poleHeight;
  } else {
    target = ctx.bbMiddle[i]!;
    if (!Number.isFinite(target) || sign * (target - entry) < MIN_TARGET_ATR * atrValue) return null;
  }
  if (!(stop > 0) || !(target > 0)) return null;
  return { stop, target, atr: atrValue, risk };
}

/**
 * El plan de salida de la estrategia en precio (stop a la entrada, stop móvil y plazo). El
 * objetivo que se acerca con el tiempo no es parte de ninguna: se prueba aparte, como opción.
 */
export function strategyExitPlan(id: StrategyId, levels: Pick<StrategyLevels, "atr" | "risk">, exits: ExitRules = STRATEGIES[id].exits): ExitPlan {
  const rules = exits;
  return {
    breakevenAfter: rules.breakevenAtR === null ? null : rules.breakevenAtR * levels.risk,
    trailDistance: rules.trailing === null ? null : rules.trailing.atr * levels.atr,
    trailAfter: rules.trailing === null ? null : rules.trailing.afterR * levels.risk,
    maxHoldHours: rules.maxBars * 24,
    targetSteps: null,
  };
}

import type { ShuffleResult, SignificanceResult, StrategyOutliers } from "@tradex/core";
import { formatDrawdown, formatNumber, formatSignedPct } from "@/lib/format";

// Qué dicen las dos pruebas de robustez sacadas de Jesse: si la señal le gana a entrar al azar con
// las mismas salidas, y qué racha y qué caída hay que estar dispuesto a aguantar.

export interface Verdict {
  tone: "bull" | "bear" | "neutral";
  text: string;
}

/**
 * ¿Suerte o señal? Con la certeza que cuenta juntas las operaciones de una misma semana (la que
 * decide si la estrategia da ideas); en las pruebas anteriores, según los sorteos.
 */
export function significanceVerdict(result: SignificanceResult): Verdict {
  if (result.confidencePct !== undefined) {
    const confidence = Math.round(result.confidencePct);
    const cases = `${formatNumber(confidence, 0)} de cada 100 casos`;
    if (confidence >= 95) return { tone: "bull", text: `La señal agrega: le gana a entrar al azar en ${cases}, aun contando juntas las operaciones de una misma semana.` };
    if (confidence >= 80) {
      return {
        tone: "neutral",
        text: `Le gana al azar en ${cases}: la señal parece agregar algo, pero no es concluyente. Alcanza para dar ideas (el mínimo es 80).`,
      };
    }
    if (confidence > 20) {
      return {
        tone: "neutral",
        text: `No se distingue del azar: le gana en ${cases}. Lo que gana o pierde viene de las salidas y del mercado, no de la señal.`,
      };
    }
    return { tone: "bear", text: `Entrar al azar habría sido mejor en ${formatNumber(100 - confidence, 0)} de cada 100 casos: la señal elige malos momentos para entrar.` };
  }
  const { beatsRuns: beats, runs } = result;
  const share = runs > 0 ? beats / runs : 0;
  if (share >= 0.95) return { tone: "bull", text: `La señal agrega: le gana a entrar al azar en ${beats} de ${runs} sorteos.` };
  if (share >= 0.8) {
    return { tone: "neutral", text: `Le gana al azar en ${beats} de ${runs} sorteos: la señal parece agregar algo, pero no es concluyente.` };
  }
  if (share > 0.2) {
    return {
      tone: "neutral",
      text: `No se distingue del azar: le gana en ${beats} de ${runs} sorteos. Lo que gana o pierde viene de las salidas y del mercado, no de la señal.`,
    };
  }
  return {
    tone: "bear",
    text: `Entrar al azar habría sido mejor en ${runs - beats} de ${runs} sorteos: la señal elige malos momentos para entrar.`,
  };
}

/** ¿Depende de una sola moneda? El promedio por operación sin la moneda que más sumó. */
export function outlierVerdict(strategyAvgPct: number, outliers: StrategyOutliers): Verdict {
  const without = outliers.withoutBestCoinAvgPct;
  const coin = outliers.bestCoin;
  if (without === null) return { tone: "neutral", text: `Todas sus operaciones son de ${coin}: no se puede saber si funciona en otras monedas.` };
  if (strategyAvgPct > 0 && without <= 0) {
    return { tone: "bear", text: `Todo lo que gana viene de ${coin}: sin esa moneda, promedia ${formatSignedPct(without)} por operación.` };
  }
  if (strategyAvgPct > 0 && without < strategyAvgPct / 2) {
    return {
      tone: "neutral",
      text: `Depende bastante de ${coin}: sin esa moneda gana menos de la mitad por operación (${formatSignedPct(without)} contra ${formatSignedPct(strategyAvgPct)}).`,
    };
  }
  if (strategyAvgPct > 0) {
    return { tone: "bull", text: `No depende de una sola moneda: sin ${coin}, la que más sumó, sigue ganando ${formatSignedPct(without)} por operación.` };
  }
  return { tone: "neutral", text: `Sin ${coin}, la que más sumó, promedia ${formatSignedPct(without)} por operación.` };
}

/** Qué aguantar: la racha y la caída reales contra las de las mismas operaciones en otro orden. */
export function shuffleVerdict(result: ShuffleResult): Verdict {
  const { drawdownPct: drawdown, lossStreak: streak } = result;
  // Estrictamente peor: las rachas son números enteros y empatar con el percentil 95 es común.
  const clusteredDrawdown = drawdown.actual > drawdown.p95 && drawdown.actual > 0;
  const clusteredStreak = streak.actual > streak.p95 && streak.actual > 0;
  if (clusteredDrawdown || clusteredStreak) {
    // Lo que pasó de verdad fue peor que casi cualquier orden al azar: eso es lo que hay que esperar.
    const real = [
      clusteredStreak ? `${formatNumber(streak.actual, 0)} pérdidas seguidas` : null,
      clusteredDrawdown ? `una caída de ${formatDrawdown(drawdown.actual, 1)}` : null,
    ].filter(Boolean);
    return {
      tone: "neutral",
      text: `Las pérdidas llegaron juntas: el orden real fue peor que 95 de cada 100 órdenes al azar. En cripto, cuando cae el mercado caen casi todas las monedas a la vez, así que la referencia es lo que pasó de verdad: ${real.join(" y ")}.`,
    };
  }
  return {
    tone: "neutral",
    text: `La peor caída real fue de ${formatDrawdown(drawdown.actual, 1)} y la peor racha de ${formatNumber(streak.actual, 0)} pérdidas seguidas. Con otro orden podría haber sido una caída de hasta ${formatDrawdown(drawdown.p95, 1)} y ${formatNumber(streak.p95, 0)} pérdidas seguidas (95 de cada 100 órdenes).`,
  };
}

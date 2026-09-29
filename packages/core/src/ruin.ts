import { seededRandom } from "./significance";

// ¿Cuánto arriesgar por operación? El riesgo de ruina de Van Tharp: con los resultados reales de una
// estrategia en R (cuántas veces lo arriesgado ganó o perdió cada operación), se simulan muchas
// seguidillas de operaciones arriesgando un % fijo del portafolio en cada una, y se cuenta en cuántas
// el portafolio cae más que un límite. Se sortean tramos de operaciones seguidas, no operaciones
// sueltas: así las rachas malas que llegan juntas (en cripto, casi siempre) siguen juntas.

export interface RuinResult {
  /** % del portafolio que se arriesga en cada operación (lo que se pierde si toca el stop). */
  riskPct: number;
  /** Probabilidad (de 0 a 100) de caer al menos cada límite desde un máximo en esas operaciones. */
  drawdownOdds: Array<{ drawdownPct: number; probabilityPct: number }>;
  /** El resultado del medio al final de las operaciones, en %. */
  medianReturnPct: number;
}

export interface RuinOptions {
  /** Cuántas operaciones se simulan (las próximas N). */
  trades?: number;
  runs?: number;
  /** Largo de los tramos de operaciones seguidas que se sortean (1 = operaciones sueltas). */
  block?: number;
  seed?: number;
  /** Límites de caída que se miden, en %. */
  drawdowns?: readonly number[];
}

/**
 * La probabilidad de caer 30 % o 50 % (o los límites dados) desde un máximo en las próximas
 * operaciones, arriesgando `riskPct` % del portafolio en cada una. `rMultiples` van en el orden en
 * que cerraron (para sortear tramos reales). null con menos de 20 operaciones.
 */
export function riskOfRuin(rMultiples: readonly number[], riskPct: number, options: RuinOptions = {}): RuinResult | null {
  const { trades = 100, runs = 2000, block = 10, seed = 1, drawdowns = [30, 50] } = options;
  if (rMultiples.length < 20 || !(riskPct > 0)) return null;
  const random = seededRandom(seed);
  const size = Math.max(1, Math.min(block, rMultiples.length));
  const hits = drawdowns.map(() => 0);
  const finals: number[] = [];
  for (let run = 0; run < runs; run++) {
    let equity = 1;
    let peak = 1;
    let worst = 0;
    let done = 0;
    while (done < trades) {
      const start = Math.floor(random() * (rMultiples.length - size + 1));
      for (let k = 0; k < size && done < trades; k++, done++) {
        equity *= Math.max(0, 1 + (riskPct / 100) * rMultiples[start + k]!);
        peak = Math.max(peak, equity);
        worst = Math.max(worst, (1 - equity / peak) * 100);
      }
    }
    drawdowns.forEach((limit, i) => {
      if (worst >= limit) hits[i]!++;
    });
    finals.push((equity - 1) * 100);
  }
  finals.sort((a, b) => a - b);
  return {
    riskPct,
    drawdownOdds: drawdowns.map((drawdownPct, i) => ({ drawdownPct, probabilityPct: (hits[i]! / runs) * 100 })),
    medianReturnPct: finals[Math.floor(finals.length / 2)]!,
  };
}

/** Los % por operación que se comparan: de muy prudente a muy arriesgado. */
export const RUIN_RISK_LEVELS = [0.5, 1, 2, 5] as const;

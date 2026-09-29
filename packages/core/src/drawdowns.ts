// Las peores caídas de una curva de valor y cuánto tardó en recuperarse cada una (como el
// drawdown_details de QuantStats): una caída empieza en un máximo, toca fondo y termina cuando el
// valor vuelve a ese máximo.

export interface DrawdownPeriod {
  /** Cuándo empezó: el máximo de antes (ms). */
  start: number;
  /** Cuándo tocó fondo. */
  valley: number;
  /** Cuándo volvió a ese máximo, o null si todavía no se recupera. */
  end: number | null;
  /** La caída desde el máximo hasta el fondo, en %. */
  depthPct: number;
}

/** Las caídas de una curva (puntos por fecha, en ms), de la más profunda a la menos. */
export function drawdownPeriods(points: ReadonlyArray<{ t: number; equity: number }>): DrawdownPeriod[] {
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const periods: DrawdownPeriod[] = [];
  let peak = sorted[0];
  let current: DrawdownPeriod | null = null;
  for (const point of sorted) {
    if (!peak || peak.equity <= 0) break;
    if (point.equity >= peak.equity) {
      if (current) {
        current.end = point.t;
        periods.push(current);
        current = null;
      }
      peak = point;
      continue;
    }
    const depth = (1 - point.equity / peak.equity) * 100;
    if (!current) current = { start: peak.t, valley: point.t, end: null, depthPct: depth };
    else if (depth > current.depthPct) {
      current.depthPct = depth;
      current.valley = point.t;
    }
  }
  if (current) periods.push(current);
  return periods.sort((a, b) => b.depthPct - a.depthPct);
}

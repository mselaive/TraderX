// Resultado de cada mes (el mapa de calor mensual de QuantStats): muestra si una estrategia o un
// portafolio gana parejo o sólo en unos pocos meses buenos.

export interface MonthResult {
  year: number;
  /** 0 = enero. */
  month: number;
  /** Cambio del valor en el mes, en %. */
  returnPct: number;
}

/**
 * El resultado de cada mes a partir de una curva de valor (puntos ordenados por fecha, en ms). Un
 * mes sin puntos cuenta como 0 % (el valor no cambió), así el mapa no tiene huecos. El primer mes
 * se mide contra `startEquity` (o el primer punto).
 */
export function monthlyReturns(points: ReadonlyArray<{ t: number; equity: number }>, startEquity?: number): MonthResult[] {
  if (points.length === 0) return [];
  const sorted = [...points].sort((a, b) => a.t - b.t);
  const key = (t: number) => {
    const d = new Date(t);
    return d.getUTCFullYear() * 12 + d.getUTCMonth();
  };
  // El último valor de cada mes.
  const closing = new Map<number, number>();
  for (const p of sorted) closing.set(key(p.t), p.equity);
  const first = key(sorted[0]!.t);
  const last = key(sorted.at(-1)!.t);
  const results: MonthResult[] = [];
  let previous = startEquity ?? sorted[0]!.equity;
  for (let k = first; k <= last; k++) {
    const equity = closing.get(k) ?? previous;
    results.push({ year: Math.floor(k / 12), month: k % 12, returnPct: previous > 0 ? (equity / previous - 1) * 100 : 0 });
    previous = equity;
  }
  return results;
}

/**
 * ¿Cuánto depende el resultado de su mejor mes? El total compuesto de todos los meses y el que
 * quedaría sin el mejor (como sacar la mejor moneda). null si no hay meses.
 */
export function bestMonthDependence(months: readonly MonthResult[]): { best: MonthResult; totalPct: number; withoutBestPct: number } | null {
  if (months.length === 0) return null;
  const best = months.reduce((a, b) => (b.returnPct > a.returnPct ? b : a));
  const factor = months.reduce((f, m) => f * (1 + m.returnPct / 100), 1);
  const bestFactor = 1 + best.returnPct / 100;
  return { best, totalPct: (factor - 1) * 100, withoutBestPct: bestFactor > 0 ? (factor / bestFactor - 1) * 100 : -100 };
}

/** El resultado compuesto de cada año, a partir de sus meses. */
export function yearlyFromMonths(months: readonly MonthResult[]): Array<{ year: number; returnPct: number }> {
  const byYear = new Map<number, number>();
  for (const m of months) byYear.set(m.year, (byYear.get(m.year) ?? 1) * (1 + m.returnPct / 100));
  return [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([year, factor]) => ({ year, returnPct: (factor - 1) * 100 }));
}

// ¿Cuánta certeza da una diferencia promedio cuando los datos no son independientes? En cripto,
// cuando el mercado se mueve, se mueve todo junto: las señales de varias monedas llegan la misma
// semana y ganan o pierden juntas. Tratarlas como pruebas independientes da una certeza de más.
// Aquí la incertidumbre se mide agrupando los datos por tramos de tiempo (errores estándar
// agrupados) y la certeza sale de la t de Student, con tantos grados de libertad como tramos.

/** Logaritmo de la función gamma (aproximación de Lanczos). */
function logGamma(z: number): number {
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  const coefficients = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  const x = z - 1;
  let sum = coefficients[0]!;
  for (let i = 1; i < coefficients.length; i++) sum += coefficients[i]! / (x + i);
  const t = x + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** La fracción continua de la beta incompleta (método de Lentz). */
function betaFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  const guard = (v: number) => (Math.abs(v) < tiny ? tiny : v);
  let c = 1;
  let d = 1 / guard(1 - ((a + b) * x) / (a + 1));
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    const even = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 / guard(1 + even * d);
    c = guard(1 + even / c);
    h *= d * c;
    const odd = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 / guard(1 + odd * d);
    c = guard(1 + odd / c);
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < 1e-14) break;
  }
  return h;
}

/** La beta incompleta regularizada I_x(a, b). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(a * Math.log(x) + b * Math.log(1 - x) + logGamma(a + b) - logGamma(a) - logGamma(b));
  return x < (a + 1) / (a + b + 2) ? (front * betaFraction(x, a, b)) / a : 1 - (front * betaFraction(1 - x, b, a)) / b;
}

/** La t de Student con `df` grados de libertad: la parte que queda bajo t (con muchos datos, la campana normal). */
export function studentTCdf(t: number, df: number): number {
  if (Number.isNaN(t) || !(df > 0)) return Number.NaN;
  if (!Number.isFinite(t)) return t > 0 ? 1 : 0;
  const tail = 0.5 * incompleteBeta(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}

export interface ClusteredEdge {
  /** La diferencia promedio contra la referencia. */
  edge: number;
  /** En cuántos de cada 100 casos la diferencia sería positiva (de 0 a 100). */
  confidencePct: number;
  /** En cuántos tramos de tiempo distintos cayeron los datos. */
  periods: number;
}

/**
 * La diferencia promedio de los datos contra su referencia (`excess`: la diferencia de cada uno) y
 * cuánta certeza da, agrupando por tramos de `blockMs` según su momento (`time`, en ms). Null con
 * menos de dos tramos: no hay cómo medir la incertidumbre.
 */
export function clusteredEdge(samples: ReadonlyArray<{ time: number; excess: number }>, blockMs: number): ClusteredEdge | null {
  const n = samples.length;
  if (n === 0 || !(blockMs > 0)) return null;
  const edge = samples.reduce((sum, s) => sum + s.excess, 0) / n;
  const sums = new Map<number, number>();
  for (const s of samples) {
    const key = Math.floor(s.time / blockMs);
    sums.set(key, (sums.get(key) ?? 0) + s.excess - edge);
  }
  const periods = sums.size;
  if (periods < 2) return null;
  let squares = 0;
  for (const sum of sums.values()) squares += sum * sum;
  const spread = Math.sqrt((periods / (periods - 1)) * squares) / n;
  const confidence = spread > 0 ? studentTCdf(edge / spread, periods - 1) : edge > 0 ? 1 : edge < 0 ? 0 : 0.5;
  return { edge, confidencePct: confidence * 100, periods };
}

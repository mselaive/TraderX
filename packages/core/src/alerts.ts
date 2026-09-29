// Alertas de precio: "avísame si SOL llega a 125". La alerta guarda hacia dónde tiene que ir el
// precio (según el precio al crearla), así "llegar" significa tocar o pasar ese precio.

export type AlertDirection = "sube" | "baja";

/** Hacia dónde tiene que moverse el precio de ahora para llegar al de la alerta. */
export function alertDirection(target: number, current: number): AlertDirection {
  return target >= current ? "sube" : "baja";
}

/** ¿Llegó? Con el precio de ahora o con el rango (máximo y mínimo) desde la última revisión. */
export function alertReached(direction: AlertDirection, target: number, price: number | { high: number; low: number }): boolean {
  const high = typeof price === "number" ? price : price.high;
  const low = typeof price === "number" ? price : price.low;
  return direction === "sube" ? high >= target : low <= target;
}

/**
 * Las lecturas posibles de un precio escrito a mano: "125", "125,5", "0.1234", "84.000" o "1.550".
 * Con coma, la coma es el decimal y los puntos separan miles. Sólo con puntos es ambiguo ("1.550"
 * puede ser 1,55 o 1.550), así que se devuelven las dos lecturas y elige quien conoce el precio.
 */
export function priceReadings(text: string): number[] {
  const clean = text.trim().replace(/\s|\$|usdt?/gi, "");
  if (!/^[\d.,]+$/.test(clean) || !/\d/.test(clean)) return [];
  const readings = new Set<number>();
  if (clean.includes(",")) {
    readings.add(Number(clean.replace(/\./g, "").replace(",", ".")));
  } else if (/^\d{1,3}(\.\d{3})+$/.test(clean)) {
    readings.add(Number(clean.replace(/\./g, "")));
    if ((clean.match(/\./g) ?? []).length === 1) readings.add(Number(clean));
  } else {
    readings.add(Number(clean));
  }
  return [...readings].filter((n) => Number.isFinite(n) && n > 0);
}

/**
 * El precio que quiso escribir: de las lecturas posibles, la más cercana al precio de ahora. Si
 * queda a más de 10 veces de distancia (hacia arriba o abajo), seguro es un error de tipeo.
 */
export function pickAlertPrice(readings: readonly number[], current: number): number | null {
  if (readings.length === 0 || !(current > 0)) return null;
  const distance = (n: number) => Math.abs(Math.log(n / current));
  const best = [...readings].sort((a, b) => distance(a) - distance(b))[0]!;
  return distance(best) <= Math.log(10) ? best : null;
}

/** Lee lo que viene después de /alerta: "SOL 125,5 comprar si llega" (moneda, precio y una nota opcional). */
export function parseAlertArgs(text: string): { symbol: string; readings: number[]; note: string | null } | { error: string } {
  const [coin = "", priceText = "", ...rest] = text.trim().split(/\s+/);
  const base = coin.toUpperCase().replace(/USDT$/, "");
  if (!/^[A-Z0-9]{1,20}$/.test(base)) return { error: "Escribe la moneda y el precio, por ejemplo: /alerta SOL 125" };
  const readings = priceReadings(priceText);
  if (readings.length === 0) return { error: `Escribe el precio después de la moneda, por ejemplo: /alerta ${base} 125` };
  const note = rest.join(" ").trim().slice(0, 140);
  return { symbol: `${base}USDT`, readings, note: note || null };
}

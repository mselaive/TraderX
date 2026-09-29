const formatters = new Map<string, Intl.NumberFormat>();

function formatter(min: number, max: number): Intl.NumberFormat {
  const key = `${min}-${max}`;
  let cached = formatters.get(key);
  if (!cached) {
    // Siempre con separador de miles (7.743, no 7743), igual que la web.
    cached = new Intl.NumberFormat("es", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" });
    formatters.set(key, cached);
  }
  return cached;
}

/** Formatea un número al estilo español (coma decimal y punto de miles). */
export function fmt(value: number, decimals = 1): string {
  return formatter(0, decimals).format(value);
}

/**
 * Decimales fijos para un precio según su tamaño, como los muestra Binance: así la entrada y
 * el precio de ahora de una misma moneda se leen con los mismos decimales (117,82 → 117,77).
 */
export function priceDecimals(value: number): number {
  const abs = Math.abs(value);
  if (abs >= 100) return 2;
  if (abs >= 10) return 3;
  if (abs >= 1) return 4;
  if (abs >= 0.1) return 5;
  if (abs >= 0.001) return 6;
  return 8;
}

/** Precio con decimales según su tamaño: BTC con 2, monedas chicas con más. */
export function fmtPrice(value: number): string {
  const decimals = priceDecimals(value);
  return formatter(decimals, decimals).format(value);
}

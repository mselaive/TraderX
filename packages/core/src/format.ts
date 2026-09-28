const formatters = new Map<number, Intl.NumberFormat>();

/** Formatea un número al estilo español (coma decimal). */
export function fmt(value: number, decimals = 1): string {
  let formatter = formatters.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat("es", { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
    formatters.set(decimals, formatter);
  }
  return formatter.format(value);
}

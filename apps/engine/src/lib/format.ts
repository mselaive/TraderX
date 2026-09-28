/** Precio con decimales según su tamaño: BTC con 2, monedas chicas con más. */
export function fmtPrice(price: number): string {
  if (!Number.isFinite(price)) return "n/d";
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toFixed(2);
  if (abs >= 1) return price.toFixed(4);
  if (abs >= 0.01) return price.toFixed(6);
  return price.toPrecision(6);
}

export function fmtPct(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return "n/d";
  return `${value >= 0 ? "+" : ""}${value.toFixed(decimals)}%`;
}

export function fmtNum(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return "n/d";
  return value.toFixed(decimals);
}

export function fmtUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "n/d";
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)} billones US$`;
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)} mil millones US$`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)} millones US$`;
  return `${value.toFixed(0)} US$`;
}

/** Tabla de texto simple para la consola. */
export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) => cells.map((c, i) => (c ?? "").padEnd(widths[i]!)).join("  ");
  return [line(headers), widths.map((w) => "-".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

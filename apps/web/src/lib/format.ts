const numberFormats = new Map<string, Intl.NumberFormat>();

function formatter(min: number, max: number): Intl.NumberFormat {
  const key = `${min}-${max}`;
  let f = numberFormats.get(key);
  if (!f) {
    f = new Intl.NumberFormat("es", { minimumFractionDigits: min, maximumFractionDigits: max });
    numberFormats.set(key, f);
  }
  return f;
}

/** Precio con decimales según su tamaño: BTC con 2, monedas chicas con más. */
export function formatPrice(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) return formatter(2, 2).format(value);
  if (abs >= 1) return formatter(2, 4).format(value);
  if (abs >= 0.01) return formatter(4, 6).format(value);
  return formatter(6, 8).format(value);
}

export function formatNumber(value: number, decimals = 1): string {
  return formatter(0, decimals).format(value);
}

export function formatPct(value: number, decimals = 1, withSign = false): string {
  const text = `${formatter(0, decimals).format(value)}%`;
  return withSign && value > 0 ? `+${text}` : text;
}

export function formatUsd(value: number): string {
  return `${formatter(2, 2).format(value)} US$`;
}

export function formatDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone,
  }).format(new Date(iso));
}

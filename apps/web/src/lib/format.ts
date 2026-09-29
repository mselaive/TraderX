import { priceDecimals } from "@tradex/core";

const numberFormats = new Map<string, Intl.NumberFormat>();

function formatter(min: number, max: number): Intl.NumberFormat {
  const key = `${min}-${max}`;
  let f = numberFormats.get(key);
  if (!f) {
    // Siempre con separador de miles: en español 4 cifras no se agrupan por defecto (7743 vs 17.743).
    f = new Intl.NumberFormat("es", { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: "always" });
    numberFormats.set(key, f);
  }
  return f;
}

/** Precio con decimales fijos según su tamaño (los mismos que el motor y el bot): BTC con 2, monedas chicas con más. */
export function formatPrice(value: number): string {
  const decimals = priceDecimals(value);
  return formatter(decimals, decimals).format(value);
}

/** `minDecimals`: para columnas que se comparan (un factor de 1,30 junto a 1,28, no 1,3). */
export function formatNumber(value: number, decimals = 1, minDecimals = 0): string {
  return formatter(minDecimals, decimals).format(value);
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

/** Porcentaje con signo y signo menos tipográfico: "+1,24%" o "−0,69%". Null → "—". */
export function formatSignedPct(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(decimals));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${formatter(decimals, decimals).format(Math.abs(rounded))}%`;
}

/** Una caída (siempre hacia abajo): "−12,5%", o "0%" si no hubo. */
export function formatDrawdown(pct: number, decimals = 1): string {
  const rounded = Number(Math.abs(pct).toFixed(decimals));
  return rounded === 0 ? "0%" : `−${formatter(0, decimals).format(rounded)}%`;
}

/** Monto con signo: "+12,50 US$" o "-3,00 US$". */
export function formatSignedUsd(value: number): string {
  return `${value > 0 ? "+" : ""}${formatUsd(value)}`;
}

/** Montos grandes en palabras (escala larga, como se dice en español): 2,85 billones US$. */
export function formatUsdCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${formatter(0, 2).format(value / 1e12)} billones US$`;
  if (abs >= 1e9) return `${formatter(0, 1).format(value / 1e9)} mil millones US$`;
  if (abs >= 1e6) return `${formatter(0, 1).format(value / 1e6)} millones US$`;
  return formatUsd(value);
}

const relative = new Intl.RelativeTimeFormat("es", { numeric: "auto" });

/** "hace 5 minutos", "hace 3 horas", "ayer"… respecto de `now`. */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return "recién";
  if (abs < 3600) return relative.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return relative.format(Math.round(seconds / 3600), "hour");
  return relative.format(Math.round(seconds / 86_400), "day");
}

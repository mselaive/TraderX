import type { Direction } from "./types";

// ¿Cómo le va a una estrategia según el sentimiento del mercado? El índice Fear & Greed de
// alternative.me (de 0, miedo extremo, a 100, codicia extrema) del día de cada señal. La idea
// clásica es "comprar con miedo y vender con codicia": esto muestra si a cada estrategia le sirve.

export type SentimentBucket = "miedo_extremo" | "miedo" | "neutral" | "codicia" | "codicia_extrema";

export const SENTIMENT_BUCKETS: readonly SentimentBucket[] = ["miedo_extremo", "miedo", "neutral", "codicia", "codicia_extrema"];

/** El tramo de un valor del índice (los de alternative.me). */
export function sentimentBucket(value: number): SentimentBucket {
  if (value < 25) return "miedo_extremo";
  if (value < 46) return "miedo";
  if (value < 55) return "neutral";
  if (value < 75) return "codicia";
  return "codicia_extrema";
}

/** Lee el historial de alternative.me: día (medianoche UTC, en ms) → valor. */
export function parseFearGreedHistory(raw: unknown): Map<number, number> {
  const history = new Map<number, number>();
  const data = typeof raw === "object" && raw !== null ? (raw as { data?: unknown }).data : null;
  if (!Array.isArray(data)) return history;
  for (const item of data) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const value = Number(row.value);
    const seconds = Number(row.timestamp);
    if (!Number.isFinite(value) || !Number.isFinite(seconds)) continue;
    const day = Math.floor((seconds * 1000) / 86_400_000) * 86_400_000;
    history.set(day, value);
  }
  return history;
}

export interface SentimentRow {
  bucket: SentimentBucket;
  direction: Direction;
  trades: number;
  /** Resultado promedio por operación, en %. */
  avgPct: number | null;
  winRatePct: number | null;
}

/**
 * Los resultados de las operaciones según el sentimiento del día de su señal (`signalTime`: la
 * apertura de la vela diaria), por dirección. Las operaciones de días sin dato no cuentan.
 */
export function resultsBySentiment(
  trades: ReadonlyArray<{ signalTime: number; direction: Direction; returnPct: number }>,
  history: ReadonlyMap<number, number>,
): SentimentRow[] {
  const groups = new Map<string, number[]>();
  for (const trade of trades) {
    const day = Math.floor(trade.signalTime / 86_400_000) * 86_400_000;
    const value = history.get(day);
    if (value === undefined) continue;
    const key = `${sentimentBucket(value)}|${trade.direction}`;
    groups.set(key, [...(groups.get(key) ?? []), trade.returnPct]);
  }
  const rows: SentimentRow[] = [];
  for (const bucket of SENTIMENT_BUCKETS) {
    for (const direction of ["long", "short"] as const) {
      const values = groups.get(`${bucket}|${direction}`) ?? [];
      rows.push({
        bucket,
        direction,
        trades: values.length,
        avgPct: values.length > 0 ? values.reduce((sum, v) => sum + v, 0) / values.length : null,
        winRatePct: values.length > 0 ? (values.filter((v) => v > 0).length / values.length) * 100 : null,
      });
    }
  }
  return rows;
}

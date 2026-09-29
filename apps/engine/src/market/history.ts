import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Candle } from "@tradex/core";
import { config } from "../config";
import { getFundingRatesFrom, getKlinesFrom, type FundingRateEvent } from "./binance";

// Historial largo para probar las estrategias con el pasado: velas diarias de hasta ~4 años y
// las tasas de funding. Se guarda en disco (apps/engine/data) y cada día sólo se piden los datos
// nuevos, así Binance recibe pocas llamadas.

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Días de historia que se guardan (Binance entrega hasta 1.500 velas por llamada). */
export const HISTORY_DAYS = 1500;

interface CacheFile<T> {
  rows: T[];
  /** Desde cuándo se pidió la historia (ms): lo guardado está completo desde ahí. */
  from?: number;
}

async function readCache<T>(file: string): Promise<CacheFile<T>> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as Partial<CacheFile<T>>;
    return { rows: Array.isArray(parsed.rows) ? parsed.rows : [], from: typeof parsed.from === "number" ? parsed.from : undefined };
  } catch {
    return { rows: [] };
  }
}

/** Escribe en un archivo temporal y lo renombra, para no dejar un archivo a medias si se corta. */
async function writeCache<T>(file: string, cache: CacheFile<T>): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  await writeFile(temp, JSON.stringify({ updatedAt: new Date().toISOString(), ...cache }), "utf8");
  await rename(temp, file);
}

/** Velas diarias cerradas, de la más antigua a la más nueva (hasta HISTORY_DAYS). */
export async function getDailyHistory(symbol: string, now = Date.now()): Promise<Candle[]> {
  const file = path.join(config.dataDir, "velas-1d", `${symbol}.json`);
  const cached = (await readCache<Candle>(file)).rows;
  const last = cached.at(-1);
  // La vela diaria cierra a las 00:00 UTC: si la última guardada cerró hace menos de un día, no hay nada nuevo.
  if (last && now - last.closeTime < DAY) return cached;

  const fresh: Candle[] = [];
  let from = last ? last.openTime + DAY : now - HISTORY_DAYS * DAY;
  for (let page = 0; page < 3; page++) {
    const rows = await getKlinesFrom(symbol, "1d", from, 1500);
    fresh.push(...rows);
    if (rows.length < 1500) break;
    from = rows.at(-1)!.openTime + DAY;
  }

  const byTime = new Map<number, Candle>();
  for (const c of [...cached, ...fresh]) byTime.set(c.openTime, c);
  const merged = [...byTime.values()].sort((a, b) => a.openTime - b.openTime).slice(-HISTORY_DAYS);
  if (fresh.length > 0) await writeCache(file, { rows: merged });
  return merged;
}

/** Tasas de funding desde `since`, de la más antigua a la más nueva. */
export async function getFundingHistory(symbol: string, since: number, now = Date.now()): Promise<FundingRateEvent[]> {
  const file = path.join(config.dataDir, "funding", `${symbol}.json`);
  const cached = await readCache<FundingRateEvent>(file);
  // Si lo guardado no alcanza tan atrás como se pide, se descarga todo de nuevo desde `since`.
  const complete = cached.from !== undefined && cached.from <= since + 3 * DAY;
  let rows = complete ? cached.rows : [];
  const last = rows.at(-1);
  // Binance cobra funding cada 8 horas en la mayoría de los pares (algunos cada 4 o cada 1).
  if (!complete || !last || now - last.time > HOUR) {
    let from = complete && last ? last.time + 1 : since;
    const fresh: FundingRateEvent[] = [];
    for (let page = 0; page < 12; page++) {
      const batch = await getFundingRatesFrom(symbol, from, 1000);
      fresh.push(...batch);
      if (batch.length < 1000) break;
      from = batch.at(-1)!.time + 1;
    }
    const byTime = new Map<number, FundingRateEvent>();
    for (const e of [...rows, ...fresh]) byTime.set(e.time, e);
    rows = [...byTime.values()].sort((a, b) => a.time - b.time);
    if (fresh.length > 0 || !complete) await writeCache(file, { rows, from: complete ? cached.from! : since });
  }
  return rows.filter((e) => e.time >= since);
}

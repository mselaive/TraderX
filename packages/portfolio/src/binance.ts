// Precios de Binance Futures para valorizar y cerrar posiciones. Sin clave: son datos públicos.
const FAPI = "https://fapi.binance.com";
const MINUTE = 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Una respuesta de error de Binance. Con 4xx (salvo 429) el pedido está mal y reintentar no sirve. */
export class BinanceError extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`Binance respondió ${status} en ${path}`);
  }

  get permanent(): boolean {
    return this.status >= 400 && this.status < 500 && this.status !== 429;
  }
}

async function get<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let response: Response | null = null;
    try {
      response = await fetch(`${FAPI}${path}`, { signal: AbortSignal.timeout(8_000), headers: { accept: "application/json" } });
    } catch (error) {
      if (attempt >= 2) throw error;
    }
    if (response) {
      if (response.ok) return (await response.json()) as T;
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt >= 2) throw new BinanceError(response.status, path);
    }
    await sleep(400 * 2 ** attempt);
  }
}

interface PremiumIndex {
  symbol: string;
  markPrice: string;
}

/**
 * El precio de marca de un símbolo. A diferencia de getMarkPrices, avisa por qué falló: un
 * BinanceError permanente (4xx) es un símbolo que no existe; otro error es que Binance no respondió.
 */
export async function getMarkPrice(symbol: string): Promise<number> {
  const row = await get<PremiumIndex>(`/fapi/v1/premiumIndex?symbol=${encodeURIComponent(symbol)}`);
  const price = Number(row.markPrice);
  if (!Number.isFinite(price) || price <= 0) throw new Error(`Binance no dio un precio para ${symbol}`);
  return price;
}

/** Precio de marca (el que usa el exchange para liquidar) de cada símbolo pedido. */
export async function getMarkPrices(symbols: readonly string[]): Promise<Map<string, number>> {
  const unique = [...new Set(symbols)];
  if (unique.length === 0) return new Map();
  let rows: PremiumIndex[];
  if (unique.length <= 8) {
    const results = await Promise.allSettled(
      unique.map((s) => get<PremiumIndex>(`/fapi/v1/premiumIndex?symbol=${encodeURIComponent(s)}`)),
    );
    rows = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  } else {
    rows = await get<PremiumIndex[]>("/fapi/v1/premiumIndex");
  }
  const prices = new Map<string, number>();
  for (const row of rows) {
    const price = Number(row.markPrice);
    if (Number.isFinite(price) && price > 0) prices.set(row.symbol, price);
  }
  return prices;
}

interface FundingRateRow {
  fundingTime: number;
  fundingRate: string;
  markPrice?: string;
}

export interface FundingCharge {
  time: number;
  rate: number;
  markPrice: number | null;
}

/**
 * El funding reciente de un perpetuo: la tasa promedio de sus cobros de los últimos `days` días y cada
 * cuántas horas se cobra (algunos perpetuos cobran cada 4 o cada 1 hora).
 */
export async function getRecentFunding(symbol: string, days = 7, now = Date.now()): Promise<{ avgRate: number; intervalHours: number } | null> {
  const since = Math.floor(now - days * 24 * 60 * MINUTE);
  const rows = await get<FundingRateRow[]>(`/fapi/v1/fundingRate?symbol=${encodeURIComponent(symbol)}&startTime=${since}&limit=1000`);
  const events = rows
    .map((r) => ({ time: r.fundingTime, rate: Number(r.fundingRate) }))
    .filter((e) => Number.isFinite(e.rate))
    .sort((a, b) => a.time - b.time);
  if (events.length < 2) return null;
  const gaps = events
    .slice(1)
    .map((e, i) => e.time - events[i]!.time)
    .sort((a, b) => a - b);
  const intervalHours = Math.max(1, Math.round(gaps[Math.floor(gaps.length / 2)]! / 3_600_000));
  return { avgRate: events.reduce((sum, e) => sum + e.rate, 0) / events.length, intervalHours };
}

/** Cobros de funding de un perpetuo después de `since` (de los más antiguos a los más nuevos). */
export async function getFundingSince(symbol: string, since: number): Promise<FundingCharge[]> {
  const rows = await get<FundingRateRow[]>(
    `/fapi/v1/fundingRate?symbol=${encodeURIComponent(symbol)}&startTime=${Math.floor(since) + 1}&limit=100`,
  );
  return rows
    .map((r) => ({ time: r.fundingTime, rate: Number(r.fundingRate), markPrice: r.markPrice ? Number(r.markPrice) || null : null }))
    .filter((c) => c.time > since && Number.isFinite(c.rate))
    .sort((a, b) => a.time - b.time);
}

type KlineRow = [number, string, string, string, string, ...unknown[]];

const CANDLE_STEP = { "1m": MINUTE, "1h": 60 * MINUTE, "1d": 1440 * MINUTE } as const;
export type CandleInterval = keyof typeof CANDLE_STEP;

/**
 * El intervalo de vela para mirar un lapso: de 1 minuto si alcanza, si no de 1 hora o de 1 día.
 * Con margen bajo el máximo de 1000 velas por pedido, porque se pide una vela más al comienzo.
 */
export function candleStep(span: number): { interval: CandleInterval; step: number } {
  const minutes = span / MINUTE;
  const interval: CandleInterval = minutes <= 990 ? "1m" : minutes <= 990 * 60 ? "1h" : "1d";
  return { interval, step: CANDLE_STEP[interval] };
}

/**
 * Desde qué vela mirar. Binance sólo devuelve las velas que abren desde `startTime`: si se pidiera
 * desde la última revisión, el resto de ese minuto quedaría sin mirar (y una mecha justo después
 * de revisar se perdería). Por eso se empieza en la vela que la contiene, pero nunca en una que
 * empezó antes de `notBefore` (precios de antes de crear la orden o la alerta, o de abrir la posición).
 */
export function rangeStart(since: number, step: number, notBefore?: number): number {
  const start = Math.floor(since / step) * step;
  return notBefore === undefined ? start : Math.max(start, Math.ceil(notBefore / step) * step);
}

export interface PriceCandle {
  openTime: number;
  open: number;
  high: number;
  low: number;
}

/** Las velas (máximo y mínimo) desde `start` hasta `now`, del intervalo dado. */
export async function getPriceCandles(symbol: string, start: number, now: number, interval: CandleInterval): Promise<PriceCandle[]> {
  if (start > now) return [];
  // Hasta `now` y no más: una orden límite vencida no se puede llenar con precios de después.
  const rows = await get<KlineRow[]>(
    `/fapi/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${Math.floor(start)}&endTime=${Math.floor(now)}&limit=1000`,
  );
  return rows.map((row) => ({ openTime: row[0], open: Number(row[1]), high: Number(row[2]), low: Number(row[3]) }));
}

/** Máximo y mínimo que tocó el precio desde un momento dado (ver rangeStart), o null si no hay velas. */
export async function getPriceRangeSince(
  symbol: string,
  since: number,
  now = Date.now(),
  notBefore?: number,
): Promise<{ high: number; low: number } | null> {
  const { interval, step } = candleStep(now - since);
  let candles = await getPriceCandles(symbol, rangeStart(since, step, notBefore), now, interval);
  // Si `now` ya pasó (una orden que venció), la última vela de 1 hora o de 1 día sigue después de
  // `now`: ese tramo se mira con velas de 1 minuto, para no usar precios de después del vencimiento.
  const last = candles.at(-1);
  if (last && step > MINUTE && last.openTime + step > now && now < Date.now() - MINUTE) {
    const tail = await getPriceCandles(symbol, rangeStart(last.openTime, MINUTE, notBefore), now, "1m");
    candles = [...candles.slice(0, -1), ...tail];
  }
  if (candles.length === 0) return null;
  let high = Number.NEGATIVE_INFINITY;
  let low = Number.POSITIVE_INFINITY;
  for (const candle of candles) {
    high = Math.max(high, candle.high);
    low = Math.min(low, candle.low);
  }
  return { high, low };
}

import type { Candle } from "@tradex/core";
import { config } from "../config";
import { fetchJson, HttpError } from "../lib/http";

// Endpoints públicos de futuros USDⓈ-M de Binance: no necesitan cuenta ni API key.

export class MarketAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MarketAccessError";
  }
}

async function get<T>(pathAndQuery: string): Promise<T> {
  try {
    return await fetchJson<T>(`${config.binanceBase}${pathAndQuery}`);
  } catch (error) {
    if (error instanceof HttpError && (error.status === 451 || error.status === 403)) {
      throw new MarketAccessError(
        `Binance rechazó la conexión desde esta ubicación (HTTP ${error.status}). ` +
          "Binance bloquea algunos países y servidores de EE.UU.; en producción el motor debe correr en un servidor en Europa.",
      );
    }
    throw error;
  }
}

interface ExchangeInfoResponse {
  symbols: Array<{
    symbol: string;
    baseAsset: string;
    quoteAsset: string;
    contractType: string;
    status: string;
    underlyingType?: string;
    onboardDate?: number;
    deliveryDate?: number;
  }>;
}

export interface PerpetualContract {
  symbol: string;
  baseAsset: string;
  /** Cuándo empezó a operar en Binance (ms). */
  onboardDate: number | null;
  /** Cuándo deja de operar (ms). En un perpetuo normal es una fecha muy lejana; si Binance anuncia que lo saca, se acerca. */
  deliveryDate: number | null;
}

/** Contratos perpetuos en USDT que están operando y cuyo subyacente es una criptomoneda. */
export async function getPerpetualContracts(): Promise<Map<string, PerpetualContract>> {
  const info = await get<ExchangeInfoResponse>("/fapi/v1/exchangeInfo");
  const contracts = new Map<string, PerpetualContract>();
  for (const s of info.symbols) {
    if (s.contractType !== "PERPETUAL" || s.status !== "TRADING" || s.quoteAsset !== "USDT") continue;
    if (s.underlyingType && s.underlyingType !== "COIN") continue;
    contracts.set(s.symbol, {
      symbol: s.symbol,
      baseAsset: s.baseAsset,
      onboardDate: typeof s.onboardDate === "number" ? s.onboardDate : null,
      deliveryDate: typeof s.deliveryDate === "number" ? s.deliveryDate : null,
    });
  }
  return contracts;
}

interface Ticker24hResponse {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  quoteVolume: string;
}

export interface Ticker24h {
  symbol: string;
  lastPrice: number;
  changePct: number;
  quoteVolume: number;
}

export async function get24hTickers(): Promise<Ticker24h[]> {
  const rows = await get<Ticker24hResponse[]>("/fapi/v1/ticker/24hr");
  return rows.map((r) => ({
    symbol: r.symbol,
    lastPrice: Number(r.lastPrice),
    changePct: Number(r.priceChangePercent),
    quoteVolume: Number(r.quoteVolume),
  }));
}

type KlineRow = [number, string, string, string, string, string, number, string, number, string, string, string];

export type KlineInterval = "5m" | "15m" | "1h" | "4h" | "1d";

function toClosedCandles(rows: KlineRow[]): Candle[] {
  const now = Date.now();
  return rows
    .map((r) => ({
      openTime: r[0],
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
      closeTime: r[6],
      quoteVolume: Number(r[7]),
    }))
    .filter((c) => c.closeTime < now);
}

/** Velas cerradas (descarta la vela que todavía está en curso). */
export async function getKlines(symbol: string, interval: KlineInterval, limit: number): Promise<Candle[]> {
  const rows = await get<KlineRow[]>(
    `/fapi/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit + 1}`,
  );
  return toClosedCandles(rows).slice(-limit);
}

/** Velas cerradas desde un momento dado (hasta 1.500 por llamada). */
export async function getKlinesFrom(symbol: string, interval: KlineInterval, startTime: number, limit = 1500): Promise<Candle[]> {
  const rows = await get<KlineRow[]>(
    `/fapi/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${Math.floor(startTime)}&limit=${limit}`,
  );
  return toClosedCandles(rows);
}

interface FundingRateRow {
  fundingTime: number;
  fundingRate: string;
  markPrice?: string;
}

export interface FundingRateEvent {
  time: number;
  rate: number;
  markPrice: number | null;
}

/** Historial de tasas de funding desde un momento dado (hasta 1.000 por llamada, de la más antigua a la más nueva). */
export async function getFundingRatesFrom(symbol: string, startTime: number, limit = 1000): Promise<FundingRateEvent[]> {
  const rows = await get<FundingRateRow[]>(
    `/fapi/v1/fundingRate?symbol=${encodeURIComponent(symbol)}&startTime=${Math.floor(startTime)}&limit=${limit}`,
  );
  return rows
    .map((r) => ({ time: r.fundingTime, rate: Number(r.fundingRate), markPrice: r.markPrice ? Number(r.markPrice) || null : null }))
    .filter((e) => Number.isFinite(e.rate))
    .sort((a, b) => a.time - b.time);
}

interface PremiumIndexResponse {
  symbol: string;
  markPrice: string;
  lastFundingRate: string;
  nextFundingTime: number;
}

export interface FundingInfo {
  markPrice: number;
  fundingRate: number;
  nextFundingTime: number;
}

/** Precio de marca y última tasa de funding de todos los perpetuos en una sola llamada. */
export async function getFundingAll(): Promise<Map<string, FundingInfo>> {
  const rows = await get<PremiumIndexResponse[]>("/fapi/v1/premiumIndex");
  return new Map(
    rows.map((r) => [
      r.symbol,
      { markPrice: Number(r.markPrice), fundingRate: Number(r.lastFundingRate), nextFundingTime: r.nextFundingTime },
    ]),
  );
}

interface OpenInterestHistResponse {
  sumOpenInterestValue: string;
  timestamp: number;
}

/** Variación del open interest (en USD) durante los últimos `days` días. */
export async function getOpenInterestChangePct(symbol: string, days = 7): Promise<number | null> {
  const rows = await get<OpenInterestHistResponse[]>(
    `/futures/data/openInterestHist?symbol=${encodeURIComponent(symbol)}&period=1d&limit=${days + 1}`,
  );
  if (rows.length < 2) return null;
  const first = Number(rows[0]!.sumOpenInterestValue);
  const last = Number(rows[rows.length - 1]!.sumOpenInterestValue);
  return first > 0 ? ((last - first) / first) * 100 : null;
}

interface LongShortResponse {
  longShortRatio: string;
  timestamp: number;
}

/** Proporción de cuentas en long versus cuentas en short (último dato diario). */
export async function getLongShortRatio(symbol: string): Promise<number | null> {
  const rows = await get<LongShortResponse[]>(
    `/futures/data/globalLongShortAccountRatio?symbol=${encodeURIComponent(symbol)}&period=1d&limit=1`,
  );
  const last = rows[rows.length - 1];
  return last ? Number(last.longShortRatio) : null;
}

import "server-only";
import { cache } from "react";
import {
  isPatternId,
  isStrategyId,
  type BacktestTrade,
  type Candle,
  type EvidenceLevel,
  type OpenBacktestTrade,
  type OutcomeStats,
  type PairVerdict,
  type PatternReport,
  type StrategyId,
  type StrategyIdeaMeta,
  type StrategySummary,
  type TodaySignal,
  type YearResult,
} from "@tradex/core";
import { createClient } from "@/lib/supabase/server";

// Resultados de las estrategias con reglas que guarda el motor: la prueba con el pasado de
// cada foto del mercado, las señales de hoy y el detalle por moneda.

export interface StrategyReportView {
  snapshotId: string;
  generatedAt: string;
  from: string;
  to: string;
  coins: number;
  summaries: StrategySummary[];
  signals: TodaySignal[];
  filtered: PairVerdict[];
  /** Los patrones de velas y banderas (las pruebas anteriores no los tienen). */
  patterns: PatternReport | null;
}

export interface StrategyRunView {
  strategy: StrategyId;
  symbol: string;
  baseAsset: string;
  candles: number;
  from: string;
  to: string;
  stats: OutcomeStats;
  lastYear: OutcomeStats;
  compounded: { totalReturnPct: number; maxDrawdownPct: number };
  buyHoldPct: number;
  years: YearResult[];
  evidence: EvidenceLevel;
  trades: BacktestTrade[];
  open: OpenBacktestTrade | null;
}

const EVIDENCE: readonly EvidenceLevel[] = ["solida", "debil", "negativa", "insuficiente"];

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

type ReportRow = {
  snapshot_id: string;
  generated_at: string;
  period_from: string;
  period_to: string;
  coins: number;
  summaries: unknown;
  signals: unknown;
  filtered: unknown;
  patterns: unknown;
};

/** Los patrones guardados, descartando lo que no tenga la forma esperada. */
function toPatterns(value: unknown): PatternReport | null {
  if (typeof value !== "object" || value === null) return null;
  const report = value as Partial<PatternReport>;
  if (!report.study || !Array.isArray(report.study.stats)) return null;
  return {
    study: { ...report.study, stats: report.study.stats.filter((s) => isPatternId(s.id)) },
    recent: asArray<PatternReport["recent"][number]>(report.recent).filter((p) => isPatternId(p.id)),
  };
}

function toReport(row: ReportRow): StrategyReportView {
  return {
    snapshotId: row.snapshot_id,
    generatedAt: row.generated_at,
    from: row.period_from,
    to: row.period_to,
    coins: row.coins,
    summaries: asArray<StrategySummary>(row.summaries).filter((s) => isStrategyId(s.strategy)),
    signals: asArray<TodaySignal>(row.signals).filter((s) => isStrategyId(s.strategy)),
    filtered: asArray<PairVerdict>(row.filtered),
    patterns: toPatterns(row.patterns),
  };
}

/** La prueba de las estrategias de una foto del mercado (o la más reciente si no se indica). */
export const getStrategyReport = cache(async (snapshotId?: string): Promise<StrategyReportView | null> => {
  const supabase = await createClient();
  const query = supabase.from("strategy_reports").select("*");
  const { data, error } = snapshotId
    ? await query.eq("snapshot_id", snapshotId).maybeSingle()
    : await query.order("generated_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(`No se pudo leer la prueba de las estrategias: ${error.message}`);
  return data ? toReport(data as ReportRow) : null;
});

/** El detalle por moneda de una prueba (se guarda 14 días). */
export async function getStrategyRuns(snapshotId: string, filter: { strategy?: StrategyId; symbol?: string } = {}): Promise<StrategyRunView[]> {
  const supabase = await createClient();
  let query = supabase.from("strategy_runs").select("*").eq("snapshot_id", snapshotId);
  if (filter.strategy) query = query.eq("strategy", filter.strategy);
  if (filter.symbol) query = query.eq("symbol", filter.symbol);
  const { data, error } = await query.order("symbol");
  if (error) throw new Error(`No se pudo leer la prueba por moneda: ${error.message}`);
  return (data ?? [])
    .filter((r) => isStrategyId(r.strategy))
    .map((r) => ({
      strategy: r.strategy as StrategyId,
      symbol: r.symbol,
      baseAsset: r.base_asset,
      candles: r.candles,
      from: r.period_from,
      to: r.period_to,
      stats: r.stats as unknown as OutcomeStats,
      lastYear: r.last_year as unknown as OutcomeStats,
      compounded: r.compounded as unknown as StrategyRunView["compounded"],
      buyHoldPct: Number(r.buy_hold_pct),
      years: asArray<YearResult>(r.years),
      evidence: EVIDENCE.includes(r.evidence as EvidenceLevel) ? (r.evidence as EvidenceLevel) : "insuficiente",
      trades: asArray<BacktestTrade>(r.trades),
      open: (r.open_trade as unknown as OpenBacktestTrade | null) ?? null,
    }));
}

/** Lee el respaldo de estrategia guardado con una idea, descartando valores con otra forma. */
export function parseStrategyMeta(value: unknown): StrategyIdeaMeta | null {
  if (typeof value !== "object" || value === null) return null;
  const meta = value as Partial<StrategyIdeaMeta>;
  if (!isStrategyId(meta.id) || (meta.origin !== "propia" && meta.origin !== "respaldo")) return null;
  if (!meta.evidence || !EVIDENCE.includes(meta.evidence) || !meta.coin || !meta.pooled || !meta.plan || !meta.period) return null;
  return meta as StrategyIdeaMeta;
}

export interface DailyClose {
  t: number;
  close: number;
}

type KlineRow = [number, string, string, string, string, string, number, string];

/**
 * Velas diarias de Binance (datos públicos), guardadas una hora en la caché del servidor. La última
 * es siempre la del día en curso, todavía abierta.
 */
async function dailyKlines(symbol: string, days: number): Promise<KlineRow[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=1d&limit=${Math.min(1500, days)}`, {
        next: { revalidate: 3600 },
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Binance tardó demasiado")), 5000);
      }),
    ]);
    if (!response.ok) return [];
    const rows: unknown = await response.json();
    return Array.isArray(rows) ? rows.filter((r): r is KlineRow => Array.isArray(r) && r.length >= 8) : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** Cierres diarios de Binance (datos públicos), guardados una hora en la caché del servidor. */
export async function getDailyCloses(symbol: string, days = 500): Promise<DailyClose[]> {
  const rows = await dailyKlines(symbol, days);
  return rows.map((r) => ({ t: r[0], close: Number(r[4]) })).filter((c) => Number.isFinite(c.close));
}

/**
 * Velas diarias cerradas: la del día en curso no cuenta (sus patrones todavía pueden cambiar). Se
 * descarta la última siempre, no por su hora de cierre: la respuesta puede venir de la caché de
 * hace una hora, de cuando esa vela seguía abierta.
 */
export async function getDailyCandles(symbol: string, days: number): Promise<Candle[]> {
  const rows = (await dailyKlines(symbol, days + 1)).slice(0, -1);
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
    .filter((c) => [c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x) && x > 0))
    .slice(-days);
}

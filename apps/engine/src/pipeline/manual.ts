import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  ANALYSIS_MODES,
  AssetAnalysisSchema,
  IdeasResponseSchema,
  MarketRecapSchema,
  STRATEGIES,
  fmtPrice,
  type AnalysisMode,
} from "@tradex/core";
import { z } from "zod";
import { config, ROOT_DIR } from "../config";
import type { MarketSnapshot } from "../market/snapshot";
import type { BriefingResult } from "./briefing";
import { buildModeBriefing, hybridDrafts, technicalDrafts, withStrategySupport, type AnalyzedAsset, type DraftWithStrategy } from "./ideas";
import { strategyIdeaDrafts } from "./strategies";

// Briefing escrito a mano (por una persona o por Claude en una conversación) en el
// mismo formato que devuelve la IA. Pasa por la misma validación y el mismo cálculo
// de riesgo, así que sirve para probar la app sin gastar en la API.
export const MANUAL_VERSION = "manual-v1";

export const ManualBriefingSchema = z.object({
  analista: z.string().min(1, "Indica quién escribió el análisis en el campo analista"),
  recap: MarketRecapSchema,
  analyses: z.array(AssetAnalysisSchema),
  ideas: z.object({
    tecnico: IdeasResponseSchema,
    fundamental: IdeasResponseSchema,
    hibrido: IdeasResponseSchema,
  }),
});
export type ManualBriefing = z.infer<typeof ManualBriefingSchema>;

/** Resuelve una ruta relativa a la carpeta actual o, si no existe, a la raíz del proyecto. */
export function resolveInput(file: string): string {
  if (path.isAbsolute(file) || existsSync(file)) return path.resolve(file);
  return path.join(ROOT_DIR, file);
}

/** El reporte de `npm run scan` más reciente. */
export async function latestScanReport(): Promise<string> {
  const files = (await readdir(config.reportsDir).catch(() => [] as string[]))
    .filter((f) => f.startsWith("scan-") && f.endsWith(".json"))
    .sort();
  const last = files.at(-1);
  if (!last) throw new Error("No hay ningún reporte de mercado. Corre primero: npm run scan");
  return path.join(config.reportsDir, last);
}

export async function loadSnapshot(file: string): Promise<MarketSnapshot> {
  return JSON.parse(await readFile(file, "utf8")) as MarketSnapshot;
}

export function parseManualBriefing(raw: unknown): ManualBriefing {
  const parsed = ManualBriefingSchema.safeParse(raw);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .slice(0, 10)
      .map((issue) => `  - ${issue.path.join(".") || "(raíz)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`El JSON no tiene el formato esperado:\n${problems}`);
  }
  return parsed.data;
}

export function buildManualBriefing(manual: ManualBriefing, snapshot: MarketSnapshot, maxLeverage: number): BriefingResult {
  const warnings = [...snapshot.warnings];
  const bySymbol = new Map<string, AnalyzedAsset>();
  for (const analysis of manual.analyses) {
    const asset = snapshot.assets.find((a) => a.symbol === analysis.symbol);
    if (!asset) {
      warnings.push(`${analysis.symbol} no está en la foto del mercado: se ignoró su análisis`);
      continue;
    }
    bySymbol.set(asset.symbol, { asset, analysis });
  }

  // Las estrategias con reglas ponen las ideas técnicas; el análisis escrito a mano, las demás.
  const strategies = snapshot.strategies ? strategyIdeaDrafts(snapshot.strategies, maxLeverage) : [];
  const drafts: Record<AnalysisMode, DraftWithStrategy[]> = {
    tecnico: technicalDrafts(strategies, manual.ideas.tecnico.ideas),
    fundamental: withStrategySupport(manual.ideas.fundamental.ideas, strategies),
    hibrido: hybridDrafts(strategies, manual.ideas.hibrido.ideas, bySymbol),
  };

  return {
    generatedAt: new Date().toISOString(),
    promptVersion: MANUAL_VERSION,
    models: { scan: `manual:${manual.analista}`, ideas: `manual:${manual.analista}` },
    snapshot,
    recap: manual.recap,
    analyses: [...bySymbol.values()].map((a) => ({ symbol: a.asset.symbol, analysis: a.analysis })),
    briefings: ANALYSIS_MODES.map((mode) => buildModeBriefing(mode, manual.ideas[mode].marketNote, drafts[mode], bySymbol, maxLeverage)),
    aiCalls: [],
    costUsd: 0,
    warnings,
  };
}

const round = (value: number | null | undefined, digits = 2) =>
  value == null || !Number.isFinite(value) ? null : Number(value.toFixed(digits));

/** Las señales de hoy de las estrategias, para tenerlas a la vista al escribir el análisis. */
function strategiesForTemplate(snapshot: MarketSnapshot) {
  const report = snapshot.strategies;
  if (!report) return null;
  const run = (strategy: string, symbol: string) => report.runs.find((r) => r.strategy === strategy && r.symbol === symbol);
  return {
    resumen: report.summaries.map((s) => ({
      estrategia: STRATEGIES[s.strategy].name,
      evidencia: s.evidence,
      operaciones: s.stats.trades,
      acierto: round(s.stats.winRatePct, 1),
      promedioPorOperacion: round(s.stats.avg, 2),
      factorDeGanancia: round(s.stats.profitFactor, 2),
    })),
    señales: report.signals.map((s) => ({
      symbol: s.symbol,
      estrategia: STRATEGIES[s.strategy].name,
      direccion: s.direction,
      entrada: fmtPrice(s.entry),
      stop: fmtPrice(s.stop),
      objetivo: fmtPrice(s.target),
      motivo: s.reason,
      historialEnLaMoneda: (() => {
        const r = run(s.strategy, s.symbol);
        return r ? `${r.stats.trades} operaciones, ${round(r.stats.winRatePct, 0)}% de acierto, ${round(r.stats.avg, 2)}% por operación` : null;
      })(),
      seUsa: s.accepted,
      porQueNo: s.rejection,
    })),
    filtradas: report.filtered.map((f) => ({ symbol: f.symbol, motivos: f.reasons.map((r) => r.detail) })),
  };
}

/**
 * Plantilla para escribir el análisis a mano: trae los datos de cada moneda de la foto
 * del mercado y la estructura vacía que hay que completar.
 */
export function manualTemplate(snapshot: MarketSnapshot, reportFile: string) {
  return {
    _instrucciones: [
      "Completa analista, recap, analyses e ideas. Los campos que empiezan con _ son sólo de referencia y se ignoran al importar.",
      "Usa sólo los símbolos de _datos.monedas. Los precios de entrada, stop y objetivo deben estar cerca del precio actual.",
      "Las ideas técnicas de las monedas con señal las ponen las estrategias (_datos.estrategias): en ideas.tecnico agrega sólo monedas sin señal.",
      "En ideas.hibrido, una señal de estrategia se suma sola si tu análisis fundamental no la contradice. Si escribes una idea igual a una señal, queda respaldada por la estrategia.",
      "Importa con: npm run briefing:importar -- <este archivo>",
    ],
    _datos: {
      reporte: path.relative(ROOT_DIR, reportFile),
      tomado: snapshot.takenAt,
      fearGreed: snapshot.fearGreed,
      global: snapshot.global,
      titulares: snapshot.headlines.map((n) => ({ titulo: n.title, resumen: n.summary, fuente: n.source, enlace: n.url, fecha: n.publishedAt })),
      monedas: snapshot.assets.map((a) => ({
        symbol: a.symbol,
        precio: a.lastPrice,
        cambio24h: round(a.change24hPct),
        puestoVolumen: a.rank,
        diario: {
          tendencia: a.daily.trend,
          cambio7d: round(a.daily.change7Pct),
          cambio30d: round(a.daily.change30Pct),
          rsi14: round(a.daily.rsi14, 1),
          atrPct: round(a.daily.atrPct),
          ema20: a.daily.ema20,
          ema50: a.daily.ema50,
          ema200: a.daily.ema200,
          maximo20: a.daily.high20,
          minimo20: a.daily.low20,
          volumenRelativo: round(a.daily.volumeRatio),
          macdHistograma: a.daily.macdHistogram,
        },
        cuatroHoras: a.h4 && {
          tendencia: a.h4.trend,
          rsi14: round(a.h4.rsi14, 1),
          cambio7velas: round(a.h4.change7Pct),
          maximo20: a.h4.high20,
          minimo20: a.h4.low20,
        },
        derivados: {
          fundingPor8h: a.derivatives.fundingRate,
          openInterest7d: round(a.derivatives.openInterestChange7dPct),
          cuentasLongShort: round(a.derivatives.longShortRatio),
        },
        noticias: a.news.map((n) => n.title),
      })),
      estrategias: strategiesForTemplate(snapshot),
    },
    analista: "",
    recap: { summary: [], regime: "neutral", keyEvents: [], headlines: [] },
    analyses: snapshot.assets.map((a) => ({
      symbol: a.symbol,
      technical: { bias: "neutral", confidence: 0, summary: "", signals: [], supports: [], resistances: [] },
      fundamental: { bias: "neutral", confidence: 0, summary: "", catalysts: [], risks: [] },
      eventRisk: false,
    })),
    ideas: Object.fromEntries(ANALYSIS_MODES.map((mode) => [mode, { marketNote: "", ideas: [] }])),
  };
}

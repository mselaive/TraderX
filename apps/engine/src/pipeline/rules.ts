import { ANALYSIS_MODES, fmt, type AssetAnalysis, type IdeaDraft, type MarketRecap } from "@tradex/core";
import { config } from "../config";

// Porcentaje con signo y coma decimal, para los textos que ve el usuario.
function fmtPct(value: number, decimals = 1): string {
  return `${value > 0 ? "+" : ""}${fmt(value, decimals)}%`;
}
import { assetsInNews } from "../market/news";
import { collectSnapshot, type AssetSnapshot, type MarketSnapshot } from "../market/snapshot";
import type { BriefingResult } from "./briefing";
import { buildModeBriefing, type AnalyzedAsset } from "./ideas";
import { strategyIdeaDrafts } from "./strategies";

// Briefing sin IA: las ideas salen de las estrategias con reglas, probadas con el pasado.
// Sirve para usar Tradex sin gastar en IA y como punto de comparación: si la IA no le gana a
// estas estrategias, no está aportando.
export const RULES_VERSION = "reglas-v2";

function leverageFor(atrPct: number): number {
  if (atrPct < 3) return 3;
  if (atrPct < 5) return 2;
  return 1;
}

function round(value: number): number {
  return Number(value.toPrecision(6));
}

export function ruleAnalysis(asset: AssetSnapshot): AssetAnalysis {
  const d = asset.daily;
  const bias = d.trend === "alcista" ? "alcista" : d.trend === "bajista" ? "bajista" : "neutral";
  return {
    symbol: asset.symbol,
    technical: {
      bias,
      confidence: bias === "neutral" ? 30 : 60,
      summary: `Tendencia diaria ${d.trend}, RSI ${d.rsi14.toFixed(0)}.`,
      signals: [],
      supports: [round(d.low20)],
      resistances: [round(d.high20)],
    },
    fundamental: {
      bias: "neutral",
      confidence: 0,
      summary: "Sin análisis fundamental: este briefing se armó sólo con reglas.",
      catalysts: [],
      risks: [],
    },
    eventRisk: false,
  };
}

/** Sigue la tendencia diaria si el RSI no está en un extremo. Stop a 1,5 ATR y objetivos a 3 y 4,5 ATR. */
export function ruleIdea(asset: AssetSnapshot): IdeaDraft | null {
  const d = asset.daily;
  const price = asset.lastPrice;
  const atr = (d.atrPct / 100) * price;
  const leverage = leverageFor(d.atrPct);
  const base = {
    symbol: asset.symbol,
    target2: null,
    leverage,
    horizon: "swing" as const,
    confidence: 55,
    fundamentalReason: "No se usó análisis fundamental.",
  };

  if (d.trend === "alcista" && d.rsi14 < 70) {
    return {
      ...base,
      direction: "long",
      entryLow: round(price - 0.3 * atr),
      entryHigh: round(price),
      stop: round(price - 1.5 * atr),
      target1: round(price + 3 * atr),
      target2: round(price + 4.5 * atr),
      thesis: `Tendencia alcista en el diario (${fmtPct(d.change30Pct, 1)} en 30 días) sin sobrecompra: se busca que continúe.`,
      technicalReason: `Precio sobre la EMA50 con la EMA20 encima y RSI en ${d.rsi14.toFixed(0)}.`,
      invalidation: "Un cierre diario bajo el stop rompe la tendencia.",
    };
  }
  if (d.trend === "bajista" && d.rsi14 > 30) {
    return {
      ...base,
      direction: "short",
      entryLow: round(price),
      entryHigh: round(price + 0.3 * atr),
      stop: round(price + 1.5 * atr),
      target1: round(price - 3 * atr),
      target2: round(price - 4.5 * atr),
      thesis: `Tendencia bajista en el diario (${fmtPct(d.change30Pct, 1)} en 30 días) sin sobreventa: se busca que continúe.`,
      technicalReason: `Precio bajo la EMA50 con la EMA20 debajo y RSI en ${d.rsi14.toFixed(0)}.`,
      invalidation: "Un cierre diario sobre el stop rompe la tendencia.",
    };
  }
  return null;
}

function ruleHeadlines(snapshot: MarketSnapshot): MarketRecap["headlines"] {
  return snapshot.headlines.slice(0, 5).map((n) => ({
    title: n.title,
    source: n.source,
    url: n.url,
    summary: n.summary.slice(0, 220),
    why: "Titular reciente elegido por fecha: el briefing por reglas no evalúa su importancia.",
    sentiment: "neutral" as const,
    impact: "medio" as const,
    category: "mercado" as const,
    symbols: assetsInNews(n),
  }));
}

function ruleRecap(snapshot: MarketSnapshot): MarketRecap {
  const byChange = [...snapshot.universe].sort((a, b) => b.change24hPct - a.change24hPct);
  const list = (items: typeof byChange) => items.map((u) => `${u.baseAsset} ${fmtPct(u.change24hPct, 1)}`).join(", ");
  const btc = snapshot.assets.find((a) => a.symbol === "BTCUSDT");
  const summary = [
    btc ? `BTC cambió ${fmtPct(btc.change24hPct, 1)} en 24 horas y su tendencia diaria es ${btc.daily.trend}.` : null,
    snapshot.fearGreed ? `El índice Fear & Greed está en ${snapshot.fearGreed.value} (${snapshot.fearGreed.label}).` : null,
    `Las que más subieron: ${list(byChange.slice(0, 3))}.`,
    `Las que más bajaron: ${list(byChange.slice(-3).reverse())}.`,
  ].filter((s): s is string => s !== null);
  return { summary, regime: "neutral", keyEvents: [], headlines: ruleHeadlines(snapshot) };
}

export async function runRulesBriefing(log: (message: string) => void = () => {}): Promise<BriefingResult> {
  const snapshot = await collectSnapshot({
    universeSize: config.universeSize,
    analyzeCount: config.analyzeCount,
    log,
  });
  const analyses: AnalyzedAsset[] = snapshot.assets.map((asset) => ({ asset, analysis: ruleAnalysis(asset) }));
  const bySymbol = new Map(analyses.map((a) => [a.asset.symbol, a]));
  return {
    generatedAt: new Date().toISOString(),
    promptVersion: RULES_VERSION,
    models: { scan: "reglas", ideas: "reglas" },
    snapshot,
    recap: ruleRecap(snapshot),
    analyses: analyses.map((a) => ({ symbol: a.asset.symbol, analysis: a.analysis })),
    briefings: rulesModeBriefings(snapshot, bySymbol),
    aiCalls: [],
    costUsd: 0,
    warnings: snapshot.warnings,
  };
}

/**
 * Las ideas de los tres modos sin IA. Técnico: las estrategias probadas (o, si no se pudieron
 * calcular, la regla simple de seguir la tendencia). Fundamental: ninguna, porque nadie leyó las
 * noticias. Ambos: las mismas de las estrategias, avisando que las noticias no se revisaron.
 */
export function rulesModeBriefings(snapshot: MarketSnapshot, bySymbol: ReadonlyMap<string, AnalyzedAsset>) {
  const strategies = snapshot.strategies ? strategyIdeaDrafts(snapshot.strategies, config.maxIdeaLeverage) : null;
  const technical: IdeaDraft[] = strategies ?? snapshot.assets.map(ruleIdea).filter((d): d is IdeaDraft => d !== null);
  const technicalNote = strategies
    ? strategies.length > 0
      ? "Ideas de estrategias con reglas, probadas con años de velas de Binance (sin IA)."
      : "Ninguna estrategia probada da señal hoy: a veces lo mejor es esperar."
    : "Ideas de prueba armadas con una regla técnica simple, sin IA.";
  const hybrid = technical.map((draft) => ({
    ...draft,
    fundamentalReason: "Briefing sin IA: nadie revisó las noticias. Míralas antes de entrar.",
  }));
  return ANALYSIS_MODES.map((mode) => {
    if (mode === "tecnico") return buildModeBriefing(mode, technicalNote, technical, bySymbol, config.maxIdeaLeverage);
    if (mode === "fundamental") {
      return buildModeBriefing(mode, "Sin análisis de noticias no hay ideas fundamentales hoy.", [], bySymbol, config.maxIdeaLeverage);
    }
    return buildModeBriefing(mode, `${technicalNote} Las noticias no se revisaron.`, hybrid, bySymbol, config.maxIdeaLeverage);
  });
}

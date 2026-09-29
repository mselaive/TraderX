import {
  ANALYSIS_MODES,
  AssetAnalysisSchema,
  IdeasResponseSchema,
  MarketRecapSchema,
  type AnalysisMode,
  type AssetAnalysis,
  type MarketRecap,
} from "@tradex/core";
import { AiClient, type AiCallRecord } from "../ai/client";
import {
  ANALYST_SYSTEM,
  PROMPT_VERSION,
  RECAP_SYSTEM,
  analysesBlock,
  analystPrompt,
  marketContextBlock,
  recapPrompt,
  strategiesBlock,
  strategistInstruction,
  strategistSystem,
} from "../ai/prompts";
import { config } from "../config";
import { mapLimit } from "../lib/concurrency";
import { collectSnapshot, type AssetSnapshot, type MarketSnapshot } from "../market/snapshot";
import { buildModeBriefing, hybridDrafts, technicalDrafts, withStrategySupport, type AnalyzedAsset, type ModeBriefing } from "./ideas";
import { strategyIdeaDrafts } from "./strategies";

export interface BriefingResult {
  generatedAt: string;
  promptVersion: string;
  models: { scan: string; ideas: string };
  snapshot: MarketSnapshot;
  recap: MarketRecap | null;
  analyses: Array<{ symbol: string; analysis: AssetAnalysis }>;
  briefings: ModeBriefing[];
  aiCalls: AiCallRecord[];
  costUsd: number;
  warnings: string[];
}

export interface BriefingOptions {
  modes?: readonly AnalysisMode[];
  log?: (message: string) => void;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** El briefing completo: datos del mercado → resumen → análisis por moneda → ideas por modo. */
export async function runBriefing(options: BriefingOptions = {}): Promise<BriefingResult> {
  const log = options.log ?? (() => {});
  const modes = options.modes ?? ANALYSIS_MODES;
  const ai = new AiClient();
  const warnings: string[] = [];

  const snapshot = await collectSnapshot({
    universeSize: config.universeSize,
    analyzeCount: config.analyzeCount,
    log,
  });
  warnings.push(...snapshot.warnings);

  log(`Resumiendo el mercado con ${config.modelScan}…`);
  let recap: MarketRecap | null = null;
  try {
    recap = await ai.structured({
      label: "resumen",
      model: config.modelScan,
      effort: "low",
      system: RECAP_SYSTEM,
      prompt: recapPrompt(snapshot),
      schema: MarketRecapSchema,
      promptVersion: PROMPT_VERSION,
    });
  } catch (error) {
    warnings.push(`Resumen del mercado: ${message(error)}`);
  }

  const context = marketContextBlock(snapshot, recap);
  const analyze = async (asset: AssetSnapshot): Promise<AnalyzedAsset | null> => {
    try {
      const analysis = await ai.structured({
        label: `analisis:${asset.symbol}`,
        model: config.modelScan,
        effort: "low",
        system: ANALYST_SYSTEM,
        sharedContext: context,
        prompt: analystPrompt(asset),
        schema: AssetAnalysisSchema,
        promptVersion: PROMPT_VERSION,
      });
      return { asset, analysis: { ...analysis, symbol: asset.symbol } };
    } catch (error) {
      warnings.push(`Análisis de ${asset.symbol}: ${message(error)}`);
      return null;
    }
  };

  log(`Analizando ${snapshot.assets.length} monedas con ${config.modelScan}…`);
  // La primera llamada va sola para dejar el contexto en caché; el resto va en paralelo.
  const [first, ...rest] = snapshot.assets;
  const analyzed = first ? [await analyze(first), ...(await mapLimit(rest, 4, analyze))] : [];
  const analyses = analyzed.filter((a): a is AnalyzedAsset => a !== null);
  if (analyses.length === 0) throw new Error("No se pudo analizar ninguna moneda. Revisa los avisos.");

  const bySymbol = new Map(analyses.map((a) => [a.asset.symbol, a]));
  const system = strategistSystem(config.maxIdeaLeverage);
  const strategyDrafts = snapshot.strategies ? strategyIdeaDrafts(snapshot.strategies, config.maxIdeaLeverage) : null;
  const strategistContext = [context, analysesBlock(analyses), snapshot.strategies ? strategiesBlock(snapshot.strategies) : ""]
    .filter(Boolean)
    .join("\n\n");
  const briefings: ModeBriefing[] = [];

  // En secuencia: la segunda y la tercera llamada reutilizan la caché de la primera.
  for (const mode of modes) {
    // El modo técnico lo resuelven las estrategias probadas: no hace falta gastar en la IA.
    if (mode === "tecnico" && strategyDrafts) {
      const note =
        strategyDrafts.length > 0
          ? "Ideas de estrategias con reglas, probadas con años de velas de Binance."
          : "Ninguna estrategia probada da señal hoy: a veces lo mejor es esperar.";
      briefings.push(buildModeBriefing(mode, note, technicalDrafts(strategyDrafts, []), bySymbol, config.maxIdeaLeverage));
      continue;
    }
    log(`Creando ideas para el modo ${mode} con ${config.modelIdeas}…`);
    try {
      const response = await ai.structured({
        label: `ideas:${mode}`,
        model: config.modelIdeas,
        effort: config.effortIdeas,
        // El razonamiento cuenta dentro del límite: se deja espacio para pensar y para el JSON.
        maxTokens: 20000,
        system,
        sharedContext: strategistContext,
        prompt: strategistInstruction(mode),
        schema: IdeasResponseSchema,
        promptVersion: PROMPT_VERSION,
      });
      const drafts =
        mode === "hibrido" ? hybridDrafts(strategyDrafts ?? [], response.ideas, bySymbol) : withStrategySupport(response.ideas, strategyDrafts ?? []);
      briefings.push(buildModeBriefing(mode, response.marketNote, drafts, bySymbol, config.maxIdeaLeverage));
    } catch (error) {
      warnings.push(`Ideas del modo ${mode}: ${message(error)}`);
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    promptVersion: PROMPT_VERSION,
    models: { scan: config.modelScan, ideas: config.modelIdeas },
    snapshot,
    recap,
    analyses: analyses.map((a) => ({ symbol: a.asset.symbol, analysis: a.analysis })),
    briefings,
    aiCalls: ai.calls,
    costUsd: ai.totalCostUsd,
    warnings,
  };
}

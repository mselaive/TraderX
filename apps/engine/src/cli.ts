import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ANALYSIS_MODES, assessRisk, fmt, type AnalysisMode, type RiskLevel } from "@tradex/core";
import { config, hasAnthropic, hasSupabase } from "./config";
import { fmtNum, fmtPct, fmtPrice, fmtUsdCompact, table } from "./lib/format";
import { MarketAccessError } from "./market/binance";
import { collectSnapshot, type MarketSnapshot } from "./market/snapshot";
import { runBriefing, type BriefingResult } from "./pipeline/briefing";
import { runRulesBriefing } from "./pipeline/rules";
import { migrate } from "./storage/migrate";
import { saveBriefing } from "./storage/supabase";

const log = (message: string) => console.log(`· ${message}`);

const LEVEL_LABEL: Record<RiskLevel, string> = {
  conservadora: "CONSERVADORA",
  moderada: "MODERADA",
  riesgosa: "RIESGOSA",
  peligrosa: "PELIGROSA",
};

async function saveReport(kind: string, data: unknown): Promise<string> {
  await mkdir(config.reportsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(config.reportsDir, `${kind}-${stamp}.json`);
  await writeFile(file, JSON.stringify(data, null, 2), "utf8");
  return path.relative(process.cwd(), file);
}

function printContext(snapshot: MarketSnapshot): void {
  console.log("\nContexto del mercado");
  if (snapshot.fearGreed) console.log(`  Fear & Greed: ${snapshot.fearGreed.value} (${snapshot.fearGreed.label})`);
  if (snapshot.global) {
    console.log(
      `  Capitalización total: ${fmtUsdCompact(snapshot.global.totalMarketCapUsd)} (${fmtPct(snapshot.global.marketCapChange24hPct)} en 24 h) · dominancia BTC ${fmtNum(snapshot.global.btcDominancePct, 1)}%`,
    );
  }
  console.log(`  Noticias recientes leídas: ${snapshot.headlines.length}`);
}

function printWarnings(warnings: readonly string[]): void {
  if (warnings.length === 0) return;
  console.log("\nAvisos");
  for (const w of warnings) console.log(`  ! ${w}`);
}

/** Sin IA ni base de datos: sólo datos de mercado, filtro e indicadores. */
async function scanCommand(): Promise<void> {
  const snapshot = await collectSnapshot({ universeSize: config.universeSize, analyzeCount: config.analyzeCount, log });
  const selected = new Set(snapshot.assets.map((a) => a.symbol));

  console.log("\nUniverso (ordenado por volumen)");
  console.log(
    table(
      ["#", "Símbolo", "Precio", "24 h", "Tendencia", "Interés", "IA"],
      snapshot.universe.map((u) => [
        String(u.rank),
        u.symbol,
        fmtPrice(u.lastPrice),
        fmtPct(u.change24hPct),
        u.trend ?? "n/d",
        u.interest === null ? "n/d" : fmtNum(u.interest, 1),
        selected.has(u.symbol) ? "sí" : "",
      ]),
    ),
  );

  console.log("\nMonedas que analizaría la IA");
  console.log(
    table(
      ["Símbolo", "7 d", "RSI", "ATR diario", "Funding 8 h", "OI 7 d", "Long/Short", "Noticias"],
      snapshot.assets.map((a) => [
        a.symbol,
        fmtPct(a.daily.change7Pct),
        fmtNum(a.daily.rsi14, 1),
        `${fmtNum(a.daily.atrPct, 2)}%`,
        a.derivatives.fundingRate === null ? "n/d" : `${fmtNum(a.derivatives.fundingRate * 100, 4)}%`,
        fmtPct(a.derivatives.openInterestChange7dPct, 1),
        fmtNum(a.derivatives.longShortRatio, 2),
        String(a.news.length),
      ]),
    ),
  );

  const btc = snapshot.assets.find((a) => a.symbol === "BTCUSDT");
  if (btc) {
    const price = btc.lastPrice;
    const atr = btc.daily.atrPct;
    console.log(`\nSimulador de apalancamiento con datos reales: long en BTC a ${fmtPrice(price)}`);
    console.log(`  (stop a 1,5 días normales y objetivo a 3 días normales; ATR diario ${fmt(atr, 2)}%)`);
    console.log(
      table(
        ["Apalancamiento", "Liquidación", "Días de colchón", "Un día en contra", "Riesgo"],
        [1, 3, 5, 10, 20].map((leverage) => {
          const risk = assessRisk({
            symbol: "BTCUSDT",
            direction: "long",
            entry: price,
            stop: price * (1 - (1.5 * atr) / 100),
            target: price * (1 + (3 * atr) / 100),
            leverage,
            atrPct: atr,
            liquidityRank: btc.rank,
            mode: "tecnico",
            fundingRate: btc.derivatives.fundingRate,
          });
          const m = risk.metrics;
          return [
            `${leverage}x`,
            m.liquidationDistancePct === null ? "no se liquida" : `-${fmt(m.liquidationDistancePct)}%`,
            m.cushionAtrs === null ? "-" : fmt(m.cushionAtrs),
            `-${fmt(m.badDayMarginLossPct)}% del margen`,
            `${LEVEL_LABEL[risk.level]} (${risk.score})`,
          ];
        }),
      ),
    );
  }

  printContext(snapshot);
  printWarnings(snapshot.warnings);
  console.log(`\nReporte completo: ${await saveReport("scan", snapshot)}`);
}

function parseModes(args: readonly string[]): AnalysisMode[] | undefined {
  const flag = args.find((a) => a.startsWith("--modes="));
  if (!flag) return undefined;
  const modes = flag
    .slice("--modes=".length)
    .split(",")
    .map((m) => m.trim());
  const invalid = modes.filter((m) => !(ANALYSIS_MODES as readonly string[]).includes(m));
  if (invalid.length > 0) throw new Error(`Modo inválido: ${invalid.join(", ")}. Usa: ${ANALYSIS_MODES.join(", ")}`);
  return modes as AnalysisMode[];
}

function printBriefing(result: BriefingResult): void {
  if (result.recap) {
    console.log("\nQué pasó en las últimas 24 horas");
    for (const line of result.recap.summary) console.log(`  - ${line}`);
    for (const event of result.recap.keyEvents) console.log(`  > ${event.title} (${event.when}, impacto ${event.impact})`);
  }
  for (const briefing of result.briefings) {
    console.log(`\n=== Modo ${briefing.mode} ===`);
    console.log(`  ${briefing.marketNote}`);
    briefing.ideas.forEach((idea, i) => {
      const m = idea.risk.metrics;
      console.log(
        `\n  ${i + 1}. [${LEVEL_LABEL[idea.risk.level]} ${idea.risk.score}] ${idea.symbol} ${idea.direction.toUpperCase()} ${idea.leverage}x · ${idea.horizon}`,
      );
      console.log(
        `     Entrada ${fmtPrice(idea.entryLow)}–${fmtPrice(idea.entryHigh)} · stop ${fmtPrice(idea.stop)} · objetivo ${fmtPrice(idea.target1)}` +
          ` · R:R ${m.riskReward === null ? "n/d" : fmt(m.riskReward)} · confianza ${idea.confidence}`,
      );
      console.log(`     ${idea.thesis}`);
      for (const factor of idea.risk.factors) console.log(`     + ${factor.points} ${factor.detail}`);
      for (const flag of idea.risk.flags) console.log(`     ! ${flag.detail}`);
      for (const lesson of idea.lessons.slice(0, 2)) console.log(`     Lección: ${lesson}`);
    });
    for (const r of briefing.rejected) console.log(`\n  Descartada ${r.idea.symbol}: ${r.reasons.join("; ")}`);
  }

  const tokens = result.aiCalls.reduce(
    (acc, c) => ({ input: acc.input + c.inputTokens + c.cacheReadTokens + c.cacheWriteTokens, output: acc.output + c.outputTokens }),
    { input: 0, output: 0 },
  );
  console.log(
    `\nIA: ${result.aiCalls.length} llamadas · ${tokens.input.toLocaleString("es")} tokens de entrada · ${tokens.output.toLocaleString("es")} de salida · costo estimado US$ ${result.costUsd.toFixed(3)}`,
  );
}

async function finishBriefing(kind: string, result: BriefingResult, args: readonly string[]): Promise<void> {
  printBriefing(result);
  printWarnings(result.warnings);
  console.log(`\nReporte completo: ${await saveReport(kind, result)}`);

  if (args.includes("--dry-run")) {
    console.log("Modo prueba (--dry-run): no se guardó nada en la base de datos.");
  } else if (!hasSupabase()) {
    console.log("Supabase todavía no está configurado: el briefing sólo quedó en el reporte local.");
  } else {
    const id = await saveBriefing(result);
    console.log(`Guardado en Supabase (foto del mercado ${id}).`);
  }
}

async function briefingCommand(args: readonly string[]): Promise<void> {
  if (!hasAnthropic()) {
    throw new Error(
      "Falta ANTHROPIC_API_KEY en el archivo .env (ver docs/cuentas.md). Mientras tanto puedes usar: npm run briefing:reglas",
    );
  }
  await finishBriefing("briefing", await runBriefing({ modes: parseModes(args), log }), args);
}

/** Briefing sin IA, con reglas simples: para probar el sistema o comparar contra la IA. */
async function rulesCommand(args: readonly string[]): Promise<void> {
  await finishBriefing("reglas", await runRulesBriefing(log), args);
}

function printHelp(): void {
  console.log(`Uso:
  npm run scan                       Datos de mercado e indicadores, sin IA ni base de datos
  npm run briefing                   Briefing completo con IA (y lo guarda en Supabase si está configurado)
  npm run briefing -- --dry-run      Briefing completo sin guardar en la base de datos
  npm run briefing -- --modes=hibrido,tecnico
  npm run briefing:reglas            Briefing sin IA, con reglas simples (gratis, para pruebas)
  npm run db:migrate                 Crea o actualiza las tablas en Supabase`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "scan":
      return scanCommand();
    case "briefing":
      return briefingCommand(args);
    case "reglas":
      return rulesCommand(args);
    case "migrate":
      return migrate(log);
    default:
      printHelp();
  }
}

main().catch((error: unknown) => {
  if (error instanceof MarketAccessError) {
    console.error(`\n${error.message}`);
  } else {
    console.error(`\nError: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exitCode = 1;
});

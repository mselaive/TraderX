import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  ANALYSIS_MODES,
  DEFAULT_PROTECTIONS,
  PATTERN_VERDICT_LABEL,
  RECENT_PATTERN_DAYS,
  RUIN_RISK_LEVELS,
  SENTIMENT_BUCKETS,
  STRATEGIES,
  assessRisk,
  fmt,
  isStrategyId,
  patternName,
  type AnalysisMode,
  type EvidenceLevel,
  type RiskLevel,
  type StrategySummary,
  type StrategyVariant,
} from "@tradex/core";
import { syncPortfolios } from "@tradex/portfolio";
import { config, hasAnthropic, hasSupabase, ROOT_DIR } from "./config";
import { fmtNum, fmtPct, fmtPrice, fmtUsdCompact, table } from "./lib/format";
import { MarketAccessError } from "./market/binance";
import { collectSnapshot, collectStrategyReport, type MarketSnapshot } from "./market/snapshot";
import type { StrategyReport } from "./pipeline/strategies";
import { runBriefing, type BriefingResult } from "./pipeline/briefing";
import { buildManualBriefing, latestScanReport, loadSnapshot, manualTemplate, parseManualBriefing, resolveInput } from "./pipeline/manual";
import { evaluateOutcomes, outcomeScorecard } from "./pipeline/outcomes";
import { runRulesBriefing } from "./pipeline/rules";
import { migrate } from "./storage/migrate";
import { saveBriefing, serviceClient } from "./storage/supabase";
import { buildBriefing, type TelegramProfile } from "./telegram/briefing";
import {
  buildClosePrompt,
  buildIdeaScores,
  buildLeagues,
  buildLocks,
  buildOrders,
  buildResult,
  buildStats,
  buildStrategies,
  buildWeek,
} from "./telegram/commands";
import { buildAlerts } from "./telegram/alerts";
import { runTelegramBot } from "./telegram/bot";
import { buildPatterns } from "./telegram/patterns";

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

  if (snapshot.strategies) printSignals(snapshot.strategies);
  printContext(snapshot);
  printWarnings(snapshot.warnings);
  console.log(`\nReporte completo: ${await saveReport("scan", snapshot)}`);
}

const EVIDENCE_LABEL: Record<EvidenceLevel, string> = {
  solida: "sólida",
  debil: "débil",
  negativa: "negativa",
  insuficiente: "insuficiente",
};

const monthYear = (ms: number) => new Date(ms).toISOString().slice(0, 7);

function printSignals(report: StrategyReport): void {
  console.log("\nSeñales de hoy de las estrategias");
  if (report.signals.length === 0) console.log("  Ninguna estrategia da señal hoy.");
  for (const s of report.signals) {
    const status = s.accepted ? "✓ se usa" : `✗ ${s.rejection}`;
    console.log(
      `  ${s.symbol.padEnd(12)} ${s.direction === "long" ? "Long " : "Short"} ${STRATEGIES[s.strategy].name.padEnd(24)} entrada ${fmtPrice(s.entry)} · stop ${fmtPrice(s.stop)} · objetivo ${fmtPrice(s.target)}`,
    );
    console.log(`    ${s.reason} ${status}`);
  }
  if (report.filtered.length > 0) {
    console.log("\nMonedas que hoy no sirven para las estrategias");
    for (const f of report.filtered) console.log(`  ${f.baseAsset}: ${f.reasons.map((r) => r.detail).join(" ")}`);
  }
}

/** Prueba las estrategias con el pasado y muestra el reporte (como el backtesting de freqtrade). */
async function strategiesCommand(args: readonly string[]): Promise<void> {
  // --universo BTC,ETH,...: las mismas monedas de otra prueba, para comparar con el mismo grupo.
  const fixed = flagValue(args, "--universo")
    ?.split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .map((s) => (s.endsWith("USDT") ? s : `${s}USDT`));
  const { report, warnings } = await collectStrategyReport(config.universeSize, log, fixed);
  const coinArg = flagValue(args, "--moneda")?.toUpperCase().replace(/USDT$/, "");

  console.log(
    `\nEstrategias con reglas · velas diarias de ${report.coins} monedas, de ${monthYear(report.from)} a ${monthYear(report.to)}`,
  );
  console.log("(con comisiones de 0,05 % por lado y el funding de cada período; resultados sin apalancamiento, en % del precio)\n");
  console.log(
    table(
      ["Estrategia", "Ops", "Acierto", "Prom./op.", "Factor", "Esperanza", "SQN", "Peor racha", "Último año", "Evidencia"],
      report.summaries.map((s) => [
        STRATEGIES[s.strategy].name,
        String(s.stats.trades),
        `${fmtNum(s.stats.winRatePct, 1)}%`,
        fmtPct(s.stats.avg),
        fmtNum(s.stats.profitFactor, 2),
        s.stats.expectancyR === null ? "n/d" : `${fmtNum(s.stats.expectancyR, 2)} R`,
        fmtNum(s.stats.sqn, 2),
        String(s.stats.maxLossStreak),
        `${fmtPct(s.lastYear.avg)} (${s.lastYear.trades})`,
        EVIDENCE_LABEL[s.evidence],
      ]),
    ),
  );

  const variantTable = (title: string, pick: (s: StrategySummary) => StrategyVariant | undefined) => {
    console.log(`\n${title}`);
    console.log(
      table(
        ["Estrategia", "Ops", "Acierto", "Prom./op.", "Factor", "Peor racha", "Último año", "Evidencia", "Cambio por op.", "Portafolio", "Peor caída"],
        report.summaries.flatMap((s) => {
          const v = pick(s);
          if (!v) return [];
          // El portafolio de 10.000 US$ con la variante, contra el de la estrategia como está.
          const vs = (variant: number | undefined, base: number | undefined, fmt: (x: number) => string) =>
            variant === undefined ? "n/d" : base === undefined ? fmt(variant) : `${fmt(variant)} (${fmt(base)})`;
          const change = v.stats.avg !== null && s.stats.avg !== null ? v.stats.avg - s.stats.avg : null;
          return [
            [
              STRATEGIES[s.strategy].name,
              String(v.stats.trades),
              `${fmtNum(v.stats.winRatePct, 1)}%`,
              fmtPct(v.stats.avg),
              fmtNum(v.stats.profitFactor, 2),
              String(v.stats.maxLossStreak),
              `${fmtPct(v.lastYear.avg)} (${v.lastYear.trades})`,
              EVIDENCE_LABEL[v.evidence],
              fmtPct(change),
              vs(v.portfolio?.totalReturnPct, s.portfolio?.totalReturnPct, (x) => fmtPct(x, 0)),
              vs(v.portfolio?.maxDrawdownPct, s.portfolio?.maxDrawdownPct, (x) => `${fmtNum(x, 0)}%`),
            ],
          ];
        }),
      ),
    );
  };
  variantTable("Con el objetivo que se acerca con el tiempo (desde 1/3 del plazo pide la mitad y desde 2/3, salir sin pérdida)", (s) => s.shrinkingTarget);
  variantTable("Tomando la mitad al ganar lo que arriesga (1R) y el resto con el stop en la entrada (salidas por etapas)", (s) => s.partialTakeProfit);
  variantTable("Sólo a favor de BTC (longs con BTC sobre su media de 200 días, shorts bajo ella; como los informative pairs de freqtrade)", (s) => s.btcFilter);

  for (const direction of ["long", "short"] as const) {
    console.log(`\nSegún el sentimiento del día de la señal (Fear & Greed): ${direction === "long" ? "longs" : "shorts"}, promedio por operación (operaciones)`);
    console.log(
      table(
        ["Estrategia", "Miedo extremo", "Miedo", "Neutral", "Codicia", "Codicia extrema"],
        report.summaries.flatMap((s) =>
          s.bySentiment
            ? [
                [
                  STRATEGIES[s.strategy].name,
                  ...SENTIMENT_BUCKETS.map((bucket) => {
                    const row = s.bySentiment!.find((r) => r.bucket === bucket && r.direction === direction);
                    return row && row.trades > 0 ? `${fmtPct(row.avgPct)} (${row.trades})` : "—";
                  }),
                ],
              ]
            : [],
        ),
      ),
    );
  }

  console.log("\n¿Cuánto arriesgar por operación? Probabilidad de caer 30 % / 50 % en las próximas 100 operaciones (riesgo de ruina de Van Tharp, tramos de 10 seguidas)");
  console.log(
    table(
      ["Estrategia", ...RUIN_RISK_LEVELS.map((risk) => `${fmtNum(risk, 1)} % por op.`)],
      report.summaries.flatMap((s) =>
        s.ruin
          ? [
              [
                STRATEGIES[s.strategy].name,
                ...s.ruin.map((row) => row.drawdownOdds.map((o) => `${fmtNum(o.probabilityPct, 0)} %`).join(" / ")),
              ],
            ]
          : [],
      ),
    ),
  );

  console.log("\nSi la hubieras seguido con 10.000 US$ (hasta 5 operaciones a la vez, reinvirtiendo, sin apalancamiento)");
  console.log(
    table(
      ["Estrategia", "Terminaría con", "Total", "Rango (sorteos)", "Por año", "Peor caída", "Operaciones", "No cupieron", "BTC mantenido"],
      report.summaries.flatMap((s) => {
        const p = s.portfolio;
        if (!p) return [];
        return [
          [
            STRATEGIES[s.strategy].name,
            `${fmtNum(p.endEquity, 0)} US$`,
            fmtPct(p.totalReturnPct, 1),
            p.range ? `${fmtPct(p.range.minReturnPct, 0)} a ${fmtPct(p.range.maxReturnPct, 0)}` : "n/d",
            p.cagrPct === null ? "n/d" : fmtPct(p.cagrPct, 1),
            `-${fmtNum(p.maxDrawdownPct, 1)}%`,
            String(p.taken),
            String(p.skipped),
            p.btcHoldPct === null ? "n/d" : fmtPct(p.btcHoldPct, 1),
          ],
        ];
      }),
    ),
  );

  const brakes = DEFAULT_PROTECTIONS;
  console.log(
    `\nEl mismo portafolio con los frenos por defecto (${brakes.stopStreak} stops en ${brakes.stopWindowHours} h, caída de ${brakes.maxDrawdownPct} % en ${brakes.drawdownWindowDays} días, enfriamiento de ${brakes.cooldownHours} h, moneda perdedora; pausas de ${brakes.pauseHours} h)`,
  );
  console.log(
    table(
      ["Estrategia", "Total sin frenos", "Total con frenos", "Peor caída sin", "Peor caída con", "Frenadas", "Terminó mejor", "Caída menor"],
      report.summaries.flatMap((s) => {
        const p = s.portfolio;
        const b = p?.protections;
        if (!p || !b) return [];
        return [
          [
            STRATEGIES[s.strategy].name,
            fmtPct(p.totalReturnPct, 1),
            fmtPct(b.totalReturnPct, 1),
            `-${fmtNum(p.maxDrawdownPct, 1)}%`,
            `-${fmtNum(b.maxDrawdownPct, 1)}%`,
            String(b.blocked),
            `${b.betterReturnRuns} de ${b.runs}`,
            `${b.lowerDrawdownRuns} de ${b.runs}`,
          ],
        ];
      }),
    ),
  );

  console.log(
    "\n¿Suerte o señal? La misma estrategia con sus salidas, entrando en días al azar (como la Rule Significance Testing de Jesse). La certeza cuenta juntas las operaciones de una misma semana, y es la que decide si da ideas",
  );
  console.log(
    table(
      ["Estrategia", "Por operación", "Al azar (medio)", "Al azar (90 de 100)", "Sorteos", "Certeza (semanas)", "Sin su mejor moneda", "Peor racha", "Racha 95/100", "Caída real", "Caída 95/100"],
      report.summaries.flatMap((s) => {
        const g = s.significance;
        const m = s.shuffle;
        const o = s.outliers;
        if (!g) return [];
        return [
          [
            STRATEGIES[s.strategy].name,
            fmtPct(g.strategyAvgPct),
            fmtPct(g.randomAvgPct.p50),
            `${fmtPct(g.randomAvgPct.p5)} a ${fmtPct(g.randomAvgPct.p95)}`,
            `${g.beatsRuns} de ${g.runs}`,
            g.confidencePct === undefined ? "n/d" : `${fmtNum(g.confidencePct, 0)} de 100 (${g.periods ?? "?"})`,
            o ? `${o.bestCoin} (${o.bestCoinTrades}): ${o.withoutBestCoinAvgPct === null ? "n/d" : fmtPct(o.withoutBestCoinAvgPct)}` : "n/d",
            m ? String(m.lossStreak.actual) : "n/d",
            m ? String(m.lossStreak.p95) : "n/d",
            m ? `-${fmtNum(m.drawdownPct.actual, 1)}%` : "n/d",
            m ? `-${fmtNum(m.drawdownPct.p95, 1)}%` : "n/d",
          ],
        ];
      }),
    ),
  );

  console.log("\nSensibilidad: ¿gana sólo con sus números exactos? (stop y objetivo un 25 % más cerca o más lejos)");
  for (const s of report.summaries) {
    const cells = s.sensitivity ?? [];
    if (cells.length === 0) continue;
    const winners = cells.filter((c) => (c.avgPct ?? 0) > 0).length;
    const avgs = cells.map((c) => c.avgPct ?? 0);
    console.log(
      `  ${STRATEGIES[s.strategy].name.padEnd(24)} gana en ${winners} de ${cells.length} combinaciones · promedio por operación de ${fmtPct(Math.min(...avgs))} a ${fmtPct(Math.max(...avgs))}`,
    );
  }

  const years = [...new Set(report.summaries.flatMap((s) => s.years.map((y) => y.year)))].sort();
  console.log("\nPromedio por operación en cada año (entre paréntesis, cuántas operaciones)");
  console.log(
    table(
      ["Estrategia", ...years.map(String)],
      report.summaries.map((s) => [
        STRATEGIES[s.strategy].name,
        ...years.map((year) => {
          const y = s.years.find((x) => x.year === year);
          return y ? `${fmtPct(y.avgPct)} (${y.trades})` : "-";
        }),
      ]),
    ),
  );

  if (coinArg) {
    const runs = report.runs.filter((r) => r.baseAsset === coinArg);
    if (runs.length === 0) {
      console.log(`\n${coinArg} no está entre las monedas probadas.`);
    } else {
      console.log(`\n${coinArg}: cada estrategia en esta moneda (comparado con comprar y mantener: ${fmtPct(runs[0]!.buyHoldPct, 1)})`);
      console.log(
        table(
          ["Estrategia", "Ops", "Acierto", "Prom./op.", "Factor", "Reinvirtiendo", "Peor caída", "Evidencia"],
          runs.map((r) => [
            STRATEGIES[r.strategy].name,
            String(r.stats.trades),
            `${fmtNum(r.stats.winRatePct, 1)}%`,
            fmtPct(r.stats.avg),
            fmtNum(r.stats.profitFactor, 2),
            fmtPct(r.compounded.totalReturnPct, 1),
            `-${fmtNum(r.compounded.maxDrawdownPct, 1)}%`,
            EVIDENCE_LABEL[r.evidence],
          ]),
        ),
      );
      for (const r of runs) {
        const last = r.trades.slice(-5);
        if (last.length === 0) continue;
        console.log(`\n  Últimas operaciones de ${STRATEGIES[r.strategy].name}`);
        for (const t of last) {
          console.log(
            `    ${new Date(t.entryTime).toISOString().slice(0, 10)} ${t.direction.padEnd(5)} ${fmtPrice(t.entryPrice)} → ${fmtPrice(t.exitPrice)} (${t.reason}, ${t.bars} días) ${fmtPct(t.returnPct)}`,
          );
        }
      }
    }
  }

  printPatterns(report);
  printSignals(report);
  printWarnings(warnings);
  console.log(`\nReporte completo: ${await saveReport("estrategias", report)}`);
}

/** Los patrones de velas y banderas: si le ganan al azar y cuáles aparecieron en los últimos días. */
function printPatterns(report: StrategyReport): void {
  const patterns = report.patterns;
  if (!patterns) return;
  const { study, recent } = patterns;
  const beats = (x: number | null) => (x === null ? "n/d" : `${fmtNum(x, 0)} de 100`);
  console.log(
    `\nPatrones de velas y banderas: ¿le ganan al azar? (${study.coins} monedas, ${study.days} días; a ${study.mainHorizon} días, contra días al azar de la misma moneda)`,
  );
  console.log(
    table(
      ["Patrón", "Veces", "Acierto (azar)", "Promedio (azar)", "Le gana al azar", "1.ª mitad", "2.ª mitad", "Veredicto"],
      study.stats.map((s) => {
        const main = s.horizons.find((h) => h.days === study.mainHorizon)!;
        return [
          patternName(s.id),
          String(s.occurrences),
          `${fmtNum(main.hitRatePct, 0)}% (${main.baseHitRatePct === null ? "n/d" : `${fmtNum(main.baseHitRatePct, 0)}%`})`,
          `${fmtPct(main.avgPct)} (${fmtPct(main.baseAvgPct)})`,
          beats(main.beatsRandomPct),
          beats(s.halves[0]?.beatsRandomPct ?? null),
          beats(s.halves[1]?.beatsRandomPct ?? null),
          PATTERN_VERDICT_LABEL[s.verdict],
        ];
      }),
    ),
  );
  for (const s of study.stats) {
    if (!s.byDirection) continue;
    const parts = s.byDirection.map(
      (d) =>
        `${d.direction === "long" ? "alcistas" : "bajistas"} ${d.occurrences} veces, ${fmtPct(d.avgPct)} (al azar ${fmtPct(d.baseAvgPct)}), le gana en ${beats(d.beatsRandomPct)}`,
    );
    console.log(`  ${patternName(s.id)} por dirección: ${parts.join(" · ")}`);
  }
  if (recent.length === 0) {
    console.log(`\nNo hubo patrones en los últimos ${RECENT_PATTERN_DAYS} días.`);
    return;
  }
  const verdictOf = new Map(study.stats.map((s) => [s.id, s.verdict]));
  console.log(`\nPatrones de los últimos ${RECENT_PATTERN_DAYS} días (en las monedas que sirven)`);
  console.log(
    table(
      ["Moneda", "Patrón", "Anticipa", "Vela", "Desde entonces", "El patrón"],
      recent.map((r) => [
        r.baseAsset,
        patternName(r.id),
        r.direction === "long" ? "subida" : "bajada",
        new Date(r.time).toISOString().slice(0, 10),
        r.age === 0 ? "—" : fmtPct(r.sincePct),
        PATTERN_VERDICT_LABEL[verdictOf.get(r.id) ?? "pocos"],
      ]),
    ),
  );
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

function flagValue(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

/** Crea la plantilla para escribir un briefing a mano a partir de la última foto del mercado. */
async function templateCommand(args: readonly string[]): Promise<void> {
  const reportFile = flagValue(args, "--snapshot") ? resolveInput(flagValue(args, "--snapshot")!) : await latestScanReport();
  const snapshot = await loadSnapshot(reportFile);
  const dir = path.join(ROOT_DIR, "apps", "engine", "manual");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `plantilla-${snapshot.takenAt.slice(0, 10)}.json`);
  await writeFile(file, JSON.stringify(manualTemplate(snapshot, reportFile), null, 2), "utf8");
  console.log(`Plantilla creada con ${snapshot.assets.length} monedas de la foto del ${snapshot.takenAt}:`);
  console.log(`  ${path.relative(ROOT_DIR, file)}`);
  console.log("Complétala y luego: npm run briefing:importar -- <archivo>");
}

/** Importa un briefing escrito a mano (mismo formato que la IA) sin usar la API. */
async function importCommand(args: readonly string[]): Promise<void> {
  const input = args.find((a) => !a.startsWith("--") && a !== flagValue(args, "--snapshot"));
  if (!input) throw new Error("Indica el archivo a importar: npm run briefing:importar -- apps/engine/manual/mi-briefing.json");
  const manual = parseManualBriefing(JSON.parse(await readFile(resolveInput(input), "utf8")));
  const reportFile = flagValue(args, "--snapshot") ? resolveInput(flagValue(args, "--snapshot")!) : await latestScanReport();
  log(`Usando la foto del mercado ${path.relative(ROOT_DIR, reportFile)}`);
  const result = buildManualBriefing(manual, await loadSnapshot(reportFile), config.maxIdeaLeverage);
  await finishBriefing("manual", result, args);
}

const SOURCE_LABEL: Record<string, string> = { ia: "IA", manual: "Análisis escrito a mano", reglas: "Reglas simples" };

/** Evalúa las ideas publicadas con el precio real y muestra cuánto acertó cada fuente. */
async function outcomesCommand(): Promise<void> {
  const db = serviceClient();
  const run = await evaluateOutcomes(db, { log });
  console.log(
    `Ideas revisadas: ${run.evaluated} · terminadas ahora: ${run.finished} · ${Object.entries(run.byStatus)
      .map(([status, n]) => `${status} ${n}`)
      .join(" · ")}`,
  );
  const scores = await outcomeScorecard(db);
  console.log("\nCómo les fue a las ideas de los últimos 45 días (cada idea una vez aunque salga en varios briefings; sin apalancamiento, con comisiones)");
  console.log(
    table(
      ["Fuente", "Ideas", "Entraron", "Abiertas", "Terminadas", "Acierto", "Promedio"],
      scores.map((s) => [
        isStrategyId(s.source) ? STRATEGIES[s.source].name : (SOURCE_LABEL[s.source] ?? s.source),
        String(s.ideas),
        String(s.entered),
        String(s.open),
        String(s.closed),
        s.winRatePct === null ? "n/d" : `${fmtNum(s.winRatePct, 0)}%`,
        fmtPct(s.avgResultPct),
      ]),
    ),
  );
}

async function portfolioCycle(): Promise<void> {
  const summary = await syncPortfolios(serviceClient());
  const time = new Date().toLocaleTimeString("es");
  console.log(
    `[${time}] Órdenes ejecutadas: ${summary.executed.length} · esperando su precio: ${summary.waiting.length} · vencidas: ${summary.expired.length} · ` +
      `rechazadas: ${summary.rejected.length} · cerradas: ${summary.closed.length} · stops movidos: ${summary.stopsMoved.length} · ` +
      `objetivos acercados: ${summary.targetsMoved.length} · ` +
      `funding aplicado: ${summary.funding.length} · actualizadas: ${summary.updated} · balances guardados: ${summary.snapshots}`,
  );
  for (const r of summary.rejected) console.log(`  Rechazada ${r.orderId.slice(0, 8)}: ${r.reason}`);
  for (const c of summary.closed) console.log(`  ${c.symbol} cerrada por ${c.reason}: ${c.pnl >= 0 ? "+" : ""}${c.pnl} US$`);
  for (const s of summary.stopsMoved) console.log(`  ${s.symbol}: stop ${s.kind === "entrada" ? "a la entrada" : "móvil"} en ${fmtPrice(s.stop)}`);
  for (const t of summary.targetsMoved) console.log(`  ${t.symbol}: objetivo acercado a ${fmtPrice(t.target)}`);
  for (const f of summary.funding) console.log(`  ${f.symbol}: funding ${f.amount >= 0 ? "+" : ""}${f.amount} US$`);
}

/**
 * Revisa el portafolio simulado: ejecuta órdenes pendientes y cierra posiciones por stop,
 * objetivo o liquidación. Con --vigilar repite cada minuto (para dejarlo corriendo en un servidor).
 */
async function portfolioCommand(args: readonly string[]): Promise<void> {
  if (!args.includes("--vigilar")) return portfolioCycle();
  const everyMs = Number(flagValue(args, "--cada") ?? 60) * 1000;
  console.log(`Vigilando el portafolio cada ${everyMs / 1000} segundos. Ctrl+C para detener.`);
  for (;;) {
    try {
      await portfolioCycle();
    } catch (error) {
      console.error(`  Error en el ciclo: ${error instanceof Error ? error.message : String(error)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

/**
 * El bot de Telegram (vincula cuentas, responde comandos, avisa cierres y manda el briefing).
 * Con --vista-previa --email <correo> guarda en reports/telegram/ lo que le mandaría a ese
 * usuario, sin enviar nada.
 */
async function telegramCommand(args: readonly string[]): Promise<void> {
  if (!args.includes("--vista-previa")) return runTelegramBot(log);
  const email = flagValue(args, "--email");
  if (!email) throw new Error("Indica el usuario: npm run telegram -- --vista-previa --email ana@tradex.test");
  const db = serviceClient();
  const { data: users, error } = await db.auth.admin.listUsers();
  if (error) throw new Error(`No se pudieron leer los usuarios: ${error.message}`);
  const user = users.users.find((u) => u.email === email);
  if (!user) throw new Error(`No existe un usuario con el correo ${email}`);
  const { data: prefs } = await db
    .from("trader_profiles")
    .select("user_id, mode, max_risk, timezone, excluded_symbols")
    .eq("user_id", user.id)
    .single();
  const profile = { ...(prefs as Omit<TelegramProfile, "telegram_chat_id">), telegram_chat_id: 0 };
  const messages = await buildBriefing(db, profile);
  const dir = path.join(config.reportsDir, "telegram");
  // Sin restos de una vista previa anterior (que pudo tener más mensajes).
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  let n = 0;
  for (const message of messages) {
    n++;
    if (message.photo) {
      await writeFile(path.join(dir, `${n}-grafico.png`), message.photo.png);
      await writeFile(path.join(dir, `${n}-grafico.txt`), message.photo.caption, "utf8");
    } else if (message.html) {
      await writeFile(path.join(dir, `${n}-mensaje.txt`), message.html, "utf8");
    }
  }
  // Lo que responderían los comandos, para revisarlos sin mandar nada.
  const [result, week, leagues, stats, locks, ideaScores, orders, close, strategies, alerts, patterns] = await Promise.all([
    buildResult(db, profile),
    buildWeek(db, profile),
    buildLeagues(db, profile, config.siteUrl),
    buildStats(db, profile),
    buildLocks(db, profile, config.siteUrl),
    buildIdeaScores(db),
    buildOrders(db, profile),
    buildClosePrompt(db, profile),
    buildStrategies(db),
    buildAlerts(db, profile),
    buildPatterns(db, config.siteUrl),
  ]);
  await writeFile(path.join(dir, "comando-resultado.txt"), result.map((m) => m.html ?? "").join("\n\n"), "utf8");
  await writeFile(path.join(dir, "comando-semana.txt"), week.map((m) => m.html ?? "").join("\n\n"), "utf8");
  await writeFile(path.join(dir, "comando-liga.txt"), leagues.map((m) => m.html ?? "").join("\n\n"), "utf8");
  await writeFile(path.join(dir, "comando-estadisticas.txt"), stats.map((m) => m.html ?? "").join("\n\n"), "utf8");
  await writeFile(path.join(dir, "comando-frenos.txt"), locks.map((m) => m.html ?? "").join("\n\n"), "utf8");
  await writeFile(path.join(dir, "comando-ideas.txt"), ideaScores.map((m) => m.html ?? "").join("\n\n"), "utf8");
  await writeFile(path.join(dir, "comando-ordenes.txt"), `${orders.html}\n\n${JSON.stringify(orders.keyboard ?? null, null, 2)}`, "utf8");
  await writeFile(path.join(dir, "comando-cerrar.txt"), `${close.html}\n\n${JSON.stringify(close.keyboard ?? null, null, 2)}`, "utf8");
  await writeFile(path.join(dir, "comando-estrategias.txt"), strategies.map((m) => m.html ?? "").join("\n\n"), "utf8");
  await writeFile(path.join(dir, "comando-alertas.txt"), `${alerts.html}\n\n${JSON.stringify(alerts.keyboard ?? null, null, 2)}`, "utf8");
  await writeFile(path.join(dir, "comando-patrones.txt"), patterns.map((m) => m.html ?? "").join("\n\n"), "utf8");
  console.log(`Vista previa: ${messages.length} mensajes del briefing y 11 comandos en ${path.relative(ROOT_DIR, dir)}`);
}

function printHelp(): void {
  console.log(`Uso:
  npm run scan                       Datos de mercado e indicadores, sin IA ni base de datos
  npm run estrategias                Prueba las estrategias con el pasado y muestra las señales de hoy (sin IA)
  npm run estrategias -- --moneda SOL   Lo mismo, con el detalle de una moneda
  npm run resultados                 Evalúa las ideas publicadas con el precio real y compara las fuentes
  npm run briefing                   Briefing completo con IA (y lo guarda en Supabase si está configurado)
  npm run briefing -- --dry-run      Briefing completo sin guardar en la base de datos
  npm run briefing -- --modes=hibrido,tecnico
  npm run briefing:reglas            Briefing sin IA, con reglas simples (gratis, para pruebas)
  npm run briefing:plantilla         Plantilla para escribir un briefing a mano con la última foto del mercado
  npm run briefing:importar -- <archivo.json>   Importa un briefing escrito a mano (sin usar la API)
  npm run portafolio                 Ejecuta órdenes y revisa stops, objetivos y liquidaciones
  npm run portafolio:vigilar         Lo mismo, cada minuto, hasta detenerlo con Ctrl+C
  npm run telegram                   El bot de Telegram: avisos, briefing a tu hora y comandos
  npm run telegram -- --vista-previa --email <correo>   Guarda lo que mandaría, sin enviar
  npm run db:migrate                 Crea o actualiza las tablas en Supabase`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "scan":
      return scanCommand();
    case "estrategias":
      return strategiesCommand(args);
    case "resultados":
      return outcomesCommand();
    case "briefing":
      return briefingCommand(args);
    case "reglas":
      return rulesCommand(args);
    case "plantilla":
      return templateCommand(args);
    case "importar":
      return importCommand(args);
    case "portafolio":
      return portfolioCommand(args);
    case "telegram":
      return telegramCommand(args);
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

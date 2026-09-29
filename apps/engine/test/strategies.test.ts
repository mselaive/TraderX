import { describe, expect, it } from "vitest";
import { STRATEGY_IDS, outcomeStats, recentPatterns, validateIdeaGeometry, type AssetAnalysis, type Candle, type IdeaDraft } from "@tradex/core";
import { screenPair } from "../src/market/filters";
import type { AssetSnapshot } from "../src/market/snapshot";
import { hybridDrafts, technicalDrafts, withStrategySupport, type AnalyzedAsset } from "../src/pipeline/ideas";
import {
  MIN_HISTORY_DAYS,
  buildStrategyReport,
  randomEntryRejection,
  strategyIdeaDrafts,
  type CoinRun,
  type StrategyReport,
  type StrategySummary,
  type TodaySignal,
} from "../src/pipeline/strategies";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 8, 29);

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function market(length: number, seed: number): Candle[] {
  const next = random(seed);
  const start = NOW - length * DAY;
  const candles: Candle[] = [];
  let price = 100;
  let drift = 0;
  for (let i = 0; i < length; i++) {
    if (i % 50 === 0) drift = (next() - 0.5) * 0.014;
    const open = price;
    const close = Math.max(1, open * (1 + drift + (next() - 0.5) * 0.06));
    const quoteVolume = 1e6 * (0.5 + next() * (next() > 0.92 ? 4 : 1));
    candles.push({
      openTime: start + i * DAY,
      closeTime: start + (i + 1) * DAY - 1,
      open,
      high: Math.max(open, close) * (1 + next() * 0.02),
      low: Math.min(open, close) * (1 - next() * 0.02),
      close,
      volume: quoteVolume / close,
      quoteVolume,
    });
    price = close;
  }
  return candles;
}

describe("filtros de monedas", () => {
  const base = { symbol: "QUSDT", baseAsset: "Q", onboardDate: null, deliveryDate: null, atrPct: 4, change24hPct: 3 };

  it("deja pasar una moneda normal", () => {
    expect(screenPair(base, NOW).reasons).toEqual([]);
  });

  it("descarta monedas nuevas, por salir de Binance, muy volátiles o con un movimiento extremo", () => {
    const verdict = screenPair({ ...base, onboardDate: NOW - 12 * DAY, deliveryDate: NOW + 10 * DAY, atrPct: 15, change24hPct: -31 }, NOW);
    expect(verdict.reasons.map((r) => r.key)).toEqual(["nueva", "deslistado", "volatil", "movimiento"]);
    expect(verdict.reasons[0]!.detail).toContain("12 días");
  });
});

describe("reporte de estrategias", () => {
  const coin = (symbol: string, candles: Candle[], reasons: Array<{ key: "movimiento"; detail: string }> = []) => ({
    symbol,
    baseAsset: symbol.replace("USDT", ""),
    candles,
    funding: [],
    lastPrice: candles.at(-1)?.close ?? 100,
    verdict: { symbol, baseAsset: symbol.replace("USDT", ""), reasons },
  });
  /** Termina con 6 días de subida y un doji: un patrón en la última vela, seguro. */
  const withDoji = (candles: Candle[]): Candle[] => {
    const out = [...candles];
    for (let k = 0; k < 7; k++) {
      const last = out.at(-1)!;
      const open = last.close;
      const doji = k === 6;
      const close = doji ? open * 1.0005 : open * 1.03;
      out.push({
        ...last,
        openTime: last.openTime + DAY,
        closeTime: last.closeTime + DAY,
        open,
        close,
        high: Math.max(open, close) * (doji ? 1.04 : 1.005),
        low: Math.min(open, close) * (doji ? 0.96 : 0.995),
      });
    }
    return out;
  };
  const report = buildStrategyReport(
    [coin("AAAUSDT", market(900, 3)), coin("BBBUSDT", market(900, 11)), coin("NEWUSDT", withDoji(market(100, 5)))],
    NOW,
  );

  it("mide los patrones en todas las monedas, pero los recientes sólo en las que hoy sirven", () => {
    expect(report.patterns?.study.coins).toBe(3);
    // La moneda nueva tiene un doji en su última vela, pero la prueba la filtra por poca historia.
    expect(recentPatterns("NEWUSDT", "NEW", withDoji(market(100, 5))).some((p) => p.id === "doji")).toBe(true);
    expect(report.filtered.map((f) => f.symbol)).toContain("NEWUSDT");
    expect(report.patterns?.recent.some((p) => p.symbol === "NEWUSDT")).toBe(false);
  });

  it("prueba todas las estrategias en cada moneda con historia suficiente", () => {
    expect(report.summaries.map((s) => s.strategy)).toEqual([...STRATEGY_IDS]);
    expect(report.runs).toHaveLength(2 * STRATEGY_IDS.length);
    expect(report.coins).toBe(2);
    for (const run of report.runs) expect(run.trades.length).toBeLessThanOrEqual(50);
  });

  it("deja fuera las monedas sin historia suficiente, explicando por qué", () => {
    const filtered = report.filtered.find((f) => f.symbol === "NEWUSDT");
    expect(filtered?.reasons[0]!.detail).toContain(String(MIN_HISTORY_DAYS));
  });

  it("el resultado de cada estrategia suma las operaciones de todas las monedas", () => {
    for (const summary of report.summaries) {
      const runs = report.runs.filter((r) => r.strategy === summary.strategy);
      expect(summary.stats.trades).toBe(runs.reduce((sum, r) => sum + r.stats.trades, 0));
      expect(summary.years.reduce((sum, y) => sum + y.trades, 0)).toBe(summary.stats.trades);
    }
  });

  it("cada estrategia trae la prueba contra el azar, qué aguantar y si depende de una moneda", () => {
    for (const summary of report.summaries) {
      if (summary.stats.trades < 2) continue;
      // Hasta 40 sorteos: los que no alcanzaron a entrar ni una vez no cuentan.
      expect(summary.significance?.runs).toBeGreaterThan(0);
      expect(summary.significance?.runs).toBeLessThanOrEqual(40);
      expect(summary.shuffle?.runs).toBe(1000);
      expect(["AAA", "BBB"]).toContain(summary.outliers?.bestCoin);
    }
  });

  it("una estrategia que no le gana al azar no da ideas, y se explica por qué", () => {
    const test = (beatsRuns: number) => ({ runs: 40, beatsRuns, strategyAvgPct: 0.2, randomAvgPct: { p5: -1, p50: 0, p95: 1 }, randomTrades: 100 });
    const stats = outcomeStats([{ value: 1 }, { value: -0.5 }]);
    expect(randomEntryRejection({ strategy: "rebote-bandas", stats, significance: test(24) })).toContain("le gana en 24 de 40 sorteos");
    expect(randomEntryRejection({ strategy: "ruptura", stats, significance: test(40) })).toBeNull();
    // Justo en el límite (80%) todavía da ideas; los reportes anteriores a la prueba, también.
    expect(randomEntryRejection({ strategy: "cruce-medias", stats, significance: test(32) })).toBeNull();
    expect(randomEntryRejection({ strategy: "cruce-medias", stats, significance: undefined })).toBeNull();
    // Le gana al azar, pero todo lo que gana viene de una moneda: tampoco da ideas.
    const outliers = (without: number | null) => ({ bestCoin: "LTC", bestCoinTrades: 10, withoutBestCoinAvgPct: without, bestTradePct: 35, withoutBestTradeAvgPct: 0.1 });
    expect(randomEntryRejection({ strategy: "rebote-bandas", stats, significance: test(32), outliers: outliers(-0.08) })).toContain("viene de LTC");
    expect(randomEntryRejection({ strategy: "rebote-bandas", stats, significance: test(32), outliers: outliers(0.3) })).toBeNull();
    // Con la certeza agrupada por semana, decide ella (no los sorteos, que tratan cada operación como independiente).
    const withConfidence = (beatsRuns: number, confidencePct: number) => ({ ...test(beatsRuns), confidencePct, periods: 60 });
    expect(randomEntryRejection({ strategy: "rebote-bandas", stats, significance: withConfidence(32, 66) })).toContain(
      "contando juntas las operaciones de una misma semana, le gana en 66 de cada 100 casos",
    );
    expect(randomEntryRejection({ strategy: "ruptura", stats, significance: withConfidence(24, 93.5) })).toBeNull();
    // Justo en el límite (80 de 100, redondeado como se muestra) todavía da ideas.
    expect(randomEntryRejection({ strategy: "cruce-medias", stats, significance: withConfidence(40, 79.6) })).toBeNull();
    expect(randomEntryRejection({ strategy: "cruce-medias", stats, significance: withConfidence(40, 79.4) })).toContain("79 de cada 100");
    for (const signal of report.signals) {
      const summary = report.summaries.find((s) => s.strategy === signal.strategy)!;
      if (randomEntryRejection(summary) && summary.evidence !== "negativa" && summary.evidence !== "insuficiente") {
        expect(signal.accepted).toBe(false);
      }
    }
  });

  it("una moneda filtrada no genera ideas aunque tenga señal", () => {
    const candles = market(900, 3);
    const filteredReport = buildStrategyReport([coin("AAAUSDT", candles, [{ key: "movimiento", detail: "Subió 40% en 24 horas." }])], NOW);
    for (const signal of filteredReport.signals) {
      expect(signal.accepted).toBe(false);
      expect(signal.rejection).toContain("Subió 40%");
    }
  });
});

// Un reporte armado a mano para probar cómo se convierten las señales en ideas.
function handmadeReport(signals: TodaySignal[]): StrategyReport {
  const stats = outcomeStats([...Array(12).fill({ value: 3, r: 1.5 }), ...Array(8).fill({ value: -2, r: -1 })]);
  const summary = (strategy: TodaySignal["strategy"]): StrategySummary => ({
    strategy,
    coins: 20,
    stats,
    lastYear: stats,
    years: [],
    evidence: "solida",
    buyHoldMedianPct: 10,
  });
  const run = (s: TodaySignal): CoinRun => ({
    strategy: s.strategy,
    symbol: s.symbol,
    baseAsset: s.baseAsset,
    candles: 1500,
    from: NOW - 1200 * DAY,
    to: NOW,
    stats,
    lastYear: stats,
    compounded: { totalReturnPct: 25, maxDrawdownPct: 12 },
    buyHoldPct: 40,
    years: [],
    evidence: "solida",
    trades: [],
    open: null,
  });
  return {
    generatedAt: new Date(NOW).toISOString(),
    timeframe: "1d",
    from: NOW - 1200 * DAY,
    to: NOW,
    coins: 20,
    summaries: STRATEGY_IDS.map(summary),
    runs: signals.map(run),
    signals,
    filtered: [],
  };
}

const signal = (overrides: Partial<TodaySignal>): TodaySignal => ({
  strategy: "ruptura",
  symbol: "SOLUSDT",
  baseAsset: "SOL",
  direction: "long",
  age: 0,
  signalTime: NOW - DAY,
  entry: 100,
  stop: 92,
  target: 120,
  atr: 4,
  atrPct: 4,
  plan: { breakevenAfter: null, trailDistance: 12, trailAfter: 8, maxHoldHours: 600, targetSteps: null },
  reason: "Cerró en 100, sobre el máximo de 20 días (98), con 2 veces el volumen normal.",
  accepted: true,
  rejection: null,
  alsoAgree: [],
  ...overrides,
});

describe("ideas de las estrategias", () => {
  it("convierte cada señal aceptada en una idea válida, con su evidencia y su plan de salida", () => {
    const report = handmadeReport([signal({}), signal({ symbol: "ADAUSDT", baseAsset: "ADA", accepted: false, rejection: "no" })]);
    const drafts = strategyIdeaDrafts(report, 10);
    expect(drafts).toHaveLength(1);
    const idea = drafts[0]!;
    expect(validateIdeaGeometry(idea)).toEqual([]);
    expect(idea.entryLow).toBe(99);
    expect(idea.entryHigh).toBe(101);
    expect(idea.strategy.origin).toBe("propia");
    expect(idea.strategy.pooled.trades).toBe(20);
    expect(idea.strategy.plan.trailDistance).toBe(12);
    expect(idea.horizon).toBe("posicion");
    expect(idea.thesis).toContain("Ruptura de 20 días dio señal Long en SOL");
    expect(idea.invalidation).toContain("25 días");
  });

  it("baja el apalancamiento en monedas más volátiles", () => {
    const [calm] = strategyIdeaDrafts(handmadeReport([signal({ atrPct: 2 })]), 10);
    const [wild] = strategyIdeaDrafts(handmadeReport([signal({ atrPct: 6 })]), 10);
    expect(calm!.leverage).toBeGreaterThan(wild!.leverage);
    expect(wild!.leverage).toBe(1);
  });
});

describe("mezcla de ideas por modo", () => {
  const strategyDraft = strategyIdeaDrafts(handmadeReport([signal({})]), 10)[0]!;
  const manual = (overrides: Partial<IdeaDraft>): IdeaDraft => ({
    symbol: "BTCUSDT",
    direction: "long",
    entryLow: 99,
    entryHigh: 101,
    stop: 95,
    target1: 110,
    target2: null,
    leverage: 2,
    horizon: "swing",
    confidence: 60,
    thesis: "",
    technicalReason: "",
    fundamentalReason: "",
    invalidation: "",
    ...overrides,
  });
  const analysisFor = (bias: "alcista" | "bajista" | "neutral", confidence: number): AnalyzedAsset => ({
    asset: { symbol: "SOLUSDT" } as AssetSnapshot,
    analysis: {
      symbol: "SOLUSDT",
      technical: { bias: "neutral", confidence: 0, summary: "", signals: [], supports: [], resistances: [] },
      fundamental: { bias, confidence, summary: "Resumen de noticias.", catalysts: [], risks: [] },
      eventRisk: false,
    } satisfies AssetAnalysis,
  });

  it("en técnico manda la estrategia: el análisis sólo suma monedas sin señal", () => {
    const drafts = technicalDrafts([strategyDraft], [manual({ symbol: "SOLUSDT" }), manual({})]);
    expect(drafts.map((d) => d.symbol)).toEqual(["SOLUSDT", "BTCUSDT"]);
    expect(drafts[0]!.strategy?.origin).toBe("propia");
  });

  it("una idea del análisis que coincide con una señal queda respaldada por la estrategia", () => {
    const [supported, alone] = withStrategySupport([manual({ symbol: "SOLUSDT" }), manual({})], [strategyDraft]);
    expect((supported as { strategy?: { origin: string } }).strategy?.origin).toBe("respaldo");
    expect((alone as { strategy?: unknown }).strategy).toBeUndefined();
  });

  it("en Ambos, la señal se toma si las noticias no la contradicen con fuerza", () => {
    const withNews = (bias: "alcista" | "bajista" | "neutral", confidence: number) =>
      hybridDrafts([strategyDraft], [], new Map([["SOLUSDT", analysisFor(bias, confidence)]]));
    expect(withNews("alcista", 70)[0]!.fundamentalReason).toContain("Las noticias acompañan");
    expect(withNews("neutral", 0)[0]!.fundamentalReason).toContain("no dicen nada en contra");
    expect(withNews("bajista", 40)).toHaveLength(1);
    expect(withNews("bajista", 70)).toHaveLength(0);
  });
});

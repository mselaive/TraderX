import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROTECTIONS,
  compareProtections,
  monthlyReturns,
  simulatePortfolio,
  simulatePortfolioRange,
  type BacktestExitReason,
  type BacktestTrade,
} from "../src";

const DAY = 86_400_000;

/** Una operación de la prueba: entra el día `from`, sale el día `to` y gana `pct` %. */
function trade(symbol: string, from: number, to: number, pct: number, reason?: BacktestExitReason): BacktestTrade & { symbol: string } {
  return {
    symbol,
    direction: "long",
    signalTime: (from - 1) * DAY,
    entryTime: from * DAY,
    entryPrice: 100,
    stop: 95,
    target: 110,
    exitTime: to * DAY,
    exitPrice: 100 + pct,
    reason: reason ?? (pct >= 0 ? "objetivo" : "stop"),
    bars: to - from + 1,
    returnPct: pct,
    rMultiple: pct / 5,
    feesPct: 0,
    fundingPct: 0,
  };
}

describe("portafolio que sigue una estrategia", () => {
  it("reinvierte lo ganado: dos operaciones seguidas de +10 % con todo el portafolio dan +21 %", () => {
    const result = simulatePortfolio([trade("BTC", 0, 5, 10), trade("ETH", 6, 9, 10)], { startEquity: 10_000, maxOpen: 1 })!;
    expect(result.endEquity).toBeCloseTo(12_100, 8);
    expect(result.totalReturnPct).toBeCloseTo(21, 8);
    expect(result).toMatchObject({ taken: 2, skipped: 0, maxDrawdownPct: 0 });
  });

  it("con el máximo abierto, las señales que no caben se saltan", () => {
    const result = simulatePortfolio(
      [trade("BTC", 0, 10, 5), trade("ETH", 1, 10, 5), trade("SOL", 2, 4, 50), trade("XRP", 11, 12, 5)],
      { startEquity: 10_000, maxOpen: 2 },
    )!;
    expect(result.taken).toBe(3);
    expect(result.skipped).toBe(1);
    // BTC y ETH usan la mitad cada una: +5 % de cada mitad; XRP entra después con todo el valor / 2.
    expect(result.endEquity).toBeCloseTo(10_500 + 10_500 * 0.5 * 0.05, 8);
  });

  it("el gráfico cierra cada mes en su fecha, aunque la semana cruce de mes", () => {
    const day = (y: number, m: number, d: number) => Date.UTC(y, m, d) / DAY;
    // El jueves 29 de febrero gana +10 % y el lunes 4 de marzo +2 %: la misma semana, distinto mes.
    const result = simulatePortfolio(
      [trade("BTC", day(2024, 1, 1), day(2024, 1, 29), 10), trade("ETH", day(2024, 2, 1), day(2024, 2, 4), 2)],
      { startEquity: 10_000, maxOpen: 1 },
    )!;
    const months = monthlyReturns(result.curve, 10_000);
    expect(months.map((m) => [m.month, Number(m.returnPct.toFixed(6))])).toEqual([
      [1, 10],
      [2, 2],
    ]);
  });

  it("una operación que cierra el mismo día libera su lugar para la siguiente", () => {
    const result = simulatePortfolio([trade("BTC", 0, 3, 10), trade("ETH", 3, 5, 10)], { startEquity: 1_000, maxOpen: 1 })!;
    expect(result.taken).toBe(2);
    expect(result.endEquity).toBeCloseTo(1_210, 8);
  });

  it("mide la peor caída y el rendimiento anual", () => {
    const result = simulatePortfolio([trade("BTC", 0, 100, 20), trade("ETH", 101, 200, -25), trade("SOL", 201, 730, 10)], {
      startEquity: 10_000,
      maxOpen: 1,
    })!;
    expect(result.maxDrawdownPct).toBeCloseTo(25, 8);
    expect(result.endEquity).toBeCloseTo(10_000 * 1.2 * 0.75 * 1.1, 8);
    expect(result.cagrPct).toBeCloseTo(((result.endEquity / 10_000) ** (1 / 2) - 1) * 100, 6);
    expect(result.curve.at(-1)!.equity).toBeCloseTo(result.endEquity, 8);
  });

  it("con señales del mismo día y lugares llenos, el resultado no depende del orden en que llegan", () => {
    const trades = [
      trade("BTC", 0, 10, 5),
      trade("ETH", 0, 10, -5),
      trade("SOL", 0, 10, 20),
      trade("XRP", 0, 10, -10),
      trade("ADA", 0, 10, 3),
      trade("DOGE", 0, 10, 8),
    ];
    const options = { startEquity: 10_000, maxOpen: 3 };
    const forward = simulatePortfolio(trades, options)!;
    const backward = simulatePortfolio([...trades].reverse(), options)!;
    expect(backward.endEquity).toBeCloseTo(forward.endEquity, 10);
    expect(forward.skipped).toBe(3);
  });

  it("con varios sorteos devuelve el resultado del medio y el rango", () => {
    const trades = [
      trade("BTC", 0, 10, 5),
      trade("ETH", 0, 10, -5),
      trade("SOL", 0, 10, 20),
      trade("XRP", 0, 10, -10),
      trade("ADA", 0, 10, 3),
      trade("DOGE", 0, 10, 8),
    ];
    const result = simulatePortfolioRange(trades, { startEquity: 10_000, maxOpen: 3 }, 30)!;
    expect(result.range.runs).toBe(30);
    expect(result.range.minReturnPct).toBeLessThanOrEqual(result.totalReturnPct);
    expect(result.range.maxReturnPct).toBeGreaterThanOrEqual(result.totalReturnPct);
    // Con 3 de 6 lugares, lo peor es tomar las tres peores (−4 %) y lo mejor las tres mejores (+11 %).
    expect(result.range.minReturnPct).toBeGreaterThanOrEqual(-4 - 1e-9);
    expect(result.range.maxReturnPct).toBeLessThanOrEqual(11 + 1e-9);
    expect(result.range.maxReturnPct).toBeGreaterThan(result.range.minReturnPct);
  });

  it("sin operaciones no hay portafolio que mostrar", () => {
    expect(simulatePortfolio([])).toBeNull();
  });
});

describe("portafolio con frenos de seguridad", () => {
  const options = { startEquity: 10_000, maxOpen: 5 };
  // Tres stops el día 5 (en monedas distintas) y dos señales después: XRP ese mismo día y ADA al siguiente.
  const afterStreak = [
    trade("BTC", 0, 5, -5),
    trade("ETH", 1, 5, -5),
    trade("SOL", 2, 5, -5),
    trade("XRP", 5, 8, 10),
    trade("ADA", 6, 8, 10),
  ];

  it("después de una racha de stops no toma señales hasta que termina la pausa", () => {
    const free = simulatePortfolio(afterStreak, options)!;
    const braked = simulatePortfolio(afterStreak, { ...options, protections: DEFAULT_PROTECTIONS })!;
    expect(free).toMatchObject({ taken: 5, blocked: 0 });
    // XRP llega con la pausa de 24 horas activa; ADA, justo cuando termina.
    expect(braked).toMatchObject({ taken: 4, blocked: 1, skipped: 0 });
    expect(braked.endEquity).toBeLessThan(free.endEquity);
  });

  it("no vuelve a una moneda recién cerrada durante el enfriamiento", () => {
    const trades = [trade("BTC", 0, 5, 10), trade("BTC", 5, 8, 10), trade("ETH", 5, 8, 10)];
    const braked = simulatePortfolio(trades, { ...options, protections: DEFAULT_PROTECTIONS })!;
    expect(braked).toMatchObject({ taken: 2, blocked: 1 });
    // Sin enfriamiento, la misma señal pasa.
    expect(simulatePortfolio(trades, { ...options, protections: { ...DEFAULT_PROTECTIONS, cooldownHours: 0 } })!.blocked).toBe(0);
  });

  it("un stop movido con ganancia no cuenta para la racha", () => {
    const trades = [trade("BTC", 0, 5, 2, "stop_movil"), trade("ETH", 1, 5, 2, "stop_movil"), trade("SOL", 2, 5, 2, "stop_movil"), trade("XRP", 5, 8, 10)];
    expect(simulatePortfolio(trades, { ...options, protections: DEFAULT_PROTECTIONS })!.blocked).toBe(0);
  });

  it("también respeta el máximo de operaciones abiertas de los frenos", () => {
    const trades = [trade("BTC", 0, 10, 5), trade("ETH", 1, 10, 5), trade("SOL", 11, 12, 5)];
    const braked = simulatePortfolio(trades, { ...options, protections: { ...DEFAULT_PROTECTIONS, maxOpenPositions: 1 } })!;
    // ETH llega con BTC abierta y el máximo en 1; SOL, cuando ya no queda nada abierto.
    expect(braked).toMatchObject({ taken: 2, blocked: 1, skipped: 0 });
  });

  it("apagados, el resultado es el mismo que sin frenos", () => {
    const free = simulatePortfolio(afterStreak, options)!;
    const off = simulatePortfolio(afterStreak, { ...options, protections: { ...DEFAULT_PROTECTIONS, enabled: false } })!;
    expect(off).toEqual(free);
  });

  it("compara sorteo por sorteo con y sin frenos", () => {
    const effect = compareProtections(afterStreak, DEFAULT_PROTECTIONS, options, 10)!;
    expect(effect.runs).toBe(10);
    // Los frenos dejan fuera a XRP (+10 %) en todos los sorteos: siempre termina con menos.
    expect(effect.worseReturnRuns).toBe(10);
    expect(effect.betterReturnRuns).toBe(0);
    expect(effect.braked.blocked).toBe(1);
    expect(effect.braked.range.runs).toBe(10);
    // Cada sorteo consigo mismo: sin XRP (+10 % sobre una quinta parte de los 9.700 que quedan tras
    // los tres stops) termina 1,94 puntos abajo.
    expect(effect.medianReturnGapPct).toBeCloseTo(-((9_700 / 5) * 0.1 * 100) / 10_000, 8);
  });

  it("si los frenos nunca se activan, no hay mejor ni peor", () => {
    const calm = [trade("BTC", 0, 5, 10), trade("ETH", 6, 9, 10)];
    const effect = compareProtections(calm, DEFAULT_PROTECTIONS, options, 5)!;
    expect(effect).toMatchObject({
      runs: 5,
      betterReturnRuns: 0,
      worseReturnRuns: 0,
      lowerDrawdownRuns: 0,
      higherDrawdownRuns: 0,
      medianReturnGapPct: 0,
      medianDrawdownGapPct: 0,
    });
    expect(effect.braked.blocked).toBe(0);
  });
});

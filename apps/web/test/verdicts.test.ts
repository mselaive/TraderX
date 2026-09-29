import { TAKER_FEE_RATE, outcomeStats, type PortfolioProtections, type SensitivityCell, type StrategySummary } from "@tradex/core";
import { describe, expect, it } from "vitest";
import { describeTargetSteps, nextTargetStep, shrinkingVerdict } from "@/lib/exit-plans";
import { formatDrawdown, formatPrice, formatSignedPct } from "@/lib/format";
import { blockedMessage } from "@/lib/locks";
import { protectionsOverview, protectionsVerdict } from "@/lib/protections-effect";
import { sensitivityVerdict } from "@/lib/sensitivity";
import { outlierVerdict, shuffleVerdict, significanceVerdict } from "@/lib/significance";

const HOUR = 3_600_000;

/** Estadísticas de `n` operaciones con estos resultados repetidos. */
function statsOf(values: number[], n = 20) {
  return outcomeStats(Array.from({ length: n }, (_, i) => ({ value: values[i % values.length]! })));
}

describe("objetivo que se acerca con el tiempo", () => {
  it("dice si a la estrategia le fue mejor o peor con la opción", () => {
    const base = statsOf([4, -2]); // +1 % por operación, 50 % de acierto
    expect(shrinkingVerdict("Retroceso", base, statsOf([4, -1])).tone).toBe("bull"); // +1,5 % por operación
    const worse = shrinkingVerdict("Ruptura", base, statsOf([2, 1, -2]));
    expect(worse.tone).toBe("bear");
    expect(worse.text).toContain("le fue peor");
    // Gana más seguido (70 % contra 50 %): se explica por qué igual rinde menos.
    expect(worse.text).toContain("recorta las operaciones grandes");
    expect(shrinkingVerdict("Cruce", base, statsOf([4.02, -2])).tone).toBe("neutral");
  });

  it("si el portafolio va al revés que el promedio por operación, no se pinta ni bueno ni malo", () => {
    const base = statsOf([4, -2]); // +1 % por operación
    // Peor por operación, pero como portafolio +77 % contra +49 %.
    const mixed = shrinkingVerdict("Ruptura", base, statsOf([2, 1, -2]), true, { base: 49, variant: 77 });
    expect(mixed.tone).toBe("neutral");
    expect(mixed.text).toContain("Pero como portafolio de 10.000 US$ le fue mejor (+77% contra +49%)");
    // Si van en el mismo sentido (o la diferencia es chica), queda el veredicto por operación.
    expect(shrinkingVerdict("Ruptura", base, statsOf([2, 1, -2]), true, { base: 49, variant: 12 }).tone).toBe("bear");
    expect(shrinkingVerdict("Ruptura", base, statsOf([2, 1, -2]), true, { base: 49, variant: 52 }).tone).toBe("bear");
  });

  it("no compara con pocas operaciones", () => {
    const verdict = shrinkingVerdict("Rebote", statsOf([1], 30), statsOf([2], 10));
    expect(verdict.tone).toBe("neutral");
    expect(verdict.text).toContain("no tiene operaciones suficientes");
  });

  it("explica los escalones con sus precios", () => {
    // Long a 100 con objetivo 110 y 30 días: a los 10 días basta con 105 y a los 20, con salir sin pérdida.
    const text = describeTargetSteps("long", 100, 110, 30);
    expect(text).toContain(`A los 10 días alcanza con llegar a ${formatPrice(105)}`);
    expect(text).toContain(`a los 20 días, con salir sin pérdida (${formatPrice(100 * (1 + 2 * TAKER_FEE_RATE))})`);
  });

  it("muestra el próximo escalón que falta, o ninguno si ya se aplicaron", () => {
    const steps = [
      { afterHours: 240, fraction: 0.5 },
      { afterHours: 480, fraction: 0 },
    ];
    const position = { direction: "long" as const, entryPrice: 100, target: 110, initialTarget: 110, openedAt: 0 };
    expect(nextTargetStep(position, steps)).toEqual({ at: 240 * HOUR, target: 105 });
    expect(nextTargetStep({ ...position, target: 105 }, steps)?.at).toBe(480 * HOUR);
    expect(nextTargetStep({ ...position, target: 100 * (1 + 2 * TAKER_FEE_RATE) }, steps)).toBeNull();
  });

  it("no vuelve a mostrar un escalón ya aplicado por diferencias de redondeo", () => {
    const steps = [
      { afterHours: 80, fraction: 0.5 },
      { afterHours: 160, fraction: 0 },
    ];
    // El simulador guarda el objetivo con 10 cifras: 879,84 (el cálculo exacto da 879,8399999999999).
    const position = { direction: "long" as const, entryPrice: 846, target: 879.84, initialTarget: 913.68, openedAt: 0 };
    expect(nextTargetStep(position, steps)?.at).toBe(160 * HOUR);
  });

  it("en un short el próximo escalón sube el objetivo hacia la entrada", () => {
    const steps = [
      { afterHours: 240, fraction: 0.5 },
      { afterHours: 480, fraction: 0 },
    ];
    const short = { direction: "short" as const, entryPrice: 100, target: 90, initialTarget: 90, openedAt: 1_000 };
    expect(nextTargetStep(short, steps)).toEqual({ at: 1_000 + 240 * HOUR, target: 95 });
    expect(nextTargetStep({ ...short, target: 95 }, steps)?.target).toBeCloseTo(100 * (1 - 2 * TAKER_FEE_RATE), 10);
  });
});

describe("prueba de sensibilidad", () => {
  const cell = (avgPct: number | null): SensitivityCell => ({ stopFactor: 1, targetFactor: 1, trades: 50, avgPct, winRatePct: 40, profitFactor: 1.1 });

  it("robusta si gana en casi todas las combinaciones, frágil si sólo en algunas", () => {
    expect(sensitivityVerdict(Array.from({ length: 9 }, () => cell(0.5)))).toMatchObject({ winners: 9, total: 9, tone: "bull" });
    expect(sensitivityVerdict([...Array.from({ length: 7 }, () => cell(0.5)), cell(-0.1), cell(-0.2)])).toMatchObject({ winners: 7, tone: "bull" });
    expect(sensitivityVerdict([cell(0.2), cell(-0.1), cell(-0.3)])).toMatchObject({ winners: 1, tone: "neutral" });
    // El umbral es 70 %: 6 de 9 todavía es frágil.
    expect(sensitivityVerdict([...Array.from({ length: 6 }, () => cell(0.5)), cell(-0.1), cell(-0.2), cell(-0.3)])).toMatchObject({
      winners: 6,
      tone: "neutral",
    });
    expect(sensitivityVerdict([cell(-0.2), cell(-0.1), cell(null)])).toMatchObject({ winners: 0, tone: "bear" });
    expect(sensitivityVerdict([])).toBeNull();
  });
});

describe("frenos en el portafolio simulado", () => {
  const braked = (overrides: Partial<PortfolioProtections>): PortfolioProtections => ({
    endEquity: 10_000,
    totalReturnPct: 50,
    maxDrawdownPct: 30,
    taken: 100,
    blocked: 10,
    range: { minReturnPct: 40, maxReturnPct: 60, runs: 20 },
    runs: 20,
    betterReturnRuns: 0,
    worseReturnRuns: 0,
    lowerDrawdownRuns: 0,
    higherDrawdownRuns: 0,
    ...overrides,
  });
  const base = { totalReturnPct: 50, maxDrawdownPct: 30 };

  it("distingue un seguro que se paga de frenos que no ayudan", () => {
    const insurance = protectionsVerdict(base, braked({ totalReturnPct: 45, maxDrawdownPct: 25, worseReturnRuns: 20, lowerDrawdownRuns: 20 }));
    expect(insurance).toMatchObject({ kind: "seguro", tone: "neutral" });
    expect(insurance.text).toContain("seguro que se paga");
    expect(protectionsVerdict(base, braked({ totalReturnPct: 20, maxDrawdownPct: 31, worseReturnRuns: 20, lowerDrawdownRuns: 6 }))).toMatchObject({
      kind: "no_ayudaron",
      tone: "bear",
    });
    expect(protectionsVerdict(base, braked({ totalReturnPct: 60, maxDrawdownPct: 25, betterReturnRuns: 18, lowerDrawdownRuns: 16 }))).toMatchObject({
      kind: "ayudaron",
      tone: "bull",
    });
    // 13 de 20 no es una mayoría clara (hacen falta 15).
    expect(protectionsVerdict(base, braked({ totalReturnPct: 54, maxDrawdownPct: 32, betterReturnRuns: 13, worseReturnRuns: 7 })).kind).toBe("mixto");
  });

  it("mira también si la caída empeoró, aunque la ganancia no cambie de forma pareja", () => {
    // Como Rebote en las bandas: mejor en 13 y peor en 7, pero con una caída mayor en 15 de 20.
    const rebote = protectionsVerdict(
      { totalReturnPct: -24.9, maxDrawdownPct: 40 },
      braked({ totalReturnPct: -21.3, maxDrawdownPct: 41.9, betterReturnRuns: 13, worseReturnRuns: 7, lowerDrawdownRuns: 5, higherDrawdownRuns: 15 }),
    );
    expect(rebote).toMatchObject({ kind: "mas_caida", tone: "bear" });
    expect(rebote.text).toContain("la peor caída fue mayor en 15 de 20 sorteos");
    const riskier = protectionsVerdict(base, braked({ totalReturnPct: 60, maxDrawdownPct: 34, betterReturnRuns: 18, higherDrawdownRuns: 16 }));
    expect(riskier).toMatchObject({ kind: "mas_riesgo", tone: "neutral" });
    const calmer = protectionsVerdict(base, braked({ totalReturnPct: 53, maxDrawdownPct: 26, betterReturnRuns: 10, worseReturnRuns: 10, lowerDrawdownRuns: 18 }));
    expect(calmer).toMatchObject({ kind: "menos_caida", tone: "bull" });
    const worseBoth = protectionsVerdict(base, braked({ totalReturnPct: 20, maxDrawdownPct: 36, worseReturnRuns: 20, higherDrawdownRuns: 17 }));
    expect(worseBoth.text).toContain("con una caída mayor en 17 de 20");
  });

  it("mide la diferencia sorteo por sorteo, no entre los resultados del medio", () => {
    // Los del medio con y sin frenos tienen la misma caída, pero en cada sorteo la caída subió 2 puntos.
    const verdict = protectionsVerdict(
      base,
      braked({ totalReturnPct: 48.5, maxDrawdownPct: 30, medianReturnGapPct: -1.5, medianDrawdownGapPct: 2, worseReturnRuns: 20, higherDrawdownRuns: 20 }),
    );
    expect(verdict.kind).not.toBe("sin_cambio");
    expect(verdict.text).toContain("con una caída mayor en 20 de 20");
  });

  it("una diferencia chica no cuenta aunque se repita en todos los sorteos", () => {
    const tiny = protectionsVerdict(base, braked({ totalReturnPct: 49.4, maxDrawdownPct: 30.4, worseReturnRuns: 20, higherDrawdownRuns: 20 }));
    expect(tiny.kind).toBe("sin_cambio");
    expect(protectionsVerdict(base, braked({ blocked: 0 })).text).toContain("casi nunca se activaron");
  });

  it("resume todas las estrategias en una frase", () => {
    const summary = (strategy: string, total: number, drawdown: number, protections: Partial<PortfolioProtections>) =>
      ({ strategy, portfolio: { totalReturnPct: total, maxDrawdownPct: drawdown, protections: braked(protections) } }) as unknown as StrategySummary;
    const text = protectionsOverview([
      summary("cruce-medias", 88, 32, { totalReturnPct: 85, maxDrawdownPct: 26, worseReturnRuns: 20, lowerDrawdownRuns: 20 }),
      summary("ruptura", 49, 47, { totalReturnPct: 18, maxDrawdownPct: 48, worseReturnRuns: 20, lowerDrawdownRuns: 6 }),
      summary("retroceso", -54, 59, { totalReturnPct: -53.5, maxDrawdownPct: 59.1, betterReturnRuns: 20, lowerDrawdownRuns: 19 }),
      summary("giro-macd", -79, 83, { totalReturnPct: -79.4, maxDrawdownPct: 83.4, worseReturnRuns: 20 }),
    ]);
    expect(text).toContain("bajaron la peor caída a costa de ganancia en Cruce de medias");
    expect(text).toContain("no ayudaron en Ruptura de 20 días");
    expect(text).toContain("no hicieron una diferencia clara en las otras 2");
    const calm = protectionsOverview([
      summary("retroceso", -54, 59, { totalReturnPct: -53.5, maxDrawdownPct: 59.1 }),
      summary("giro-macd", -79, 83, { totalReturnPct: -79.4, maxDrawdownPct: 83.4 }),
    ]);
    expect(calm).toContain("no hicieron una diferencia clara en ninguna de las 2");
    expect(protectionsOverview([summary("retroceso", -54, 59, {})])).toContain("no hicieron una diferencia clara en Retroceso en tendencia");
    expect(protectionsOverview([])).toBeNull();
  });
});

describe("mensaje cuando los frenos bloquean", () => {
  const racha = { kind: "racha_stops" as const, symbol: null, until: 1, title: "Pausa por racha de stops", detail: "" };
  const maximo = {
    kind: "maximo_abiertas" as const,
    symbol: null,
    until: null,
    untilText: "hasta que tengas menos de 5 abiertas",
    title: "Máximo de operaciones abiertas",
    detail: "",
  };
  const at = () => "mié, 10:00";

  it("dice hasta cuándo, con hora o en palabras", () => {
    expect(blockedMessage([racha], at)).toBe("Pausa por racha de stops: tus frenos de seguridad no dejan abrir operaciones hasta el mié, 10:00.");
    expect(blockedMessage([maximo], at)).toBe(
      "Máximo de operaciones abiertas: tus frenos de seguridad no dejan abrir otra hasta que tengas menos de 5 abiertas.",
    );
  });

  it("con una pausa y el máximo a la vez, cuenta las dos: cerrar una no alcanza", () => {
    const text = blockedMessage([maximo, racha], at);
    expect(text).toContain("Pausa por racha de stops: tus frenos de seguridad no dejan abrir operaciones hasta el mié, 10:00.");
    expect(text).toContain("Además llegaste a tu máximo de operaciones abiertas: no puedes abrir otra hasta que tengas menos de 5 abiertas.");
  });

  it("una pausa de una sola moneda dice cuál", () => {
    const cooldown = { kind: "enfriamiento" as const, symbol: "SOLUSDT", until: 1, title: "Enfriamiento en SOL", detail: "" };
    expect(blockedMessage([cooldown], at)).toBe("Enfriamiento en SOL: tus frenos de seguridad no dejan abrir operaciones en SOL hasta el mié, 10:00.");
  });

  it("con el riesgo abierto al máximo, nombra ese máximo", () => {
    const riesgo = {
      kind: "riesgo_abierto" as const,
      symbol: null,
      until: null,
      untilText: "hasta que tu riesgo abierto baje del 6%",
      title: "Riesgo abierto al máximo",
      detail: "",
    };
    expect(blockedMessage([riesgo], at)).toBe("Riesgo abierto al máximo: tus frenos de seguridad no dejan abrir otra hasta que tu riesgo abierto baje del 6%.");
    expect(blockedMessage([riesgo, racha], at)).toContain("Además llegaste a tu máximo de riesgo abierto: no puedes abrir otra hasta que tu riesgo abierto baje del 6%.");
  });
});

describe("¿suerte o señal? y qué aguantar", () => {
  const significance = (beatsRuns: number, runs = 40) => ({
    runs,
    beatsRuns,
    strategyAvgPct: 1.5,
    randomAvgPct: { p5: -1, p50: 0, p95: 1 },
    randomTrades: 250,
  });

  it("dice si la señal le gana a entrar al azar con las mismas salidas", () => {
    expect(significanceVerdict(significance(40))).toMatchObject({ tone: "bull" });
    expect(significanceVerdict(significance(40)).text).toContain("La señal agrega");
    expect(significanceVerdict(significance(34)).text).toContain("no es concluyente");
    expect(significanceVerdict(significance(20)).text).toContain("No se distingue del azar");
    const worse = significanceVerdict(significance(0));
    expect(worse).toMatchObject({ tone: "bear" });
    expect(worse.text).toContain("mejor en 40 de 40");
  });

  it("con la certeza agrupada por semana, decide ella y no los sorteos", () => {
    const grouped = (confidencePct: number) => ({ ...significance(40), confidencePct, periods: 74 });
    // 40 de 40 sorteos, pero contando juntas las de una misma semana la certeza es 91: no concluyente.
    expect(significanceVerdict(grouped(91.1))).toMatchObject({ tone: "neutral" });
    expect(significanceVerdict(grouped(91.1)).text).toContain("91 de cada 100 casos");
    expect(significanceVerdict(grouped(91.1)).text).toContain("no es concluyente");
    expect(significanceVerdict(grouped(97)).text).toContain("La señal agrega");
    expect(significanceVerdict(grouped(66)).text).toContain("No se distingue del azar");
    expect(significanceVerdict(grouped(3)).text).toContain("mejor en 97 de cada 100");
  });

  it("avisa si todo lo que gana viene de una sola moneda", () => {
    const outliers = (without: number | null) => ({
      bestCoin: "0G",
      bestCoinTrades: 1,
      withoutBestCoinAvgPct: without,
      bestTradePct: 46,
      withoutBestTradeAvgPct: 1.9,
    });
    expect(outlierVerdict(2.1, outliers(1.9))).toMatchObject({ tone: "bull" });
    expect(outlierVerdict(2.1, outliers(0.8)).text).toContain("Depende bastante de 0G");
    expect(outlierVerdict(2.1, outliers(-0.2))).toMatchObject({ tone: "bear" });
    expect(outlierVerdict(2.1, outliers(null)).text).toContain("Todas sus operaciones son de 0G");
  });

  it("si las pérdidas llegaron juntas, la referencia es la caída real", () => {
    const clustered = shuffleVerdict({
      runs: 1000,
      stakeFraction: 0.2,
      lossStreak: { actual: 12, p50: 7, p95: 10 },
      drawdownPct: { actual: 41.8, p50: 28, p95: 37.1 },
    });
    expect(clustered.text).toContain("llegaron juntas");
    expect(clustered.text).toContain(`12 pérdidas seguidas y una caída de ${formatDrawdown(41.8, 1)}`);
    // Como Rebote: la caída real está dentro de lo esperable, pero la racha real (26) es peor que casi cualquier orden.
    const streakOnly = shuffleVerdict({
      runs: 1000,
      stakeFraction: 0.2,
      lossStreak: { actual: 26, p50: 9, p95: 13 },
      drawdownPct: { actual: 36.8, p50: 30, p95: 43.1 },
    });
    expect(streakOnly.text).toContain("referencia es lo que pasó de verdad: 26 pérdidas seguidas.");
    expect(streakOnly.text).not.toContain("hasta 13");
    // Empatar con el percentil 95 no es «peor que casi cualquier orden», y sin pérdidas no hay racha que contar.
    const tie = shuffleVerdict({ runs: 1000, stakeFraction: 0.2, lossStreak: { actual: 10, p50: 7, p95: 10 }, drawdownPct: { actual: 30, p50: 28, p95: 37 } });
    expect(tie.text).not.toContain("llegaron juntas");
    const winners = shuffleVerdict({ runs: 1000, stakeFraction: 0.2, lossStreak: { actual: 0, p50: 0, p95: 0 }, drawdownPct: { actual: 0, p50: 0, p95: 0 } });
    expect(winners.text).not.toContain("llegaron juntas");
    const usual = shuffleVerdict({
      runs: 1000,
      stakeFraction: 0.2,
      lossStreak: { actual: 6, p50: 7, p95: 10 },
      drawdownPct: { actual: 25, p50: 28, p95: 37.1 },
    });
    expect(usual.text).toContain(`hasta ${formatDrawdown(37.1, 1)}`);
    expect(usual.text).toContain("10 pérdidas seguidas");
  });
});

describe("formatos", () => {
  it("porcentajes con signo sin mostrar −0", () => {
    expect(formatSignedPct(1.234)).toBe("+1,23%");
    expect(formatSignedPct(-0.004)).toBe("0,00%");
    expect(formatSignedPct(-2.5, 1)).toBe("−2,5%");
    expect(formatSignedPct(null)).toBe("—");
  });

  it("caídas siempre hacia abajo y precios con miles agrupados", () => {
    expect(formatDrawdown(12.34)).toBe("−12,3%");
    expect(formatDrawdown(0.02)).toBe("0%");
    expect(formatPrice(83383.9)).toBe("83.383,90");
    expect(formatPrice(0.119041)).toBe("0,11904");
  });
});

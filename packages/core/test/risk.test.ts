import { describe, expect, it } from "vitest";
import {
  alignmentScore,
  assessRisk,
  breakevenWinRatePct,
  buildLessons,
  fundingPerDayPct,
  isWithinTolerance,
  levelFromScore,
  liquidationDistancePct,
  liquidationPrice,
  riskReward,
  validateIdeaGeometry,
  type RiskInput,
} from "../src";

describe("liquidación", () => {
  it("un long 10x se liquida cerca de -9,5%", () => {
    const liq = liquidationPrice(100, 10, "long", 0.005)!;
    expect(liquidationDistancePct(100, liq)).toBeCloseTo(9.55, 2);
  });

  it("un short 10x se liquida cerca de +9,45%", () => {
    const liq = liquidationPrice(100, 10, "short", 0.005)!;
    expect(liquidationDistancePct(100, liq)).toBeCloseTo(9.45, 2);
  });

  it("un long sin apalancamiento no se liquida", () => {
    expect(liquidationPrice(100, 1, "long", 0.004)).toBeNull();
  });

  it("el funding positivo lo pagan los long", () => {
    expect(fundingPerDayPct(0.0001, 5, "long")).toBeCloseTo(0.15, 10);
    expect(fundingPerDayPct(0.0001, 5, "short")).toBeCloseTo(-0.15, 10);
  });
});

describe("geometría de la idea", () => {
  it("acepta un long bien armado", () => {
    expect(validateIdeaGeometry({ direction: "long", entryLow: 99, entryHigh: 101, stop: 95, target1: 110 })).toEqual([]);
  });

  it("rechaza un long con el stop sobre la entrada", () => {
    expect(validateIdeaGeometry({ direction: "long", entryLow: 99, entryHigh: 101, stop: 102, target1: 110 })).toHaveLength(1);
  });

  it("rechaza un short con el objetivo sobre la entrada", () => {
    expect(validateIdeaGeometry({ direction: "short", entryLow: 99, entryHigh: 101, stop: 105, target1: 102 })).toHaveLength(1);
  });

  it("calcula riesgo/beneficio y el acierto mínimo", () => {
    expect(riskReward(100, 95, 110)).toBe(2);
    expect(breakevenWinRatePct(2)).toBeCloseTo(33.33, 2);
  });
});

describe("alineación de los analistas", () => {
  it("apoya la idea cuando el sesgo coincide", () => {
    expect(alignmentScore("alcista", 80, "long")).toBe(90);
    expect(alignmentScore("alcista", 80, "short")).toBe(10);
    expect(alignmentScore("neutral", 80, "long")).toBe(50);
  });
});

const base: RiskInput = {
  symbol: "BTCUSDT",
  direction: "long",
  entry: 100,
  stop: 96,
  target: 110,
  leverage: 1,
  atrPct: 1.6,
  liquidityRank: 1,
  mode: "hibrido",
};

describe("puntaje de riesgo", () => {
  it("una idea sin apalancamiento, líquida y con buen R:R es conservadora", () => {
    const risk = assessRisk(base);
    expect(risk.level).toBe("conservadora");
    expect(risk.metrics.liquidationPrice).toBeNull();
  });

  it("un short 10x en una moneda volátil es peligroso aunque sume poco", () => {
    const risk = assessRisk({
      ...base,
      symbol: "SOLUSDT",
      direction: "short",
      stop: 105,
      target: 93,
      leverage: 10,
      atrPct: 5.2,
      liquidityRank: 5,
    });
    expect(risk.level).toBe("peligrosa");
    expect(risk.flags.map((f) => f.key)).toContain("colchon_corto");
  });

  it("marca un stop que queda detrás de la liquidación", () => {
    const risk = assessRisk({ ...base, leverage: 20, stop: 90, atrPct: 0.5 });
    expect(risk.flags.map((f) => f.key)).toContain("stop_tras_liquidacion");
    expect(risk.score).toBeGreaterThanOrEqual(85);
  });

  it("sube el riesgo si técnico y fundamental se contradicen (sólo en modo híbrido)", () => {
    const conflict = { technicalAlignment: 85, fundamentalAlignment: 20 };
    const hybrid = assessRisk({ ...base, ...conflict });
    const technicalOnly = assessRisk({ ...base, ...conflict, mode: "tecnico" });
    expect(hybrid.factors.map((f) => f.key)).toContain("conflicto");
    expect(technicalOnly.factors.map((f) => f.key)).not.toContain("conflicto");
    expect(hybrid.score).toBeGreaterThan(technicalOnly.score);
  });

  it("el apalancamiento sube el riesgo de forma gradual", () => {
    const btc = { ...base, entry: 100, stop: 95.95, target: 110, atrPct: 2.7 };
    const levels = [1, 3, 5, 10, 20].map((leverage) => assessRisk({ ...btc, leverage }).level);
    expect(levels).toEqual(["conservadora", "conservadora", "moderada", "riesgosa", "peligrosa"]);
  });

  it("una moneda extremadamente volátil es al menos riesgosa aunque no tenga apalancamiento", () => {
    const risk = assessRisk({ ...base, atrPct: 20, stop: 70, target: 160, liquidityRank: 12 });
    expect(risk.flags.map((f) => f.key)).toContain("volatilidad_extrema");
    expect(risk.level).toBe("riesgosa");
    expect(buildLessons(risk, 1, 20).some((l) => l.includes("±20%"))).toBe(true);
  });

  it("una idea sin stop sube al menos un nivel", () => {
    const withStop = assessRisk(base);
    const withoutStop = assessRisk({ ...base, stop: null });
    expect(withoutStop.flags.map((f) => f.key)).toContain("sin_stop");
    expect(withoutStop.score).toBeGreaterThan(withStop.score);
    expect(withoutStop.level).not.toBe(withStop.level);
  });

  it("el puntaje se mantiene entre 0 y 100", () => {
    const risk = assessRisk({
      ...base,
      symbol: "PEPEUSDT",
      leverage: 50,
      atrPct: 12,
      liquidityRank: 30,
      eventRisk: true,
      stop: 99.9,
      target: 100.05,
      technicalAlignment: 90,
      fundamentalAlignment: 10,
      fundingRate: 0.002,
    });
    expect(risk.score).toBeLessThanOrEqual(100);
    expect(risk.level).toBe("peligrosa");
  });

  it("los niveles se ordenan de menor a mayor riesgo", () => {
    expect(levelFromScore(25)).toBe("conservadora");
    expect(levelFromScore(26)).toBe("moderada");
    expect(levelFromScore(76)).toBe("peligrosa");
    expect(isWithinTolerance("moderada", "riesgosa")).toBe(true);
    expect(isWithinTolerance("peligrosa", "riesgosa")).toBe(false);
  });
});

describe("lecciones", () => {
  it("explica la liquidación cuando hay apalancamiento", () => {
    const risk = assessRisk({ ...base, leverage: 5, atrPct: 3 });
    const lessons = buildLessons(risk, 5, 3);
    expect(lessons[0]).toContain("Con 5x");
    expect(lessons.some((l) => l.includes("acertar al menos"))).toBe(true);
  });
});

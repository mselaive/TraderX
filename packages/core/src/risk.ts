import { fmt } from "./format";
import { riskReward } from "./ideas";
import {
  cushionInAtrs,
  fundingPerDayPct,
  liquidationDistancePct,
  liquidationPrice,
  maintenanceMarginRate,
  marginLossPct,
} from "./leverage";
import { RISK_LEVELS, type AnalysisMode, type Direction, type RiskLevel } from "./types";

// El puntaje de riesgo lo calcula siempre este código, nunca la IA: así es
// consistente entre días y comparable entre amigos. La IA sólo propone ideas.

export interface RiskInput {
  symbol: string;
  direction: Direction;
  entry: number;
  stop: number | null;
  target: number;
  leverage: number;
  /** ATR diario como % del precio: cuánto se mueve la moneda en un día normal. */
  atrPct: number;
  /** Posición por volumen dentro del universo analizado (1 = la más líquida). */
  liquidityRank: number;
  mode: AnalysisMode;
  /** 0-100: cuánto apoya cada analista la dirección de la idea (ver alignmentScore). */
  technicalAlignment?: number | null;
  fundamentalAlignment?: number | null;
  /** Hay un evento importante (macro o de la moneda) dentro del plazo de la idea. */
  eventRisk?: boolean;
  /** Tasa de funding por período de 8 horas. */
  fundingRate?: number | null;
}

export type RiskFactorKey =
  | "volatilidad"
  | "apalancamiento"
  | "evento"
  | "conflicto"
  | "riesgo_beneficio"
  | "liquidez"
  | "funding";

export interface RiskFactor {
  key: RiskFactorKey;
  points: number;
  detail: string;
}

export type RiskFlagKey = "colchon_corto" | "stop_tras_liquidacion" | "sin_stop" | "volatilidad_extrema";

/** ATR diario (en %) desde el cual una moneda se considera extremadamente volátil. */
export const EXTREME_VOLATILITY_ATR_PCT = 8;

export interface RiskFlag {
  key: RiskFlagKey;
  detail: string;
}

export interface RiskMetrics {
  maintenanceMarginRate: number;
  liquidationPrice: number | null;
  liquidationDistancePct: number | null;
  cushionAtrs: number | null;
  riskReward: number | null;
  stopDistancePct: number | null;
  fundingPerDayPct: number | null;
  badDayMarginLossPct: number;
}

export interface RiskAssessment {
  score: number;
  level: RiskLevel;
  factors: RiskFactor[];
  flags: RiskFlag[];
  metrics: RiskMetrics;
}

const MIN_SCORE: Record<RiskLevel, number> = {
  conservadora: 0,
  moderada: 26,
  riesgosa: 51,
  peligrosa: 76,
};

export function levelFromScore(score: number): RiskLevel {
  if (score <= 25) return "conservadora";
  if (score <= 50) return "moderada";
  if (score <= 75) return "riesgosa";
  return "peligrosa";
}

export function levelIndex(level: RiskLevel): number {
  return RISK_LEVELS.indexOf(level);
}

export function isWithinTolerance(level: RiskLevel, maxLevel: RiskLevel): boolean {
  return levelIndex(level) <= levelIndex(maxLevel);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function assessRisk(input: RiskInput): RiskAssessment {
  const factors: RiskFactor[] = [];
  const flags: RiskFlag[] = [];
  const add = (key: RiskFactorKey, points: number, detail: string) => {
    if (points > 0) factors.push({ key, points: Math.round(points * 10) / 10, detail });
  };

  const atrPct = Math.max(0, input.atrPct);
  const mmr = maintenanceMarginRate(input.symbol);
  const liquidation = liquidationPrice(input.entry, input.leverage, input.direction, mmr);
  const liqDistance = liquidationDistancePct(input.entry, liquidation);
  const cushion = cushionInAtrs(liqDistance, atrPct);
  const rr = input.stop === null ? null : riskReward(input.entry, input.stop, input.target);
  const stopDistance = input.stop === null ? null : (Math.abs(input.entry - input.stop) / input.entry) * 100;
  const funding =
    input.fundingRate == null ? null : fundingPerDayPct(input.fundingRate, input.leverage, input.direction);

  add("volatilidad", Math.min(35, atrPct * 5), `Se mueve ±${fmt(atrPct)}% en un día normal`);

  const badDayLoss = marginLossPct(atrPct, input.leverage);
  if (input.leverage > 1) {
    // Pérdida extra que agrega el apalancamiento en un día normal en contra.
    const extraLoss = (input.leverage - 1) * atrPct;
    const liquidationText =
      liqDistance === null || cushion === null
        ? ""
        : ` y te liquidan con un movimiento de ${fmt(liqDistance)}% (${fmt(cushion)} días normales)`;
    add(
      "apalancamiento",
      Math.min(45, extraLoss * 1.6),
      `Con ${input.leverage}x, un día normal en contra te cuesta ${fmt(badDayLoss)}% del margen${liquidationText}`,
    );
  }

  if (input.eventRisk) add("evento", 15, "Hay un evento importante en las próximas 24 horas");

  const tech = input.technicalAlignment;
  const fund = input.fundamentalAlignment;
  if (input.mode === "hibrido" && tech != null && fund != null) {
    const conflict = (tech >= 60 && fund <= 40) || (fund >= 60 && tech <= 40);
    if (conflict) add("conflicto", 12, "El análisis técnico y el fundamental apuntan en direcciones opuestas");
  }

  if (rr !== null) {
    if (rr < 1.5) add("riesgo_beneficio", 10, `Relación riesgo/beneficio baja (${fmt(rr)})`);
    else if (rr < 2) add("riesgo_beneficio", 5, `Relación riesgo/beneficio justa (${fmt(rr)})`);
  }

  if (input.liquidityRank > 20) add("liquidez", 10, "Poca liquidez comparada con las monedas grandes");
  else if (input.liquidityRank > 8) add("liquidez", 5, "Liquidez media");

  if (funding !== null && funding > 0.5) {
    add("funding", 5, `Mantener la posición cuesta ${fmt(funding)}% del margen por día`);
  }

  let score = factors.reduce((sum, f) => sum + f.points, 0);

  // Reglas duras: se aplican sin importar lo que sume el resto.
  if (atrPct >= EXTREME_VOLATILITY_ATR_PCT) {
    flags.push({
      key: "volatilidad_extrema",
      detail: `Se mueve más de ${EXTREME_VOLATILITY_ATR_PCT}% en un día normal: es muy volátil aunque no uses apalancamiento`,
    });
    score = Math.max(score, MIN_SCORE.riesgosa);
  }
  if (input.leverage > 1 && cushion !== null && cushion < 2) {
    flags.push({ key: "colchon_corto", detail: "Menos de dos días normales en contra te liquidan" });
    score = Math.max(score, 78);
  }
  if (input.stop !== null && liquidation !== null) {
    const stopBeyondLiquidation =
      input.direction === "long" ? input.stop <= liquidation : input.stop >= liquidation;
    if (stopBeyondLiquidation) {
      flags.push({
        key: "stop_tras_liquidacion",
        detail: "El stop está más allá del precio de liquidación: te liquidan antes de que se ejecute",
      });
      score = Math.max(score, 85);
    }
  }
  if (input.stop === null) {
    flags.push({ key: "sin_stop", detail: "La idea no tiene stop loss" });
    const next = RISK_LEVELS[Math.min(levelIndex(levelFromScore(score)) + 1, RISK_LEVELS.length - 1)]!;
    score = Math.max(score, MIN_SCORE[next]);
  }

  score = Math.round(clamp(score, 0, 100));

  return {
    score,
    level: levelFromScore(score),
    factors,
    flags,
    metrics: {
      maintenanceMarginRate: mmr,
      liquidationPrice: liquidation,
      liquidationDistancePct: liqDistance,
      cushionAtrs: cushion,
      riskReward: rr,
      stopDistancePct: stopDistance,
      fundingPerDayPct: funding,
      badDayMarginLossPct: badDayLoss,
    },
  };
}

export const DIRECTIONS = ["long", "short"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const ANALYSIS_MODES = ["tecnico", "fundamental", "hibrido"] as const;
export type AnalysisMode = (typeof ANALYSIS_MODES)[number];

export const BIASES = ["alcista", "bajista", "neutral"] as const;
export type Bias = (typeof BIASES)[number];

export const HORIZONS = ["intradia", "swing", "posicion"] as const;
export type Horizon = (typeof HORIZONS)[number];

// Ordenados de menor a mayor riesgo: el orden importa para comparar niveles.
export const RISK_LEVELS = ["conservadora", "moderada", "riesgosa", "peligrosa"] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export interface Candle {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  quoteVolume: number;
  closeTime: number;
}

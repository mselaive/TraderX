import type { AnalysisMode, Direction, Horizon, RiskLevel } from "@tradex/core";

export const MODE_LABEL: Record<AnalysisMode, string> = {
  tecnico: "Técnico",
  fundamental: "Fundamental",
  hibrido: "Híbrido",
};

export const MODE_DESCRIPTION: Record<AnalysisMode, string> = {
  tecnico: "Ideas basadas en el gráfico: tendencia, momentum y niveles.",
  fundamental: "Ideas basadas en noticias, flujos y posicionamiento del mercado.",
  hibrido: "Lo fundamental decide la dirección y lo técnico el momento de entrar.",
};

export const RISK_LABEL: Record<RiskLevel, string> = {
  conservadora: "Conservadora",
  moderada: "Moderada",
  riesgosa: "Riesgosa",
  peligrosa: "Peligrosa",
};

// Clases completas del semáforo (Tailwind sólo genera las que aparecen escritas enteras).
export const RISK_TEXT: Record<RiskLevel, string> = {
  conservadora: "text-risk-1",
  moderada: "text-risk-2",
  riesgosa: "text-risk-3",
  peligrosa: "text-risk-4",
};

export const RISK_BG: Record<RiskLevel, string> = {
  conservadora: "bg-risk-1",
  moderada: "bg-risk-2",
  riesgosa: "bg-risk-3",
  peligrosa: "bg-risk-4",
};

export const RISK_RING: Record<RiskLevel, string> = {
  conservadora: "border-risk-1/60",
  moderada: "border-risk-2/60",
  riesgosa: "border-risk-3/60",
  peligrosa: "border-risk-4/60",
};

export const DIRECTION_LABEL: Record<Direction, string> = {
  long: "Long",
  short: "Short",
};

export const HORIZON_LABEL: Record<Horizon, string> = {
  intradia: "Intradía",
  swing: "Unos días",
  posicion: "Semanas",
};

export const EXPERIENCE_LABEL = {
  principiante: "Principiante",
  intermedio: "Intermedio",
  avanzado: "Avanzado",
} as const;
export type Experience = keyof typeof EXPERIENCE_LABEL;

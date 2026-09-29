import type { AnalysisMode, Direction, Horizon, RiskLevel } from "@tradex/core";

export const MODE_LABEL: Record<AnalysisMode, string> = {
  tecnico: "Técnico",
  fundamental: "Fundamental",
  hibrido: "Ambos",
};

export const MODE_DESCRIPTION: Record<AnalysisMode, string> = {
  tecnico: "Ideas de estrategias con reglas, probadas con años de velas: tendencia, impulso y rupturas.",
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

export const REGIME_LABEL = {
  risk_on: "Apetito por riesgo",
  risk_off: "Miedo en el mercado",
  neutral: "Mercado mixto",
} as const;

export const SENTIMENT_LABEL = {
  positiva: "Positiva",
  negativa: "Negativa",
  neutral: "Neutral",
} as const;

export const CLOSE_REASON_LABEL = {
  stop: "Stop",
  stop_movil: "Stop movido",
  objetivo: "Objetivo",
  objetivo_movil: "Objetivo acercado",
  liquidacion: "Liquidación",
  tiempo: "Por plazo",
  manual: "Cerrada por ti",
} as const;

export function closeReasonLabel(reason: string | null): string {
  return reason && reason in CLOSE_REASON_LABEL ? CLOSE_REASON_LABEL[reason as keyof typeof CLOSE_REASON_LABEL] : "Cerrada";
}

export const ORDER_STATUS_LABEL = {
  pendiente: "Esperando",
  ejecutada: "Ejecutada",
  rechazada: "Rechazada",
  cancelada: "Cancelada",
  vencida: "Vencida",
} as const;

/** Qué tan probada está una estrategia en la prueba con el pasado. */
export const EVIDENCE_LABEL = {
  solida: "Probada",
  debil: "Probada por poco",
  negativa: "Perdió en la prueba",
  insuficiente: "Sin datos suficientes",
} as const;

export const EVIDENCE_DESCRIPTION = {
  solida: "Ganó con margen en la prueba con el pasado y no perdió en el último año.",
  debil: "Ganó en la prueba con el pasado, pero por poco o no en el último año.",
  negativa: "En la prueba con el pasado perdió plata en promedio: sus señales no se usan.",
  insuficiente: "Tuvo muy pocas operaciones en la prueba para sacar conclusiones.",
} as const;

// Es un resultado (ganó o perdió en la prueba): verde o rojo sólo en los extremos, siempre con la palabra.
// Clases completas (Tailwind sólo genera las que aparecen escritas enteras).
export const EVIDENCE_TONE = {
  solida: "border-bull/30 bg-bull/10 text-bull",
  debil: "border-rule-strong bg-raised text-ink",
  negativa: "border-bear/30 bg-bear/10 text-bear",
  insuficiente: "border-rule bg-raised text-ink-2",
} as const;

export const CATEGORY_LABEL = {
  regulacion: "Regulación",
  flujos: "Flujos e inversión",
  tecnologia: "Tecnología",
  seguridad: "Seguridad",
  macro: "Economía",
  empresas: "Empresas",
  mercado: "Mercado",
} as const;

export const IMPACT_LABEL = {
  alto: "Impacto alto",
  medio: "Impacto medio",
  bajo: "Impacto bajo",
} as const;

// Clases completas del impacto (Tailwind sólo genera las que aparecen escritas enteras).
export const IMPACT_TEXT = {
  alto: "text-risk-4",
  medio: "text-risk-3",
  bajo: "text-ink-3",
} as const;

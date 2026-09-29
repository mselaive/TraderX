import type { SensitivityCell } from "@tradex/core";

// Qué dice la prueba de sensibilidad de una estrategia: si gana en casi todas las combinaciones
// de stop y objetivo (robusta) o sólo con sus números justos (frágil).

export interface SensitivityVerdict {
  winners: number;
  total: number;
  tone: "bull" | "bear" | "neutral";
  text: string;
}

export function sensitivityVerdict(cells: readonly SensitivityCell[]): SensitivityVerdict | null {
  if (cells.length === 0) return null;
  const total = cells.length;
  const winners = cells.filter((c) => (c.avgPct ?? 0) > 0).length;
  if (winners === total) {
    return { winners, total, tone: "bull", text: `Gana en las ${total} combinaciones: el resultado no depende de haber elegido números exactos.` };
  }
  if (winners === 0) {
    return {
      winners,
      total,
      tone: "bear",
      text: `Pierde en las ${total} combinaciones: no es mala suerte con los números, la idea no funcionó en este período.`,
    };
  }
  if (winners >= Math.ceil(total * 0.7)) {
    return { winners, total, tone: "bull", text: `Gana en ${winners} de ${total} combinaciones: aguanta cambios en sus números.` };
  }
  return {
    winners,
    total,
    tone: "neutral",
    text: `Gana sólo en ${winners} de ${total} combinaciones: el resultado depende de números justos, así que es frágil.`,
  };
}

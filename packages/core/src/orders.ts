import type { Direction } from "./types";

// Órdenes stop de entrada ("entra si rompe", la Stop Market de Binance): esperan a que el precio
// pase un nivel y entonces entran a mercado. Un long se activa cuando el precio sube hasta el
// nivel; un short, cuando baja. Sirven para entrar en una ruptura sin mirar la pantalla.

/**
 * ¿Por qué no se puede poner este precio de activación? null si se puede. Tiene que quedar del
 * lado de la ruptura (un long, sobre el precio de ahora: si no, Binance la rechaza porque se
 * activaría al tiro) y entre el stop y el objetivo.
 */
export function stopTriggerProblem(direction: Direction, trigger: number, current: number, stop: number, target: number): string | null {
  const long = direction === "long";
  if (!(trigger > 0)) return "Escribe el precio de activación.";
  if (long ? trigger <= current : trigger >= current) {
    return long
      ? "Una orden stop de un long se activa cuando el precio sube: el nivel tiene que quedar sobre el precio de ahora."
      : "Una orden stop de un short se activa cuando el precio baja: el nivel tiene que quedar bajo el precio de ahora.";
  }
  if (long ? trigger <= stop || trigger >= target : trigger >= stop || trigger <= target) {
    return "El precio de activación tiene que quedar entre el stop y el objetivo.";
  }
  return null;
}

/** ¿Se activó la orden stop con los precios de este rango (el máximo y el mínimo desde la última revisión)? */
export function stopTriggered(direction: Direction, trigger: number, range: { high: number; low: number }): boolean {
  return direction === "long" ? range.high >= trigger : range.low <= trigger;
}

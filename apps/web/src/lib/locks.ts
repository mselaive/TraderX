import type { ProtectionLock } from "@tradex/core";

/**
 * Por qué los frenos no dejan abrir una operación, en una frase: la pausa con hora que dura más
 * (las pausas vienen ordenadas de la que más dura a la que menos) y, si además llegó al máximo de
 * operaciones abiertas o de riesgo abierto, que no tienen hora de término, eso al final.
 */
export function blockedMessage(locks: readonly ProtectionLock[], formatTime: (time: number) => string): string {
  const timed = locks.find((lock) => lock.until !== null);
  const untimed = locks.find((lock) => lock.until === null);
  const when = (lock: ProtectionLock) => lock.untilText ?? "mientras siga activo";
  // Una pausa de una sola moneda (enfriamiento, moneda perdedora) no frena las demás: se nombra.
  const where = (lock: ProtectionLock) => (lock.symbol ? ` en ${lock.symbol.replace(/USDT$/, "")}` : "");
  const pause = timed && `${timed.title}: tus frenos de seguridad no dejan abrir operaciones${where(timed)} hasta el ${formatTime(timed.until!)}.`;
  const reached = (lock: ProtectionLock) => (lock.kind === "riesgo_abierto" ? "tu máximo de riesgo abierto" : "tu máximo de operaciones abiertas");
  if (pause && untimed) return `${pause} Además llegaste a ${reached(untimed)}: no puedes abrir otra ${when(untimed)}.`;
  if (pause) return pause;
  if (untimed) return `${untimed.title}: tus frenos de seguridad no dejan abrir otra ${when(untimed)}.`;
  return "Tus frenos de seguridad no dejan abrir operaciones ahora.";
}

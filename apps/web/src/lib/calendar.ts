import "server-only";
import { parseCalendar, type EconomicEvent } from "@tradex/core";

// La agenda económica de la semana (el calendario gratuito de ForexFactory): los datos de EE.UU. que
// más mueven al cripto. Se guarda una hora (el sitio pide no consultarlo a cada rato). Si no
// responde, la página sale sin la agenda.

const CALENDAR_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
/** Si falló, no se vuelve a intentar por este rato (las páginas no esperan a un sitio caído). */
const RETRY_AFTER_MS = 10 * 60_000;
let failedAt = 0;

export async function getEconomicCalendar(): Promise<EconomicEvent[]> {
  if (Date.now() - failedAt < RETRY_AFTER_MS) return [];
  try {
    const response = await fetch(CALENDAR_URL, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(3_000) });
    if (!response.ok) throw new Error(`respondió ${response.status}`);
    return parseCalendar(await response.json());
  } catch {
    failedAt = Date.now();
    return [];
  }
}

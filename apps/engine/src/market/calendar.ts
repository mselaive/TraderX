import { parseCalendar, type EconomicEvent } from "@tradex/core";

export { agendaLines } from "@tradex/core";

// La agenda económica de la semana (el calendario gratuito de ForexFactory, sin clave). Se guarda
// una hora en memoria: el calendario cambia poco y el sitio pide no consultarlo a cada rato.

const CALENDAR_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
const HOUR = 3_600_000;
/** Si falló, no se vuelve a intentar por este rato (los briefings no esperan a un sitio caído). */
const RETRY_AFTER_MS = 10 * 60_000;
let cached: { at: number; events: EconomicEvent[] } | null = null;
let failedAt = 0;

/** Los eventos de esta semana (de domingo a sábado). Si no responde, lanza el error. */
export async function getEconomicCalendar(now = Date.now()): Promise<EconomicEvent[]> {
  if (cached && now - cached.at < HOUR) return cached.events;
  if (now - failedAt < RETRY_AFTER_MS) throw new Error("El calendario económico no respondió hace poco");
  try {
    const response = await fetch(CALENDAR_URL, { signal: AbortSignal.timeout(5_000) });
    if (!response.ok) throw new Error(`El calendario económico respondió ${response.status}`);
    const events = parseCalendar(await response.json());
    cached = { at: now, events };
    return events;
  } catch (error) {
    failedAt = now;
    throw error;
  }
}

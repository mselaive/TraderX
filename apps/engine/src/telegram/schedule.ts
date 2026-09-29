// Cuándo le toca el briefing diario a cada usuario.

/** Un briefing con más horas que esto no se manda solo: se espera el del día. */
export const MAX_BRIEFING_AGE_HOURS = 20;

export interface BriefingSchedule {
  briefing_hour: number;
  timezone: string;
  telegram_last_briefing_at: string | null;
}

/** Hora local (0-23) y medianoche de hoy en una zona horaria. */
export function localClock(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const localAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  const offset = localAsUtc - Math.floor(now.getTime() / 1000) * 1000;
  return { hour: get("hour"), midnight: new Date(Date.UTC(get("year"), get("month") - 1, get("day")) - offset) };
}

/**
 * Toca mandar el briefing cuando ya es su hora (o más tarde, si el bot estuvo apagado), todavía
 * no recibió uno hoy y hay un briefing reciente que no le hayamos mandado antes.
 */
export function briefingDue(profile: BriefingSchedule, snapshotTakenAt: string | null, now = new Date()): boolean {
  if (!snapshotTakenAt) return false;
  const clock = localClock(profile.timezone, now);
  if (clock.hour < profile.briefing_hour) return false;
  const lastSent = profile.telegram_last_briefing_at ? new Date(profile.telegram_last_briefing_at) : null;
  if (lastSent && lastSent >= clock.midnight) return false;
  const takenAt = new Date(snapshotTakenAt);
  if (now.getTime() - takenAt.getTime() > MAX_BRIEFING_AGE_HOURS * 3_600_000) return false;
  return !lastSent || takenAt > lastSent;
}

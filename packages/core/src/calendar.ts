import { localDay } from "./daily";

// La agenda económica de EE.UU. (el calendario de ForexFactory): los datos que más mueven al cripto
// en minutos (la inflación, el empleo, la tasa de la Fed). Muchos bots los usan para no abrir
// operaciones justo antes: un stop ajustado puede saltar por el movimiento del momento.

export type EventImpact = "Low" | "Medium" | "High" | "Holiday";

export interface EconomicEvent {
  /** El nombre original (en inglés). */
  title: string;
  /** En palabras simples, en español (o el original si no se conoce). */
  name: string;
  /** La moneda del país: USD, EUR… */
  country: string;
  /** Cuándo sale (ms). */
  time: number;
  impact: EventImpact;
  forecast: string | null;
  previous: string | null;
}

/** Los nombres de los datos más importantes, en español simple (el primero que calce). */
const NAMES: ReadonlyArray<[RegExp, string]> = [
  [/^Core PCE Price Index/i, "PCE subyacente (la inflación que mira la Fed)"],
  [/^PCE Price Index/i, "Inflación PCE"],
  [/^Core CPI/i, "IPC subyacente (inflación sin alimentos ni energía)"],
  [/^CPI/i, "IPC (inflación)"],
  [/^Core PPI/i, "IPP subyacente (precios al productor)"],
  [/^PPI/i, "IPP (precios al productor)"],
  [/^Federal Funds Rate/i, "Decisión de tasas de la Fed"],
  [/^FOMC Statement/i, "Comunicado de la Fed"],
  [/^FOMC Press Conference/i, "Conferencia de prensa de la Fed"],
  [/^FOMC Meeting Minutes/i, "Minutas de la Fed"],
  [/^FOMC Economic Projections/i, "Proyecciones de la Fed"],
  [/^Fed Chair .*Speaks/i, "Habla el presidente de la Fed"],
  [/^Non-Farm Employment Change/i, "Empleo no agrícola (NFP)"],
  [/^ADP Non-Farm Employment Change/i, "Empleo privado (ADP)"],
  [/^Unemployment Rate/i, "Tasa de desempleo"],
  [/^Unemployment Claims/i, "Pedidos de subsidio por desempleo"],
  [/^Average Hourly Earnings/i, "Salarios por hora"],
  [/^Advance GDP/i, "PIB (primer dato)"],
  [/^Prelim GDP/i, "PIB (segundo dato)"],
  [/^Final GDP/i, "PIB (dato final)"],
  [/GDP/i, "PIB"],
  [/^Core Retail Sales/i, "Ventas minoristas sin autos"],
  [/^Retail Sales/i, "Ventas minoristas"],
  [/^ISM Manufacturing PMI/i, "PMI manufacturero (ISM)"],
  [/^ISM Services PMI/i, "PMI de servicios (ISM)"],
  [/^JOLTS Job Openings/i, "Vacantes de empleo (JOLTS)"],
];

/** El nombre sin el período: "IPC (inflación)" para el mensual y para el anual. */
export function eventBaseName(title: string): string {
  return NAMES.find(([pattern]) => pattern.test(title))?.[1] ?? title;
}

/** El nombre con el período, si lo tiene: "IPC (inflación), mensual" o "IPC (inflación), anual". */
export function eventName(title: string): string {
  const base = eventBaseName(title);
  if (base === title) return title;
  return /\bm\/m$/i.test(title) ? `${base}, mensual` : /\by\/y$/i.test(title) ? `${base}, anual` : base;
}

const IMPACTS: readonly EventImpact[] = ["Low", "Medium", "High", "Holiday"];
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);

/** Lee el calendario tal como lo entrega ForexFactory (los eventos que no se entienden se saltan). */
export function parseCalendar(raw: unknown): EconomicEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): EconomicEvent[] => {
    if (typeof item !== "object" || item === null) return [];
    const source = item as Record<string, unknown>;
    const title = text(source.title);
    const country = text(source.country);
    const time = Date.parse(String(source.date ?? ""));
    const impact = IMPACTS.find((i) => i === source.impact);
    if (!title || !country || !Number.isFinite(time) || !impact) return [];
    return [{ title, name: eventName(title), country, time, impact, forecast: text(source.forecast), previous: text(source.previous) }];
  });
}

/** Los datos de alto impacto de EE.UU. entre `from` y `to` (ms), del primero al último. */
export function importantEvents(events: readonly EconomicEvent[], from: number, to: number): EconomicEvent[] {
  return events.filter((e) => e.country === "USD" && e.impact === "High" && e.time >= from && e.time < to).sort((a, b) => a.time - b.time);
}

/** Los que salen a la misma hora, juntos (el PCE y el PIB suelen salir juntos a las 08:30 de Nueva York). */
export function groupByTime(events: readonly EconomicEvent[]): Array<{ time: number; events: EconomicEvent[] }> {
  const groups: Array<{ time: number; events: EconomicEvent[] }> = [];
  for (const event of [...events].sort((a, b) => a.time - b.time)) {
    const last = groups.at(-1);
    if (last && last.time === event.time) last.events.push(event);
    else groups.push({ time: event.time, events: [event] });
  }
  return groups;
}

const HOUR = 3_600_000;
const names = new Intl.ListFormat("es", { style: "long", type: "conjunction" });

/**
 * Los datos de alto impacto de EE.UU. de las próximas horas, una línea por hora, en la hora de quien
 * lo lee: "Mañana 09:30: PCE subyacente (la inflación que mira la Fed) y PIB (dato final)".
 */
export function agendaLines(events: readonly EconomicEvent[], now: number, timeZone: string, hours = 48): string[] {
  const clock = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
  const weekday = new Intl.DateTimeFormat("es", { weekday: "long", timeZone });
  const today = localDay(now, timeZone);
  const tomorrow = localDay(now + 24 * HOUR, timeZone);
  return groupByTime(importantEvents(events, now, now + hours * HOUR)).map(({ time, events: group }) => {
    const day = localDay(time, timeZone);
    const label = day === today ? "Hoy" : day === tomorrow ? "Mañana" : weekday.format(time).replace(/^./, (c) => c.toUpperCase());
    // El mensual y el anual del mismo dato salen juntos: en una línea basta con nombrarlo una vez.
    return `${label} ${clock.format(time)}: ${names.format([...new Set(group.map((e) => eventBaseName(e.title)))])}`;
  });
}

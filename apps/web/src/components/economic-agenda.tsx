import { groupByTime, importantEvents, type EconomicEvent } from "@tradex/core";
import { Panel } from "@/components/ui";

const DAY = 86_400_000;

/** "0.3%" → "0,3%" (el calendario viene con punto decimal). */
const decimalComma = (value: string | null) => value?.replace(/(\d)\.(\d)/g, "$1,$2") ?? null;

/**
 * La agenda de EE.UU. de los próximos días: los datos que más mueven al cripto en minutos (la
 * inflación, el empleo, la Fed), con lo que se espera y el dato anterior. En la hora de quien lo lee.
 */
export function EconomicAgenda({ events, now, timeZone }: { events: readonly EconomicEvent[]; now: number; timeZone: string }) {
  const groups = groupByTime(importantEvents(events, now, now + 7 * DAY));
  if (groups.length === 0) return null;
  const day = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", timeZone });
  const clock = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone });
  return (
    <Panel className="reveal space-y-3 p-5">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-ink">Agenda de EE.UU.</h3>
        <p className="text-xs text-ink-3">
          Los datos que más mueven al cripto en minutos, en tu hora. Un stop ajustado puede saltar por el movimiento del momento.
        </p>
      </div>
      <ul className="space-y-2.5">
        {groups.map((group) => (
          <li key={group.time} className="flex gap-3 text-sm">
            <span className="w-24 shrink-0 text-ink-3 tabular-nums">
              {day.format(group.time).replace(".", "")} · {clock.format(group.time)}
            </span>
            <span className="min-w-0 space-y-0.5">
              {group.events.map((event) => (
                <span key={event.title} className="block text-ink-2">
                  <span className="font-medium text-ink">{event.name}</span>
                  {(event.forecast || event.previous) && (
                    <span className="text-xs text-ink-3">
                      {" "}
                      · se espera {decimalComma(event.forecast) ?? "—"}
                      {event.previous && ` (antes ${decimalComma(event.previous)})`}
                    </span>
                  )}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink-4">Fuente: calendario económico de ForexFactory.</p>
    </Panel>
  );
}

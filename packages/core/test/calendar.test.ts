import { describe, expect, it } from "vitest";
import { agendaLines, eventName, groupByTime, importantEvents, parseCalendar } from "../src";

// Como lo entrega ForexFactory (la hora con la zona de Nueva York).
const FEED = [
  { title: "Core PCE Price Index m/m", country: "USD", date: "2026-09-30T08:30:00-04:00", impact: "High", forecast: "0.2%", previous: "0.3%" },
  { title: "Final GDP q/q", country: "USD", date: "2026-09-30T08:30:00-04:00", impact: "High", forecast: "3.3%", previous: "3.3%" },
  { title: "Chicago PMI", country: "USD", date: "2026-09-30T09:45:00-04:00", impact: "Medium", forecast: "47.5", previous: "47.1" },
  { title: "German Prelim CPI m/m", country: "EUR", date: "2026-09-30T08:00:00+02:00", impact: "High", forecast: "0.1%", previous: "0.1%" },
  { title: "Non-Farm Employment Change", country: "USD", date: "2026-10-02T08:30:00-04:00", impact: "High", forecast: "140K", previous: "" },
  { title: "Bank Holiday", country: "JPY", date: "not a date", impact: "Holiday" },
  "basura",
];

describe("agenda económica", () => {
  const events = parseCalendar(FEED);

  it("lee el calendario y salta lo que no entiende", () => {
    expect(events).toHaveLength(5);
    expect(events[0]).toEqual({
      title: "Core PCE Price Index m/m",
      name: "PCE subyacente (la inflación que mira la Fed), mensual",
      country: "USD",
      time: Date.UTC(2026, 8, 30, 12, 30),
      impact: "High",
      forecast: "0.2%",
      previous: "0.3%",
    });
    expect(events[4]!.previous).toBeNull();
    expect(parseCalendar({ not: "an array" })).toEqual([]);
  });

  it("pone nombres simples a los datos que más mueven el mercado", () => {
    expect(eventName("Final GDP q/q")).toBe("PIB (dato final)");
    expect(eventName("Federal Funds Rate")).toBe("Decisión de tasas de la Fed");
    expect(eventName("Core CPI m/m")).toBe("IPC subyacente (inflación sin alimentos ni energía), mensual");
    expect(eventName("CPI y/y")).toBe("IPC (inflación), anual");
    expect(eventName("ADP Non-Farm Employment Change")).toBe("Empleo privado (ADP)");
    expect(eventName("Something Else")).toBe("Something Else");
  });

  it("deja sólo los de alto impacto de EE.UU. en la ventana, y junta los que salen a la misma hora", () => {
    const from = Date.UTC(2026, 8, 29, 12);
    const day = importantEvents(events, from, from + 48 * 3_600_000);
    expect(day.map((e) => e.title)).toEqual(["Core PCE Price Index m/m", "Final GDP q/q"]);
    const groups = groupByTime(importantEvents(events, from, from + 7 * 86_400_000));
    expect(groups.map((g) => g.events.length)).toEqual([2, 1]);
    expect(groups[1]!.time).toBe(Date.UTC(2026, 9, 2, 12, 30));
  });

  it("arma la agenda en la hora de quien la lee, con los que salen juntos en una línea", () => {
    const now = Date.UTC(2026, 8, 29, 12);
    // En Chile (UTC−3 en septiembre), las 08:30 de Nueva York son las 09:30.
    expect(agendaLines(events, now, "America/Santiago")).toEqual(["Mañana 09:30: PCE subyacente (la inflación que mira la Fed) y PIB (dato final)"]);
    const withJobs = parseCalendar([
      ...FEED,
      { title: "Unemployment Rate", country: "USD", date: "2026-10-02T08:30:00-04:00", impact: "High", forecast: "4.3%", previous: "4.3%" },
    ]);
    expect(agendaLines(withJobs, now, "America/Santiago", 24 * 7)[1]).toBe("Viernes 09:30: Empleo no agrícola (NFP) y Tasa de desempleo");
    expect(agendaLines(events, now, "America/Santiago", 1)).toEqual([]);
    // El IPC mensual y el anual, a la misma hora: una sola vez en la línea.
    const cpi = parseCalendar([
      { title: "CPI m/m", country: "USD", date: "2026-10-01T08:30:00-04:00", impact: "High", forecast: "0.3%", previous: "0.4%" },
      { title: "CPI y/y", country: "USD", date: "2026-10-01T08:30:00-04:00", impact: "High", forecast: "3.0%", previous: "2.9%" },
    ]);
    expect(agendaLines(cpi, now, "America/Santiago", 72)).toEqual(["Jueves 09:30: IPC (inflación)"]);
    expect(cpi.map((e) => e.name)).toEqual(["IPC (inflación), mensual", "IPC (inflación), anual"]);
  });
});

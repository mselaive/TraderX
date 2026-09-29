// Resultado día por día, como /daily de freqtrade: cuánto cambió el valor del portafolio cada
// día (con lo abierto incluido) y qué operaciones se cerraron. Los días son los de la zona
// horaria del jugador.

const DAY = 86_400_000;

const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** El día local de un momento, como "2026-09-29". */
export function localDay(time: number, timeZone: string): string {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    dayFormats.set(timeZone, format);
  }
  return format.format(time);
}

/** El día `offset` días antes o después de otro ("2026-09-29", -1 → "2026-09-28"). */
export function shiftDay(day: string, offset: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + offset * DAY).toISOString().slice(0, 10);
}

export interface DayResult {
  /** Día local, "2026-09-29". */
  day: string;
  /** Valor al empezar y al terminar el día (hoy: el de ahora). */
  start: number;
  end: number;
  change: number;
  changePct: number;
  /** Operaciones cerradas ese día, cuántas ganaron y cuánto sumaron. */
  closed: number;
  wins: number;
  realized: number;
}

export interface DailyInput {
  /** Día local de hoy. */
  today: string;
  /** Cuántos días mostrar (el último es hoy). */
  days: number;
  /** Último valor del portafolio en cada día (pueden faltar días: se arrastra el anterior). */
  endOfDay: ReadonlyArray<{ day: string; equity: number }>;
  /** Operaciones cerradas, con su día local. */
  trades: ReadonlyArray<{ day: string; pnl: number }>;
  /**
   * Último valor conocido antes de la ventana (de cualquier fecha anterior). Sin él, si faltan fotos
   * justo antes de la ventana (el bot estuvo apagado), toda la ganancia histórica caería en un día.
   */
  baseline?: number | null;
  /** Valor si no hay nada antes de la ventana (el capital inicial). */
  initial: number;
  /** Valor de ahora: el final de hoy. */
  current: number;
}

/** Los últimos `days` días, del más antiguo a hoy. */
export function dailyResults(input: DailyInput): DayResult[] {
  const first = shiftDay(input.today, -(input.days - 1));
  const ends = new Map(input.endOfDay.map((e) => [e.day, e.equity]));
  // El valor al empezar la ventana es el último cierre de día anterior a ella.
  const before = input.endOfDay.filter((e) => e.day < first).sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  let previous = before?.equity ?? input.baseline ?? input.initial;

  const results: DayResult[] = [];
  for (let i = 0; i < input.days; i++) {
    const day = shiftDay(first, i);
    const start = previous;
    const end = day === input.today ? input.current : (ends.get(day) ?? start);
    const trades = input.trades.filter((t) => t.day === day);
    results.push({
      day,
      start,
      end,
      change: end - start,
      changePct: start > 0 ? ((end - start) / start) * 100 : 0,
      closed: trades.length,
      wins: trades.filter((t) => t.pnl > 0).length,
      realized: trades.reduce((sum, t) => sum + t.pnl, 0),
    });
    previous = end;
  }
  return results;
}

import type { DayResult } from "@tradex/core";
import { cn } from "@/components/ui";
import { formatSignedPct, formatSignedUsd } from "@/lib/format";

// Resultado día por día (como /daily de freqtrade): una barra por día que sube si el portafolio
// terminó arriba y baja si terminó abajo, con lo abierto incluido. Mismo cálculo que /semana.

const dayFormat = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", timeZone: "UTC" });

/** "2026-09-29" → fecha en UTC, para formatear el día local sin volver a convertir la hora. */
function dayTime(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

function dayText(d: DayResult, isToday: boolean): string {
  const closed = d.closed === 0 ? "" : ` · ${d.closed} ${d.closed === 1 ? "cerrada" : "cerradas"}`;
  return `${isToday ? "Hoy" : dayFormat.format(dayTime(d.day))}: ${formatSignedUsd(d.change)} (${formatSignedPct(d.changePct)})${closed}`;
}

const toneOf = (value: number) => (value > 0 ? "text-bull" : value < 0 ? "text-bear" : "text-ink-2");

export function DailyBars({ days, className }: { days: DayResult[]; className?: string }) {
  if (days.length === 0) return null;
  const scale = Math.max(0.01, ...days.map((d) => Math.abs(d.change)));
  const total = days.at(-1)!.end - days[0]!.start;
  const moving = days.filter((d) => Math.abs(d.change) >= 0.005);
  const best = moving.length > 1 ? moving.reduce((a, b) => (b.change > a.change ? b : a)) : null;
  const worst = moving.length > 1 ? moving.reduce((a, b) => (b.change < a.change ? b : a)) : null;
  const last = days.length - 1;
  const dayName = (day: string) => (day === days[last]!.day ? "hoy" : dayFormat.format(dayTime(day)));

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm font-semibold text-ink">Día por día</p>
        <p className="text-xs text-ink-3">
          Últimos {days.length} días: <span className={cn("font-medium tabular-nums", toneOf(total))}>{formatSignedUsd(total)}</span>
        </p>
      </div>
      <ol className="grid h-20 auto-cols-fr grid-flow-col gap-1" aria-label="Resultado de cada día">
        {days.map((d, i) => {
          const height = `${(Math.abs(d.change) / scale) * 50}%`;
          return (
            <li key={d.day} className="relative" title={dayText(d, i === last)}>
              <span className="sr-only">{dayText(d, i === last)}</span>
              <span className="absolute inset-x-0 top-1/2 h-px bg-rule" aria-hidden />
              {Math.abs(d.change) >= 0.005 && (
                <span
                  aria-hidden
                  className={cn("absolute inset-x-0.5 min-h-0.5 rounded-sm", d.change > 0 ? "bottom-1/2 bg-bull" : "top-1/2 bg-bear")}
                  style={{ height }}
                />
              )}
              {d.closed > 0 && <span aria-hidden className="absolute bottom-0 left-1/2 size-1 -translate-x-1/2 rounded-full bg-ink-3" />}
            </li>
          );
        })}
      </ol>
      <ol className="grid auto-cols-fr grid-flow-col gap-1 text-center text-[11px] text-ink-3 tabular-nums" aria-hidden>
        {days.map((d, i) => (
          <li key={d.day} className={cn(i === last && "font-medium text-ink-2")}>
            {i === last ? "hoy" : Number(d.day.slice(8))}
          </li>
        ))}
      </ol>
      {(best || worst) && (
        <p className="text-xs text-ink-3">
          {best && best.change > 0 && (
            <>
              Mejor día: {dayName(best.day)} <span className="text-bull tabular-nums">{formatSignedUsd(best.change)}</span>
            </>
          )}
          {best && best.change > 0 && worst && worst.change < 0 && " · "}
          {worst && worst.change < 0 && (
            <>
              Peor día: {dayName(worst.day)} <span className="text-bear tabular-nums">{formatSignedUsd(worst.change)}</span>
            </>
          )}
          . El punto marca los días en que cerraste operaciones.
        </p>
      )}
    </div>
  );
}

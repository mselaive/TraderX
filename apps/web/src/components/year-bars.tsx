import type { YearResult } from "@tradex/core";
import { cn } from "@/components/ui";
import { formatSignedPct } from "@/lib/format";

/**
 * Resultado promedio por operación en cada año, en barras que crecen desde el cero: a la derecha
 * si ganó y a la izquierda si perdió. Sirve para ver si una estrategia sólo funcionó en una época.
 */
export function YearBars({ years, className }: { years: YearResult[]; className?: string }) {
  const values = years.map((y) => y.avgPct ?? 0);
  const scale = Math.max(0.5, ...values.map(Math.abs));
  if (years.length === 0) return <p className={cn("text-xs text-ink-3", className)}>Sin operaciones en la prueba.</p>;
  return (
    <ul className={cn("space-y-1.5", className)} aria-label="Promedio por operación en cada año">
      {years.map((y) => {
        const value = y.avgPct ?? 0;
        const width = `${(Math.abs(value) / scale) * 50}%`;
        return (
          <li key={y.year} className="grid grid-cols-[2.5rem_minmax(0,1fr)_6.5rem] items-center gap-2 text-xs">
            <span className="text-ink-3 tabular-nums">{y.year}</span>
            <span className="relative h-2 rounded-sm bg-inset" aria-hidden>
              <span className="absolute inset-y-0 left-1/2 w-px bg-rule-strong" />
              <span
                className={cn("absolute inset-y-0 rounded-sm", value >= 0 ? "left-1/2 bg-bull" : "right-1/2 bg-bear")}
                style={{ width }}
              />
            </span>
            <span className="text-right tabular-nums">
              <span className={cn("font-medium", value > 0 ? "text-bull" : value < 0 ? "text-bear" : "text-ink-2")}>{formatSignedPct(value, 2)}</span>{" "}
              <span className="text-ink-3">({y.trades})</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

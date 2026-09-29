import { bestMonthDependence, yearlyFromMonths, type MonthResult } from "@tradex/core";
import { cn } from "@/components/ui";
import { formatSignedPct } from "@/lib/format";

// El mapa de calor mensual (como el de QuantStats): un renglón por año y una celda por mes, con el
// color según cuánto ganó o perdió. Muestra si gana parejo o sólo en unos pocos meses buenos.

const MONTHS = ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MONTH_NAMES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Intensidad del color según el tamaño del resultado (hasta ±15 % se ve cada vez más fuerte). */
function tone(value: number): string {
  const strength = Math.min(1, Math.abs(value) / 15);
  if (Math.abs(value) < 0.05) return "bg-inset text-ink-3";
  const level = strength > 0.66 ? 3 : strength > 0.33 ? 2 : 1;
  if (value > 0) return level === 3 ? "bg-bull/45 text-ink" : level === 2 ? "bg-bull/30 text-ink" : "bg-bull/15 text-ink-2";
  return level === 3 ? "bg-bear/45 text-ink" : level === 2 ? "bg-bear/30 text-ink" : "bg-bear/15 text-ink-2";
}

export function MonthlyHeatmap({ months, className }: { months: readonly MonthResult[]; className?: string }) {
  if (months.length === 0) return null;
  const years = yearlyFromMonths(months);
  const cell = (year: number, month: number) => months.find((m) => m.year === year && m.month === month);
  const positive = months.filter((m) => m.returnPct > 0.05).length;
  const negative = months.filter((m) => m.returnPct < -0.05).length;
  const worst = months.reduce((a, b) => (b.returnPct < a.returnPct ? b : a));
  // ¿Cuánto depende del mejor mes? El total compuesto sin él (como sacar la mejor moneda).
  const { best, totalPct, withoutBestPct } = bestMonthDependence(months)!;
  const showWithoutBest = months.length >= 6 && best.returnPct > 0;
  const dependsOnBest = totalPct > 0 && withoutBestPct <= 0;

  return (
    <div className={cn("space-y-3", className)}>
      <div className="relative overflow-x-auto">
        {/* Columnas fijas: los meses del mismo ancho y el total del año siempre a la vista en un celular. */}
        <table className="w-full min-w-[19rem] table-fixed border-separate border-spacing-0.5 text-center text-[11px] tabular-nums">
          <colgroup>
            <col className="w-9" />
            {MONTHS.map((_, i) => (
              <col key={MONTH_NAMES[i]} />
            ))}
            <col className="w-12" />
          </colgroup>
          <thead className="text-ink-3">
            <tr>
              <th scope="col" className="w-10 font-normal">
                <span className="sr-only">Año</span>
              </th>
              {MONTHS.map((m, i) => (
                <th key={MONTH_NAMES[i]} scope="col" className="font-normal" title={MONTH_NAMES[i]}>
                  {m}
                </th>
              ))}
              <th scope="col" className="pl-1 font-normal">
                Año
              </th>
            </tr>
          </thead>
          <tbody>
            {years.map(({ year, returnPct }) => (
              <tr key={year}>
                <th scope="row" className="pr-1 text-left font-normal text-ink-3">
                  {year}
                </th>
                {MONTHS.map((_, month) => {
                  const m = cell(year, month);
                  return (
                    <td
                      key={month}
                      className={cn("h-7 rounded-sm px-0", m ? tone(m.returnPct) : "")}
                      title={m ? `${MONTH_NAMES[month]} de ${year}: ${formatSignedPct(m.returnPct, 1)}` : undefined}
                    >
                      {m ? (Math.abs(m.returnPct) < 0.05 ? "0" : Math.round(m.returnPct)) : ""}
                    </td>
                  );
                })}
                <td className={cn("rounded-sm pl-1 font-semibold", returnPct > 0 ? "text-bull" : returnPct < 0 ? "text-bear" : "text-ink-3")}>
                  {formatSignedPct(returnPct, 0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-3">
        En % del portafolio, redondeado. Ganó {positive} de {months.length} meses y perdió {negative}. El mejor fue {MONTH_NAMES[best.month]} de {best.year} (
        {formatSignedPct(best.returnPct, 1)}) y el peor, {MONTH_NAMES[worst.month]} de {worst.year} ({formatSignedPct(worst.returnPct, 1)}).
        {showWithoutBest && (
          <span className={cn("block pt-1", dependsOnBest ? "font-medium text-risk-4" : "")}>
            Sin ese mejor mes habría terminado en {formatSignedPct(withoutBestPct, 1)} (en vez de {formatSignedPct(totalPct, 1)})
            {dependsOnBest ? ": toda la ganancia depende de un solo mes bueno." : "."}
          </span>
        )}
      </p>
    </div>
  );
}

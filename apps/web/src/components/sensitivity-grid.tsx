import type { ExitRules, SensitivityCell } from "@tradex/core";
import { cn } from "@/components/ui";
import { formatNumber, formatSignedPct } from "@/lib/format";
import { sensitivityVerdict } from "@/lib/sensitivity";

// Prueba de sensibilidad: la misma estrategia con el stop y el objetivo un 25 % más cerca o más
// lejos. Es la versión honesta del optimizador de freqtrade: no se elige la mejor combinación,
// se mira si la estrategia gana en casi todas (robusta) o sólo con sus números justos (frágil).

const multiple = (value: number) => `${formatNumber(value, 2)} ATR`;

export function SensitivityGrid({ cells, exits, className }: { cells: readonly SensitivityCell[]; exits: ExitRules; className?: string }) {
  const verdict = sensitivityVerdict(cells);
  if (!verdict) return null;
  const stopFactors = [...new Set(cells.map((c) => c.stopFactor))].sort((a, b) => a - b);
  const targetFactors = [...new Set(cells.map((c) => c.targetFactor))].sort((a, b) => a - b);
  const cellAt = (stop: number, target: number) => cells.find((c) => c.stopFactor === stop && c.targetFactor === target);
  const targetLabel = (factor: number) =>
    exits.target.kind === "atr"
      ? `Objetivo ${multiple(exits.target.atr * factor)}`
      : exits.target.kind === "mastil"
        ? `Objetivo ${formatNumber(exits.target.factor * factor, 2)} mástil`
        : "Objetivo en la media";

  return (
    <div className={cn("space-y-3", className)}>
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-ink-3">
            <tr>
              <th scope="col" className="py-2 pr-3 text-left font-normal">
                <span className="sr-only">Stop</span>
              </th>
              {targetFactors.map((t) => (
                <th key={t} scope="col" className="px-2 py-2 text-center font-normal">
                  {targetLabel(t)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stopFactors.map((s) => (
              <tr key={s}>
                <th scope="row" className="py-1 pr-3 text-left text-xs font-normal whitespace-nowrap text-ink-3">
                  Stop {multiple(exits.stopAtr * s)}
                </th>
                {targetFactors.map((t) => {
                  const cell = cellAt(s, t);
                  const avg = cell?.avgPct ?? null;
                  const own = s === 1 && t === 1;
                  return (
                    <td key={t} className="p-1">
                      <span
                        className={cn(
                          "block rounded px-2 py-2 text-center font-medium tabular-nums",
                          avg === null ? "bg-inset text-ink-3" : avg > 0 ? "bg-bull/10 text-bull" : "bg-bear/10 text-bear",
                          own && "ring-1 ring-gold",
                        )}
                        title={cell ? `${cell.trades} operaciones · ${formatNumber(cell.winRatePct ?? 0, 0)}% de acierto` : undefined}
                      >
                        {formatSignedPct(avg)}
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-3">Promedio por operación sumando todas las monedas. Con borde dorado, los números de la estrategia.</p>
      <p
        className={cn(
          "rounded-lg border-l-2 bg-inset px-4 py-3 text-sm text-ink-2",
          verdict.tone === "bull" ? "border-bull" : verdict.tone === "bear" ? "border-bear" : "border-risk-3",
        )}
      >
        {verdict.text}
      </p>
    </div>
  );
}

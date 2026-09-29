import type { OutcomeStats } from "@tradex/core";
import { cn } from "@/components/ui";
import { formatNumber, formatSignedPct } from "@/lib/format";

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "bull" | "bear" }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-ink-3" title={hint}>
        {label}
      </dt>
      <dd className={cn("text-sm font-semibold tabular-nums", tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : "text-ink")}>
        {value}
      </dd>
    </div>
  );
}

const toneOf = (value: number | null) => (value === null ? undefined : value > 0 ? "bull" : value < 0 ? "bear" : undefined);

/** Las cifras clave de una prueba con el pasado (resultados en % del precio, sin apalancamiento). */
export function StrategyStatGrid({ stats, compact = false, className }: { stats: OutcomeStats; compact?: boolean; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3", className)}>
      <Stat label="Operaciones" value={formatNumber(stats.trades, 0)} />
      <Stat label="Acierto" value={stats.winRatePct === null ? "—" : `${formatNumber(stats.winRatePct, 1)}%`} hint="Porcentaje de operaciones que terminaron ganando" />
      <Stat
        label="Promedio por operación"
        value={formatSignedPct(stats.avg)}
        tone={toneOf(stats.avg)}
        hint="Lo que ganó o perdió en promedio cada operación, después de comisiones y funding"
      />
      <Stat
        label="Factor de ganancia"
        value={stats.profitFactor === null ? "—" : formatNumber(stats.profitFactor, 2)}
        hint="Lo que sumaron las ganadoras dividido por lo que sumaron las perdedoras. Sobre 1 gana; sobre 1,25 gana con margen"
      />
      <Stat label="Peor racha" value={`${stats.maxLossStreak} ${stats.maxLossStreak === 1 ? "pérdida" : "pérdidas"} seguidas`} hint="Cuántas veces seguidas perdió como máximo" />
      {!compact && (
        <Stat
          label="Ganancia / pérdida media"
          value={`${formatSignedPct(stats.avgWin, 1)} / ${formatSignedPct(stats.avgLoss, 1)}`}
          hint="Cuánto ganó en promedio cuando ganó, y cuánto perdió cuando perdió"
        />
      )}
    </dl>
  );
}

const REASONS = [
  { key: "objetivo", label: "Objetivo", className: "bg-bull" },
  { key: "objetivo_movil", label: "Objetivo acercado", className: "bg-bull/70" },
  { key: "stop_movil", label: "Stop movido", className: "bg-bull/45" },
  { key: "tiempo", label: "Plazo", className: "bg-ink-3" },
  { key: "stop", label: "Stop", className: "bg-bear/70" },
  { key: "liquidacion", label: "Liquidación", className: "bg-bear" },
] as const;

/**
 * Cómo terminaron las operaciones: una barra repartida por motivo de cierre. Con lo que sumó cada
 * motivo, una tabla como el análisis por salida de freqtrade: qué salida paga y cuál cuesta.
 */
export function ExitReasonBar({
  byReason,
  byReasonTotal,
  className,
}: {
  byReason: Record<string, number>;
  byReasonTotal?: Record<string, number>;
  className?: string;
}) {
  const total = Object.values(byReason).reduce((sum, n) => sum + n, 0);
  if (total === 0) return null;
  const parts = REASONS.filter((r) => (byReason[r.key] ?? 0) > 0);
  const share = (key: string) => formatNumber(((byReason[key] ?? 0) / total) * 100, 0);
  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex h-2.5 overflow-hidden rounded-sm bg-inset" aria-hidden>
        {parts.map((r) => (
          <span key={r.key} className={r.className} style={{ width: `${((byReason[r.key] ?? 0) / total) * 100}%` }} />
        ))}
      </div>
      {byReasonTotal ? (
        <table className="w-full text-xs tabular-nums">
          <caption className="caption-bottom pt-1.5 text-left text-xs text-ink-3">
            En % del precio, sin apalancamiento. La suma junta el resultado de cada operación, sin reinvertir: muestra qué salida paga y
            cuál cuesta.
          </caption>
          <thead className="text-ink-3">
            <tr>
              <th scope="col" className="py-1 text-left font-normal">
                Salida
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Operaciones
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Promedio
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Suma
              </th>
            </tr>
          </thead>
          <tbody>
            {parts.map((r) => {
              const count = byReason[r.key] ?? 0;
              const sum = byReasonTotal[r.key] ?? 0;
              const tone = sum > 0 ? "text-bull" : sum < 0 ? "text-bear" : "text-ink-2";
              return (
                <tr key={r.key} className="border-t border-rule">
                  <th scope="row" className="py-1.5 text-left font-normal text-ink-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span className={cn("size-2 rounded-sm", r.className)} aria-hidden />
                      {r.label}
                    </span>
                  </th>
                  <td className="py-1.5 text-right text-ink-2">
                    {formatNumber(count, 0)} <span className="text-ink-3">({share(r.key)}%)</span>
                  </td>
                  <td className={cn("py-1.5 text-right", tone)}>{formatSignedPct(count > 0 ? sum / count : null, 1)}</td>
                  <td className={cn("py-1.5 text-right", tone)}>{formatSignedPct(sum, 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
          {parts.map((r) => (
            <li key={r.key} className="flex items-center gap-1.5">
              <span className={cn("size-2 rounded-sm", r.className)} aria-hidden />
              {r.label} <span className="text-ink-3 tabular-nums">{share(r.key)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import type { Direction } from "@tradex/core";
import { formatPrice } from "@/lib/format";

// Precio reciente contra los niveles de una operación: zona de entrada (banda dorada),
// objetivo (verde), stop (rojo) y liquidación si cae dentro del rango. Muestra qué tan
// cerca está el precio de cada nivel. Una sola serie: sin leyenda, los niveles van rotulados.

const H = 240;
const PLOT_LEFT = 8;
const TOP = 14;
const BOTTOM = 222;
/** Espacio a la derecha para los rótulos de los niveles. */
const LABELS = 172;

interface Level {
  key: string;
  price: number;
  label: string;
  line: string;
  text: string;
}

function pctText(from: number, to: number): string {
  const pct = ((to - from) / from) * 100;
  const abs = new Intl.NumberFormat("es", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.abs(pct));
  return `${pct >= 0 ? "+" : "−"}${abs}%`;
}

export function LevelsChart({
  prices,
  direction,
  entryLow,
  entryHigh,
  stop,
  target,
  liquidation,
  caption,
  width = 640,
  showPct = true,
}: {
  prices: readonly number[];
  direction: Direction;
  entryLow: number;
  entryHigh: number;
  stop: number;
  target: number;
  liquidation: number | null;
  caption: string;
  /** Ancho del dibujo: 640 en pantallas grandes, ~380 en celular para que el texto se lea. */
  width?: number;
  /** Porcentaje de distancia al final de cada rótulo (se oculta en celular). */
  showPct?: boolean;
}) {
  const W = width;
  const PLOT_RIGHT = W - (showPct ? LABELS : LABELS - 44);
  const series = prices.filter((p) => Number.isFinite(p) && p > 0);
  if (series.length < 2) return null;
  const now = series.at(-1)!;

  const core = [...series, entryLow, entryHigh, stop, target];
  let low = Math.min(...core);
  let high = Math.max(...core);
  // La liquidación sólo se dibuja si queda cerca; si no, se avisa en el borde.
  const span = high - low;
  const liqInside = liquidation !== null && liquidation > low - span * 0.6 && liquidation < high + span * 0.6;
  if (liqInside) {
    low = Math.min(low, liquidation!);
    high = Math.max(high, liquidation!);
  }
  const pad = (high - low) * 0.08 || now * 0.01;
  low -= pad;
  high += pad;

  const y = (price: number) => TOP + (1 - (price - low) / (high - low)) * (BOTTOM - TOP);
  const x = (i: number) => PLOT_LEFT + (i / (series.length - 1)) * (PLOT_RIGHT - PLOT_LEFT);
  const line = series.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(p).toFixed(1)}`).join(" ");

  const levels: Level[] = [
    { key: "target", price: target, label: `Objetivo ${formatPrice(target)}`, line: "stroke-bull", text: "fill-bull" },
    { key: "stop", price: stop, label: `Stop ${formatPrice(stop)}`, line: "stroke-bear", text: "fill-bear" },
  ];
  if (liqInside) {
    levels.push({ key: "liq", price: liquidation!, label: `Liquidación ${formatPrice(liquidation!)}`, line: "stroke-risk-4", text: "fill-risk-4" });
  }

  // Separa las etiquetas que quedarían encimadas (mínimo 16 px entre ellas).
  const labelRows = [...levels, { key: "now", price: now, label: "", line: "", text: "" }]
    .map((l) => ({ ...l, ly: y(l.price) }))
    .sort((a, b) => a.ly - b.ly);
  for (let i = 1; i < labelRows.length; i++) {
    if (labelRows[i]!.ly - labelRows[i - 1]!.ly < 16) labelRows[i]!.ly = labelRows[i - 1]!.ly + 16;
  }
  const labelY = new Map(labelRows.map((l) => [l.key, l.ly]));

  const zoneTop = y(Math.max(entryLow, entryHigh));
  const zoneBottom = y(Math.min(entryLow, entryHigh));

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={caption}>
        {/* Zona de entrada */}
        <rect x={PLOT_LEFT} y={zoneTop} width={PLOT_RIGHT - PLOT_LEFT} height={Math.max(2, zoneBottom - zoneTop)} className="fill-gold/12" />
        <text x={PLOT_LEFT + 6} y={zoneTop - 5} className="fill-gold text-[11px] font-medium">
          Entrada {formatPrice(entryLow)} – {formatPrice(entryHigh)}
        </text>

        {levels.map((level) => (
          <g key={level.key}>
            <line x1={PLOT_LEFT} x2={PLOT_RIGHT} y1={y(level.price)} y2={y(level.price)} className={level.line} strokeWidth={1.5} />
            <line x1={PLOT_RIGHT} x2={PLOT_RIGHT + 10} y1={y(level.price)} y2={labelY.get(level.key)!} className={level.line} strokeWidth={1} />
            <text x={PLOT_RIGHT + 14} y={labelY.get(level.key)!} dominantBaseline="middle" className={`${level.text} text-[12px] font-semibold`}>
              {level.label}
            </text>
            {showPct && (
              <text x={W - 4} y={labelY.get(level.key)!} dominantBaseline="middle" textAnchor="end" className="fill-ink-3 text-[11px] tabular-nums">
                {pctText(now, level.price)}
              </text>
            )}
          </g>
        ))}

        {/* Precio de las últimas horas */}
        <path d={line} pathLength={1} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="draw-line stroke-ink" />
        <circle cx={x(series.length - 1)} cy={y(now)} r={4.5} className="fill-ink stroke-panel" strokeWidth={2} />
        <line x1={PLOT_RIGHT} x2={PLOT_RIGHT + 10} y1={y(now)} y2={labelY.get("now")!} className="stroke-ink-3" strokeWidth={1} />
        <text x={PLOT_RIGHT + 14} y={labelY.get("now")!} dominantBaseline="middle" className="fill-ink text-[12px] font-semibold">
          Ahora {formatPrice(now)}
        </text>
      </svg>
      <figcaption className="flex flex-wrap justify-between gap-2 text-xs text-ink-3">
        <span>{caption}</span>
        {liquidation !== null && !liqInside && (
          <span>
            Liquidación en {formatPrice(liquidation)} ({pctText(now, liquidation)}), fuera del gráfico
          </span>
        )}
        {liquidation === null && <span>A 1x no hay liquidación</span>}
        <span className="sr-only">{direction === "long" ? "Operación Long" : "Operación Short"}</span>
      </figcaption>
    </figure>
  );
}

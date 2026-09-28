import type { Direction } from "@tradex/core";
import { formatNumber } from "@/lib/format";

// La regla de riesgo: dónde quedan la liquidación, el stop, la entrada y el objetivo,
// medidos en "días normales" (ATR diario). Negativo = en contra de la operación.
const MIN_DAYS = -6;
const MAX_DAYS = 5;

function toDays(price: number, entry: number, atrPct: number, direction: Direction): number {
  const pct = ((price - entry) / entry) * 100;
  return (direction === "long" ? pct : -pct) / atrPct;
}

function position(days: number): number {
  const clamped = Math.min(MAX_DAYS, Math.max(MIN_DAYS, days));
  return 2 + ((clamped - MIN_DAYS) / (MAX_DAYS - MIN_DAYS)) * 96;
}

function anchor(pos: number): "start" | "middle" | "end" {
  if (pos < 9) return "start";
  if (pos > 91) return "end";
  return "middle";
}

interface Marker {
  days: number;
  label: string;
  row: number;
  line: string;
  text: string;
}

const ROW_Y = [16, 60, 76];

export function RiskRuler({
  direction,
  entry,
  stop,
  target,
  liquidationPrice,
  atrPct,
}: {
  direction: Direction;
  entry: number;
  stop: number;
  target: number;
  liquidationPrice: number | null;
  atrPct: number;
}) {
  const stopDays = toDays(stop, entry, atrPct, direction);
  const targetDays = toDays(target, entry, atrPct, direction);
  const liqDays = liquidationPrice === null ? null : toDays(liquidationPrice, entry, atrPct, direction);

  const markers: Marker[] = [
    { days: stopDays, label: "Stop", row: 0, line: "stroke-risk-3", text: "fill-risk-3" },
    { days: targetDays, label: targetDays > MAX_DAYS ? "Objetivo ›" : "Objetivo", row: 0, line: "stroke-bull", text: "fill-bull" },
    { days: 0, label: "Entrada", row: 1, line: "stroke-ink", text: "fill-ink" },
  ];
  if (liqDays !== null) {
    const beyond = liqDays < MIN_DAYS;
    markers.push({
      days: liqDays,
      label: beyond ? `‹ Liquidación a ${formatNumber(-liqDays)} días` : "Liquidación",
      // Si queda pegada a la entrada, baja a una tercera fila para no taparla.
      row: Math.abs(liqDays) < 1.8 ? 2 : 1,
      line: "stroke-bear",
      text: "fill-bear",
    });
  }

  const describe =
    `Stop a ${formatNumber(-stopDays)} días normales en contra, objetivo a ${formatNumber(targetDays)} a favor` +
    (liqDays === null ? ", sin liquidación." : `, liquidación a ${formatNumber(-liqDays)} en contra.`);

  return (
    <svg width="100%" height="84" role="img" aria-label={describe} className="overflow-visible text-xs">
      <rect x="2%" y="37" width="96%" height="2" className="fill-raised" />
      {Array.from({ length: MAX_DAYS - MIN_DAYS + 1 }, (_, i) => {
        const x = `${position(MIN_DAYS + i)}%`;
        return <line key={i} x1={x} x2={x} y1="34" y2="42" className="stroke-ink-4" />;
      })}
      <rect
        x={`${position(Math.min(stopDays, targetDays))}%`}
        y="36"
        width={`${Math.abs(position(targetDays) - position(stopDays))}%`}
        height="4"
        className="fill-gold/25"
      />
      {markers.map((m) => {
        const pos = position(m.days);
        const x = `${pos}%`;
        return (
          <g key={m.label}>
            <line x1={x} x2={x} y1="27" y2="49" strokeWidth="2" className={m.line} />
            <text x={x} y={ROW_Y[m.row]} textAnchor={anchor(pos)} className={`${m.text} font-medium`}>
              {m.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

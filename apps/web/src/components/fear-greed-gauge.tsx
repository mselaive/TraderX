import { cn } from "@/components/ui";

// Medidor semicircular del índice Fear & Greed: escala divergente de miedo (rojo) a
// codicia (verde) con un tramo neutro gris al medio, y una marca en el valor de hoy.
const ZONES = [
  { from: 0, to: 25, className: "stroke-bear" },
  { from: 25, to: 45, className: "stroke-risk-3" },
  { from: 45, to: 55, className: "stroke-ink-4" },
  { from: 55, to: 75, className: "stroke-risk-2" },
  { from: 75, to: 100, className: "stroke-bull" },
];

const CX = 70;
const CY = 66;
const R = 54;
const GAP_DEG = 1.6;

function point(value: number): [number, number] {
  const angle = Math.PI * (1 - value / 100);
  return [CX + R * Math.cos(angle), CY - R * Math.sin(angle)];
}

function arc(from: number, to: number): string {
  const pad = (GAP_DEG / 180) * 100 * 0.5;
  const [x1, y1] = point(from + (from > 0 ? pad : 0));
  const [x2, y2] = point(to - (to < 100 ? pad : 0));
  return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

export function FearGreedGauge({
  value,
  label,
  previousValue,
  className,
}: {
  value: number;
  label: string;
  previousValue: number | null;
  className?: string;
}) {
  const clamped = Math.min(100, Math.max(0, value));
  const delta = previousValue === null ? null : value - previousValue;
  return (
    <figure className={cn("flex flex-col items-center", className)}>
      <svg viewBox="0 0 140 76" className="w-full max-w-56" role="img" aria-label={`Índice Fear & Greed: ${value} de 100, ${label}`}>
        {ZONES.map((zone) => (
          <path key={zone.from} d={arc(zone.from, zone.to)} fill="none" strokeWidth={9} strokeLinecap="butt" className={cn(zone.className, "opacity-80")} />
        ))}
        {/* La marca se dibuja en el extremo izquierdo y gira hasta el valor. */}
        <g className="gauge-needle" style={{ ["--gauge-angle" as string]: `${(clamped / 100) * 180}deg` }}>
          <circle cx={CX - R} cy={CY} r={6.5} className="fill-ink stroke-panel" strokeWidth={2.5} />
        </g>
      </svg>
      <figcaption className="-mt-9 text-center">
        <span className="block text-3xl font-semibold text-ink">{value}</span>
        <span className="block text-sm text-ink-2 first-letter:uppercase">{label}</span>
        {delta !== null && (
          <span className="block text-xs text-ink-3">
            Ayer {previousValue}
            {delta !== 0 && ` (${delta > 0 ? "+" : ""}${delta})`}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

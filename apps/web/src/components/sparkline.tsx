import { cn } from "@/components/ui";

/**
 * Mini gráfica de precios: línea de 2 px con un velo del 10 %. El color lo decide el
 * número que va al lado (`change`), para que nunca haya una línea verde junto a un
 * porcentaje rojo; la serie debe cubrir el mismo periodo que ese número.
 */
export function Sparkline({
  values,
  change,
  width = 88,
  height = 28,
  label,
  className,
}: {
  values: readonly number[];
  /** Variación que se muestra junto a la gráfica (define el color). Sin ella, se usa la de la serie. */
  change?: number;
  width?: number;
  height?: number;
  /** Descripción para lectores de pantalla; sin ella la gráfica es decorativa. */
  label?: string;
  className?: string;
}) {
  const clean = values.filter((v) => Number.isFinite(v));
  if (clean.length < 2) return <span className={cn("inline-block", className)} style={{ width, height }} aria-hidden />;

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;
  const points = clean.map((v, i) => [(i / (clean.length - 1)) * width, 2 + (1 - (v - min) / span) * (height - 4)] as const);
  const line = points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  const up = change === undefined ? clean.at(-1)! >= clean[0]! : change >= 0;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("shrink-0 overflow-visible", up ? "text-bull" : "text-bear", className)}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <path d={`${line} L${width} ${height} L0 ${height} Z`} fill="currentColor" opacity={0.1} />
      <path
        d={line}
        pathLength={1}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="draw-line"
      />
    </svg>
  );
}

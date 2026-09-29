import type { Candle, Direction } from "@tradex/core";
import { cn } from "@/components/ui";
import { formatPrice } from "@/lib/format";

// Velas diarias con los patrones marcados: una franja detrás de las velas del patrón con su número
// arriba, y la bandera dibujada (el mástil, la pausa y el objetivo de repetir el mástil). Opcional:
// los niveles de una operación (entrada, stop y objetivo).

export type ChartTone = "bull" | "bear" | "neutral";

export interface CandleMark {
  /** Apertura de la última vela del patrón (ms). */
  time: number;
  /** Cuántas velas abarca. */
  span: number;
  /** Lo que va en el círculo (un número, para la lista de abajo). */
  label: string;
  tone: ChartTone;
}

export interface ChartFlag {
  direction: Direction;
  /** Aperturas de la primera vela del mástil, de la primera de la pausa y de la ruptura (ms). */
  poleFromTime: number;
  flagFromTime: number;
  time: number;
  poleStart: number;
  poleEnd: number;
  poleHeight: number;
  flagHigh: number;
  flagLow: number;
}

export interface ChartLevel {
  price: number;
  label: string;
  tone: "bull" | "bear" | "gold";
}

const BAND = { bull: "fill-bull/10", bear: "fill-bear/10", neutral: "fill-ink-2/10" } as const;
const MARKER = { bull: "stroke-bull", bear: "stroke-bear", neutral: "stroke-ink-2" } as const;
const MARKER_TEXT = { bull: "fill-bull", bear: "fill-bear", neutral: "fill-ink-2" } as const;
const LEVEL_LINE = { bull: "stroke-bull", bear: "stroke-bear", gold: "stroke-gold" } as const;
const LEVEL_TEXT = { bull: "fill-bull", bear: "fill-bear", gold: "fill-gold" } as const;

const TOP = 22;
const AXIS = 18;
const PLOT_LEFT = 6;

const dayLabel = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" });

export function CandleChart({
  candles,
  marks = [],
  flag,
  levels = [],
  caption,
  width = 640,
  height = 240,
  className,
}: {
  candles: readonly Candle[];
  marks?: readonly CandleMark[];
  flag?: ChartFlag;
  levels?: readonly ChartLevel[];
  caption: string;
  /** Ancho del dibujo: 640 en pantallas grandes, ~380 en celular para que el texto se lea. */
  width?: number;
  height?: number;
  className?: string;
}) {
  if (candles.length < 2) return null;
  const narrow = width < 480;
  // Con niveles, los rótulos llevan el nombre (en pantallas anchas) y el precio.
  const labels = levels.length > 0 ? (narrow ? 72 : 132) : narrow ? 64 : 92;
  const plotRight = width - labels;
  const bottom = height - AXIS;
  const indexOf = new Map(candles.map((c, i) => [c.openTime, i]));
  const flagIndex = flag ? { pole: indexOf.get(flag.poleFromTime), from: indexOf.get(flag.flagFromTime), at: indexOf.get(flag.time) } : null;
  const flagShown = flag && flagIndex && flagIndex.pole !== undefined && flagIndex.from !== undefined && flagIndex.at !== undefined;
  const breakout = flagShown ? candles[flagIndex.at!]!.close : null;
  const bookTarget = flagShown && breakout !== null ? breakout + (flag.direction === "long" ? 1 : -1) * flag.poleHeight : null;
  // El de una bandera bajista puede quedar bajo cero después de una caída muy grande: no se dibuja.
  const flagTarget = bookTarget !== null && bookTarget > 0 ? bookTarget : null;

  const prices = [
    ...candles.flatMap((c) => [c.high, c.low]),
    ...levels.map((l) => l.price),
    ...(flagTarget !== null ? [flagTarget] : []),
  ].filter((p) => Number.isFinite(p) && p > 0);
  let low = Math.min(...prices);
  let high = Math.max(...prices);
  const pad = (high - low) * 0.06 || high * 0.01;
  low -= pad;
  high += pad;

  const step = (plotRight - PLOT_LEFT) / candles.length;
  const body = Math.max(1.5, Math.min(10, step * 0.62));
  const x = (i: number) => PLOT_LEFT + step * (i + 0.5);

  // Los números de los patrones: los que terminan en la misma vela van juntos ("1·2"), y si uno
  // quedaría encima de otro, sube una fila (hasta tres).
  const byEnd = new Map<number, CandleMark[]>();
  for (const mark of marks) {
    const end = indexOf.get(mark.time);
    if (end !== undefined) byEnd.set(end, [...(byEnd.get(end) ?? []), mark]);
  }
  const rowRight: number[] = [];
  const markers = [...byEnd.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([end, group]) => {
      const start = Math.max(0, end - Math.max(...group.map((m) => m.span)) + 1);
      const text = group.map((m) => m.label).join("·");
      const tone: ChartTone = group.every((m) => m.tone === group[0]!.tone) ? group[0]!.tone : "neutral";
      const cx = (x(start) + x(end)) / 2;
      const w = Math.max(16, 8 + text.length * 6);
      let row = rowRight.findIndex((right) => cx - w / 2 >= right + 2);
      if (row === -1) row = Math.min(rowRight.length, 2);
      rowRight[row] = Math.max(rowRight[row] ?? Number.NEGATIVE_INFINITY, cx + w / 2);
      return { end, start, cx, text, tone, w, row };
    });
  const top = TOP + (Math.max(1, rowRight.length) - 1) * 18;

  const y = (price: number) => top + (1 - (price - low) / (high - low)) * (bottom - top);
  const last = candles.at(-1)!;
  const ticks = [...new Set([0, Math.floor((candles.length - 1) / 2), candles.length - 1])];
  // Los rótulos de la derecha (los niveles, el objetivo del mástil y el último cierre), sin
  // encimarse: de arriba hacia abajo, al menos 13 px entre uno y otro.
  const rightLabels = [
    ...levels.map((level) => ({
      key: `nivel-${level.label}`,
      price: level.price,
      text: narrow ? formatPrice(level.price) : `${level.label} ${formatPrice(level.price)}`,
      className: LEVEL_TEXT[level.tone],
    })),
    ...(flagTarget !== null ? [{ key: "mastil", price: flagTarget, text: narrow ? formatPrice(flagTarget) : `Mástil ${formatPrice(flagTarget)}`, className: "fill-gold" }] : []),
    ...(levels.length === 0 ? [{ key: "cierre", price: last.close, text: formatPrice(last.close), className: "fill-ink-2" }] : []),
  ].sort((a, b) => b.price - a.price);
  const placed: Array<(typeof rightLabels)[number] & { y: number }> = [];
  for (const label of rightLabels) {
    placed.push({ ...label, y: Math.max(y(label.price) + 4, (placed.at(-1)?.y ?? Number.NEGATIVE_INFINITY) + 13) });
  }

  return (
    <figure className={cn("space-y-2", className)}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={caption} className="h-auto w-full">
        <title>{caption}</title>
        {/* Las franjas de los patrones, detrás de las velas. */}
        {markers.map((m) => (
          <rect key={`band-${m.end}`} x={x(m.start) - step / 2} y={TOP - 18} width={step * (m.end - m.start + 1)} height={bottom - TOP + 18} className={BAND[m.tone]} />
        ))}

        {flagShown && (
          <g>
            <line
              x1={x(flagIndex.pole!)}
              y1={y(flag.poleStart)}
              x2={x(flagIndex.from! - 1)}
              y2={y(flag.poleEnd)}
              strokeWidth={2}
              strokeLinecap="round"
              className="stroke-gold/70"
            />
            <rect
              x={x(flagIndex.from!) - step / 2}
              y={y(flag.flagHigh)}
              width={step * (flagIndex.at! - flagIndex.from!)}
              height={Math.max(2, y(flag.flagLow) - y(flag.flagHigh))}
              rx={2}
              strokeDasharray="4 3"
              className="fill-gold/10 stroke-gold/70"
            />
            {/* El objetivo de los libros: repetir el mástil desde la ruptura. */}
            {flagTarget !== null && (
              <line
                x1={x(flagIndex.from!) - step / 2}
                x2={plotRight}
                y1={y(flagTarget)}
                y2={y(flagTarget)}
                strokeDasharray="4 3"
                className="stroke-gold/70"
              />
            )}
          </g>
        )}

        {levels.map((level) => (
          <line
            key={level.label}
            x1={PLOT_LEFT}
            x2={plotRight}
            y1={y(level.price)}
            y2={y(level.price)}
            strokeDasharray="5 4"
            className={cn(LEVEL_LINE[level.tone], "opacity-70")}
          />
        ))}

        {candles.map((c, i) => {
          const up = c.close >= c.open;
          const bodyTop = y(Math.max(c.open, c.close));
          const bodyBottom = y(Math.min(c.open, c.close));
          return (
            <g key={c.openTime}>
              <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} strokeWidth={1} className={up ? "stroke-bull" : "stroke-bear"} />
              <rect
                x={x(i) - body / 2}
                y={bodyTop}
                width={body}
                height={Math.max(1, bodyBottom - bodyTop)}
                className={up ? "fill-bull" : "fill-bear"}
              />
            </g>
          );
        })}

        {/* El número de cada patrón, sobre sus velas (los de una misma vela, juntos). */}
        {markers.map((m) => (
          <g key={`mark-${m.end}`}>
            <rect
              x={m.cx - m.w / 2}
              y={top - 17 - m.row * 18}
              width={m.w}
              height={16}
              rx={8}
              strokeWidth={1.5}
              className={cn("fill-panel", MARKER[m.tone])}
            />
            <text x={m.cx} y={top - 5 - m.row * 18} textAnchor="middle" className={cn("text-[10px] font-semibold", MARKER_TEXT[m.tone])}>
              {m.text}
            </text>
          </g>
        ))}

        {placed.map((label) => (
          <text key={label.key} x={plotRight + 6} y={label.y} className={cn(label.className, "text-[11px] tabular-nums")}>
            {label.text}
          </text>
        ))}

        {ticks.map((i) => (
          <text
            key={i}
            x={x(i)}
            y={height - 4}
            textAnchor={i === 0 ? "start" : i === candles.length - 1 ? "end" : "middle"}
            className="fill-ink-3 text-[11px]"
          >
            {dayLabel.format(candles[i]!.openTime)}
          </text>
        ))}
      </svg>
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}

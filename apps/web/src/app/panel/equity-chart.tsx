"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/components/ui";
import { formatUsd } from "@/lib/format";

// Valor del portafolio en el tiempo: una sola serie (dorada), una línea de referencia en el
// capital inicial y una cruz que sigue al puntero (o a las flechas del teclado). La variante
// "historia" es para períodos de años (una prueba con el pasado): fechas con mes y año.

interface Point {
  t: string;
  equity: number;
}

const PLOT_TOP = 14;
const PLOT_HEIGHT = 168;
const AXIS_BAND = 28;
const Y_GUTTER = 72;

function niceStep(range: number, count: number): number {
  const raw = range / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

export function EquityChart({
  points,
  initial,
  timeZone,
  variant = "vivo",
}: {
  points: Point[];
  initial: number;
  timeZone: string;
  variant?: "vivo" | "historia";
}) {
  const history = variant === "historia";
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const data = useMemo(() => points.map((p) => ({ time: new Date(p.t).getTime(), value: p.equity })), [points]);
  const dateTime = useMemo(
    () =>
      new Intl.DateTimeFormat(
        "es",
        history ? { day: "numeric", month: "short", year: "numeric", timeZone } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone },
      ),
    [timeZone, history],
  );
  const shortDate = useMemo(
    () => new Intl.DateTimeFormat("es", history ? { month: "short", year: "numeric", timeZone } : { day: "numeric", month: "short", timeZone }),
    [timeZone, history],
  );

  const plotWidth = Math.max(0, width - Y_GUTTER);
  const t0 = data[0]!.time;
  const t1 = data.at(-1)!.time;
  const values = [...data.map((d) => d.value), initial];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low) * 0.2 || Math.max(1, high * 0.004);
  const min = low - pad;
  const max = high + pad;
  const step = niceStep(max - min, 3);
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) ticks.push(v);
  const decimals = step < 1 ? 2 : 0;
  const tickFormat = new Intl.NumberFormat("es", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: "always",
  });

  const x = (time: number) => (t1 === t0 ? plotWidth : ((time - t0) / (t1 - t0)) * plotWidth);
  const y = (value: number) => PLOT_TOP + (1 - (value - min) / (max - min)) * PLOT_HEIGHT;
  const line = data.map((d, i) => `${i === 0 ? "M" : "L"}${x(d.time).toFixed(1)} ${y(d.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(t1).toFixed(1)} ${PLOT_TOP + PLOT_HEIGHT} L0 ${PLOT_TOP + PLOT_HEIGHT} Z`;
  const last = data.at(-1)!;
  const change = last.value - initial;
  const shown = active === null ? null : data[active]!;

  function nearest(clientX: number) {
    const rect = frame.current!.getBoundingClientRect();
    const px = clientX - rect.left;
    let best = 0;
    for (let i = 1; i < data.length; i++) {
      if (Math.abs(x(data[i]!.time) - px) < Math.abs(x(data[best]!.time) - px)) best = i;
    }
    return best;
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = active ?? data.length - 1;
    const next =
      event.key === "ArrowLeft" ? current - 1 : event.key === "ArrowRight" ? current + 1 : event.key === "Home" ? 0 : event.key === "End" ? data.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    setActive(Math.min(data.length - 1, Math.max(0, next)));
  }

  return (
    <div className="space-y-2">
      <div
        ref={frame}
        tabIndex={0}
        role="group"
        aria-roledescription="gráfico"
        aria-label={`${history ? "Valor del portafolio simulado" : "Valor de tu portafolio"} desde ${shortDate.format(t0)}: de ${formatUsd(data[0]!.value)} a ${formatUsd(last.value)}. Usa las flechas para recorrer los puntos.`}
        className="relative touch-pan-y rounded outline-offset-4 select-none"
        style={{ height: PLOT_TOP + PLOT_HEIGHT + AXIS_BAND }}
        onPointerMove={(e: PointerEvent<HTMLDivElement>) => setActive(nearest(e.clientX))}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(data.length - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={onKeyDown}
      >
        {width > 0 && (
          <svg width={width} height={PLOT_TOP + PLOT_HEIGHT + AXIS_BAND} className="absolute inset-0 overflow-visible" aria-hidden>
            <defs>
              <linearGradient id="equity-wash" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--color-gold)" stopOpacity={0.14} />
                <stop offset="100%" stopColor="var(--color-gold)" stopOpacity={0} />
              </linearGradient>
            </defs>
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={0} x2={plotWidth} y1={y(tick)} y2={y(tick)} className="stroke-rule" strokeWidth={1} />
                <text x={plotWidth + 10} y={y(tick)} dominantBaseline="middle" className="fill-ink-3 text-[11px] tabular-nums">
                  {tickFormat.format(tick)}
                </text>
              </g>
            ))}
            <line x1={0} x2={plotWidth} y1={y(initial)} y2={y(initial)} className="stroke-ink-4" strokeWidth={1} />
            <text x={4} y={y(initial) - 6} className="fill-ink-3 text-[11px]">
              Capital inicial
            </text>
            <path d={area} fill="url(#equity-wash)" />
            <path d={line} pathLength={1} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="draw-line stroke-gold" />
            <circle cx={x(last.time)} cy={y(last.value)} r={4} className="fill-gold stroke-panel" strokeWidth={2} />
            <text x={0} y={PLOT_TOP + PLOT_HEIGHT + 20} className="fill-ink-3 text-[11px]">
              {shortDate.format(t0)}
            </text>
            <text x={plotWidth} y={PLOT_TOP + PLOT_HEIGHT + 20} textAnchor="end" className="fill-ink-3 text-[11px]">
              {history ? shortDate.format(t1) : "Ahora"}
            </text>
            {shown && (
              <g>
                <line x1={x(shown.time)} x2={x(shown.time)} y1={PLOT_TOP} y2={PLOT_TOP + PLOT_HEIGHT} className="stroke-ink-3" strokeWidth={1} />
                <circle cx={x(shown.time)} cy={y(shown.value)} r={4.5} className="fill-gold stroke-panel" strokeWidth={2} />
              </g>
            )}
          </svg>
        )}
        {shown && (
          <div
            className="pointer-events-none absolute z-10 min-w-36 rounded border border-rule-strong bg-raised px-3 py-2 shadow-lg"
            style={{
              left: Math.min(Math.max(x(shown.time) - 72, 0), Math.max(0, plotWidth - 144)),
              top: Math.max(0, y(shown.value) - 76),
            }}
          >
            <p className="text-sm font-semibold text-ink tabular-nums">{formatUsd(shown.value)}</p>
            <p className={cn("text-xs tabular-nums", shown.value - initial >= 0 ? "text-bull" : "text-bear")}>
              {shown.value - initial >= 0 ? "+" : ""}
              {formatUsd(shown.value - initial)} desde el inicio
            </p>
            <p className="text-xs text-ink-3">{dateTime.format(shown.time)}</p>
          </div>
        )}
      </div>
      <details className="text-xs text-ink-3">
        <summary className="cursor-pointer hover:text-ink-2">Ver los datos del gráfico</summary>
        <div className="mt-2 max-h-48 overflow-y-auto rounded border border-rule">
          <table className="w-full">
            <caption className="sr-only">Valor del portafolio en cada revisión</caption>
            <thead className="sticky top-0 bg-panel text-left">
              <tr>
                <th scope="col" className="px-3 py-1.5 font-normal">Fecha</th>
                <th scope="col" className="px-3 py-1.5 text-right font-normal">Valor</th>
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((d, i) => (
                <tr key={`${d.time}-${i}`} className="border-t border-rule">
                  <td className="px-3 py-1.5">{dateTime.format(d.time)}</td>
                  <td className="px-3 py-1.5 text-right text-ink-2 tabular-nums">{formatUsd(d.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="sr-only" aria-live="polite">
        {shown
          ? `${formatUsd(shown.value)} el ${dateTime.format(shown.time)}`
          : `Resultado desde el inicio: ${change >= 0 ? "+" : ""}${formatUsd(change)}`}
      </p>
    </div>
  );
}

import type { BacktestTrade, Direction } from "@tradex/core";
import { formatNumber, formatPrice } from "@/lib/format";

// Cómo habría operado una estrategia en una moneda: el precio diario y cada operación de la
// prueba con el pasado, del punto de entrada al de salida. Verde si ganó, rojo si perdió; el
// triángulo apunta hacia donde apostó (arriba un Long, abajo un Short). Una sola serie de precio.

const H = 260;
const TOP = 16;
const BOTTOM = 226;
const LEFT = 6;
/** Espacio a la derecha para el eje de precios. */
const AXIS = 64;

const monthFormat = new Intl.DateTimeFormat("es", { month: "short", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" });

function signedPct(value: number): string {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatNumber(Math.abs(value), 1)}%`;
}

const REASON = {
  stop: "stop",
  stop_movil: "stop movido",
  objetivo: "objetivo",
  objetivo_movil: "objetivo acercado",
  tiempo: "plazo",
  liquidacion: "liquidación",
} as const;

export function BacktestChart({
  closes,
  trades,
  symbol,
  signal,
  width = 720,
}: {
  closes: ReadonlyArray<{ t: number; close: number }>;
  trades: readonly BacktestTrade[];
  symbol: string;
  /** Señal de hoy, si la hay: se marca al final en dorado. */
  signal?: { direction: Direction; entry: number } | null;
  width?: number;
}) {
  const series = closes.filter((c) => Number.isFinite(c.close) && c.close > 0);
  if (series.length < 2) return null;
  const W = width;
  const RIGHT = W - AXIS;
  const t0 = series[0]!.t;
  const t1 = series.at(-1)!.t;
  const shown = trades.filter((t) => t.exitTime >= t0 && t.entryTime <= t1 + 86_400_000);

  const prices = [...series.map((c) => c.close), ...shown.flatMap((t) => [t.entryPrice, t.exitPrice])];
  let low = Math.min(...prices);
  let high = Math.max(...prices);
  const pad = (high - low) * 0.06 || high * 0.01;
  low -= pad;
  high += pad;

  const x = (time: number) => LEFT + ((Math.min(Math.max(time, t0), t1) - t0) / (t1 - t0 || 1)) * (RIGHT - LEFT);
  const y = (price: number) => TOP + (1 - (price - low) / (high - low)) * (BOTTOM - TOP);
  const line = series.map((c, i) => `${i === 0 ? "M" : "L"}${x(c.t).toFixed(1)} ${y(c.close).toFixed(1)}`).join(" ");

  const ticks = [high - pad, (high + low) / 2, low + pad];
  const middle = series[Math.floor(series.length / 2)]!.t;
  const wins = shown.filter((t) => t.returnPct > 0).length;
  const base = symbol.replace(/USDT$/, "");
  const label = `${base}: ${shown.length} operaciones de la prueba en este período, ${wins} ganadas y ${shown.length - wins} perdidas.`;

  const triangle = (cx: number, cy: number, direction: Direction) =>
    direction === "long"
      ? `M${cx - 5} ${cy + 4} L${cx + 5} ${cy + 4} L${cx} ${cy - 5} Z`
      : `M${cx - 5} ${cy - 4} L${cx + 5} ${cy - 4} L${cx} ${cy + 5} Z`;

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={LEFT} x2={RIGHT} y1={y(tick)} y2={y(tick)} className="stroke-rule" strokeWidth={1} />
            <text x={RIGHT + 8} y={y(tick)} dominantBaseline="middle" className="fill-ink-3 text-[11px] tabular-nums">
              {formatPrice(tick)}
            </text>
          </g>
        ))}
        <path d={line} fill="none" strokeWidth={1.5} strokeLinejoin="round" className="stroke-ink-3" />

        {shown.map((t) => {
          const won = t.returnPct > 0;
          const tone = won ? "stroke-bull" : "stroke-bear";
          const fill = won ? "fill-bull" : "fill-bear";
          const ex = x(t.exitTime);
          const ey = y(t.exitPrice);
          const ix = x(t.entryTime);
          const iy = y(t.entryPrice);
          return (
            <g key={`${t.entryTime}-${t.direction}`}>
              <title>
                {`${t.direction === "long" ? "Long" : "Short"} ${dayFormat.format(t.entryTime)} → ${dayFormat.format(t.exitTime)}: ${signedPct(t.returnPct)} (${REASON[t.reason]})`}
              </title>
              <line x1={ix} y1={iy} x2={ex} y2={ey} className={tone} strokeWidth={2} strokeLinecap="round" />
              <path d={triangle(ix, iy, t.direction)} className={`${fill} stroke-panel`} strokeWidth={1.5} />
              <circle cx={ex} cy={ey} r={2.5} className={`${fill} stroke-panel`} strokeWidth={1} />
            </g>
          );
        })}

        {signal && (
          <g>
            <title>{`Señal de hoy: ${signal.direction === "long" ? "Long" : "Short"} cerca de ${formatPrice(signal.entry)}`}</title>
            <path d={triangle(RIGHT, y(signal.entry), signal.direction)} className="fill-gold stroke-panel" strokeWidth={1.5} />
            <text x={RIGHT - 8} y={y(signal.entry) + (signal.direction === "long" ? 18 : -12)} textAnchor="end" className="fill-gold text-[11px] font-semibold">
              Hoy
            </text>
          </g>
        )}

        <text x={LEFT} y={H - 12} className="fill-ink-3 text-[11px]">
          {monthFormat.format(t0)}
        </text>
        <text x={x(middle)} y={H - 12} textAnchor="middle" className="fill-ink-3 text-[11px]">
          {monthFormat.format(middle)}
        </text>
        <text x={RIGHT} y={H - 12} textAnchor="end" className="fill-ink-3 text-[11px]">
          {monthFormat.format(t1)}
        </text>
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
        <span>▲ Long · ▼ Short</span>
        <span>
          <span className="text-bull">Verde</span>: ganó · <span className="text-bear">rojo</span>: perdió
        </span>
        <span className="hidden sm:inline">Pasa el mouse por una operación para ver su resultado.</span>
      </figcaption>
    </figure>
  );
}

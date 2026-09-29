import { PATTERNS, PATTERN_VERDICT_LABEL, atr, patternsAt, type Candle, type Direction, type PatternHit, type PatternId, type PatternVerdict } from "@tradex/core";
import Link from "next/link";
import { CandleChart, type CandleMark, type ChartFlag, type ChartLevel } from "@/components/candle-chart";
import { DirectionBadge, Panel, cn } from "@/components/ui";

// Las velas diarias de la moneda con los niveles de la operación y los patrones de las últimas
// semanas marcados: si uno de los que le ganan al azar apunta en contra de la operación, se avisa.

/** Días en que se buscan patrones, y los que se dibujan. */
const PATTERN_DAYS = 20;
const SHOWN = 60;
/** Cuántas velas marcar (la bandera se dibuja aparte: se marca la ruptura). */
const SPAN: Record<PatternId, number> = {
  martillo: 1,
  estrella_fugaz: 1,
  doji: 1,
  envolvente_alcista: 2,
  envolvente_bajista: 2,
  estrella_manana: 3,
  estrella_atardecer: 3,
  tres_soldados: 3,
  tres_cuervos: 3,
  bandera_alcista: 1,
  bandera_bajista: 1,
};
const TONE: Record<PatternVerdict, string> = {
  le_gana: "text-bull",
  inconstante: "text-risk-3",
  azar: "text-ink-3",
  peor: "text-bear",
  pocos: "text-ink-3",
};
const dayMonth = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" });

export function DailyPatterns({
  base,
  candles,
  direction,
  entry,
  stop,
  target,
  verdicts,
}: {
  base: string;
  /** Velas diarias cerradas (más de las que se dibujan: el ATR y la bandera necesitan historia). */
  candles: readonly Candle[];
  direction: Direction;
  entry: number;
  stop: number;
  target: number;
  /** Qué se sabe de cada patrón (de la última prueba); vacío si todavía no hay. */
  verdicts: ReadonlyMap<PatternId, PatternVerdict>;
}) {
  if (candles.length < 30) return null;
  const atrs = atr(candles, 14);
  const found: Array<PatternHit & { time: number }> = [];
  for (let i = Math.max(0, candles.length - PATTERN_DAYS); i < candles.length; i++) {
    for (const hit of patternsAt(candles, atrs, i)) found.push({ ...hit, time: candles[i]!.openTime });
  }
  const shown = candles.slice(-SHOWN);
  const marks: CandleMark[] = found.map((p, k) => ({ time: p.time, span: SPAN[p.id], label: String(k + 1), tone: p.direction === "long" ? "bull" : "bear" }));
  const lastFlag = found.findLast((p) => p.flag);
  const flag: ChartFlag | undefined =
    lastFlag?.flag && lastFlag.flag.poleFrom >= candles.length - SHOWN
      ? {
          direction: lastFlag.flag.direction,
          poleFromTime: candles[lastFlag.flag.poleFrom]!.openTime,
          flagFromTime: candles[lastFlag.flag.flagFrom]!.openTime,
          time: lastFlag.time,
          poleStart: lastFlag.flag.poleStart,
          poleEnd: lastFlag.flag.poleEnd,
          poleHeight: lastFlag.flag.poleHeight,
          flagHigh: lastFlag.flag.flagHigh,
          flagLow: lastFlag.flag.flagLow,
        }
      : undefined;
  // En el celular, las últimas 40 velas; si la bandera empezó antes, desde su mástil (para que se vea entera).
  const mobileFrom = Math.max(0, shown.length - 40);
  const poleAt = flag ? shown.findIndex((c) => c.openTime === flag.poleFromTime) : -1;
  const mobile = shown.slice(poleAt >= 0 ? Math.min(mobileFrom, poleAt) : mobileFrom);
  const levels: ChartLevel[] = [
    { price: target, label: "Objetivo", tone: "bull" },
    { price: entry, label: "Entrada", tone: "gold" },
    { price: stop, label: "Stop", tone: "bear" },
  ];
  // Los que le ganan al azar y apuntan al otro lado: la advertencia más útil.
  const against = [...new Set(found.filter((p) => p.direction !== direction && verdicts.get(p.id) === "le_gana").map((p) => p.id))];
  const caption = `${base}: velas diarias de los últimos ${shown.length} días con la entrada, el stop y el objetivo${
    found.length > 0 ? `, y ${found.length} ${found.length === 1 ? "patrón marcado" : "patrones marcados"}` : ""
  }.`;

  return (
    <Panel className="space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink">Velas diarias y patrones</h2>
        <p className="text-xs text-ink-3">Últimos {shown.length} días · velas cerradas</p>
      </div>
      <div className="sm:hidden">
        <CandleChart candles={mobile} marks={marks} flag={flag} levels={levels} caption={caption} width={380} height={220} />
      </div>
      <div className="hidden sm:block">
        <CandleChart candles={shown} marks={marks} flag={flag} levels={levels} caption={caption} width={640} height={250} />
      </div>
      <p className="text-xs text-ink-3">
        Líneas: objetivo en verde, entrada en dorado y stop en rojo.
        {flag && " La bandera va dibujada en dorado: el mástil, la pausa y su objetivo según los libros (repetir el mástil desde la ruptura)."}
      </p>
      {against.length > 0 && (
        <p className="rounded-lg border border-risk-3/30 bg-risk-3/10 px-4 py-3 text-sm text-ink-2">
          <span className="font-medium text-ink">Ojo: </span>
          {against.length === 1
            ? "apareció un patrón que le gana al azar y apunta en contra de esta operación: "
            : "aparecieron patrones que le ganan al azar y apuntan en contra de esta operación: "}
          {new Intl.ListFormat("es", { type: "conjunction" }).format(against.map((id) => PATTERNS[id].name))}.
        </p>
      )}
      {found.length === 0 ? (
        <p className="text-sm text-ink-2">Sin patrones de velas ni banderas en los últimos {PATTERN_DAYS} días.</p>
      ) : (
        <ol className="space-y-2">
          {found.map((p, k) => {
            const verdict = verdicts.get(p.id);
            return (
              <li key={`${p.id}-${p.time}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span
                  aria-hidden
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded-full border text-[10px] font-semibold",
                    p.direction === "long" ? "border-bull text-bull" : "border-bear text-bear",
                  )}
                >
                  {k + 1}
                </span>
                <span className="font-medium text-ink">{PATTERNS[p.id].name}</span>
                <DirectionBadge direction={p.direction} />
                <span className="text-xs text-ink-3">
                  {dayMonth.format(p.time)} · {p.direction === direction ? "a favor" : "en contra"} de la operación
                </span>
                {verdict && <span className={cn("text-xs font-medium", TONE[verdict])}>{PATTERN_VERDICT_LABEL[verdict]}</span>}
              </li>
            );
          })}
        </ol>
      )}
      <Link href="/panel/patrones" className="inline-block text-sm font-medium text-gold hover:text-gold-hover">
        Qué patrones funcionan y cuáles no
      </Link>
    </Panel>
  );
}

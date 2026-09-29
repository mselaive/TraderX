import { PATTERNS, type PatternId } from "@tradex/core";
import { cn } from "@/components/ui";

// El dibujo de cada patrón, como en los libros: las velas de antes en gris (la subida o la caída
// que le da sentido) y las del patrón en color. Precios de 0 a 100 (100 arriba).

interface GlyphCandle {
  o: number;
  h: number;
  l: number;
  c: number;
  /** Vela de contexto (lo que venía antes), en gris. */
  muted?: boolean;
}

const fall: GlyphCandle[] = [
  { o: 88, h: 90, l: 76, c: 78, muted: true },
  { o: 78, h: 80, l: 64, c: 66, muted: true },
  { o: 66, h: 68, l: 52, c: 54, muted: true },
];
const rise: GlyphCandle[] = fall.map(({ o, h, l, c }) => ({ o: 100 - o, h: 100 - l, l: 100 - h, c: 100 - c, muted: true }));

const GLYPHS: Record<PatternId, { candles: GlyphCandle[]; flag?: { from: number; to: number } }> = {
  martillo: { candles: [...fall, { o: 47, h: 50, l: 20, c: 49 }] },
  estrella_fugaz: { candles: [...rise, { o: 53, h: 80, l: 50, c: 51 }] },
  envolvente_alcista: { candles: [...fall.slice(1), { o: 52, h: 54, l: 40, c: 42 }, { o: 39, h: 62, l: 37, c: 60 }] },
  envolvente_bajista: { candles: [...rise.slice(1), { o: 48, h: 60, l: 46, c: 58 }, { o: 61, h: 63, l: 38, c: 40 }] },
  estrella_manana: { candles: [...fall.slice(1), { o: 54, h: 56, l: 30, c: 32 }, { o: 28, h: 31, l: 22, c: 26 }, { o: 30, h: 52, l: 28, c: 50 }] },
  estrella_atardecer: { candles: [...rise.slice(1), { o: 46, h: 70, l: 44, c: 68 }, { o: 72, h: 78, l: 69, c: 74 }, { o: 70, h: 72, l: 48, c: 50 }] },
  tres_soldados: {
    candles: [
      { o: 22, h: 40, l: 20, c: 38 },
      { o: 36, h: 58, l: 34, c: 56 },
      { o: 54, h: 78, l: 52, c: 76 },
    ],
  },
  tres_cuervos: {
    candles: [
      { o: 78, h: 80, l: 60, c: 62 },
      { o: 64, h: 66, l: 42, c: 44 },
      { o: 46, h: 48, l: 22, c: 24 },
    ],
  },
  doji: { candles: [...rise, { o: 60, h: 76, l: 46, c: 60.6 }] },
  bandera_alcista: {
    candles: [
      { o: 14, h: 30, l: 12, c: 28 },
      { o: 28, h: 48, l: 26, c: 46 },
      { o: 46, h: 66, l: 44, c: 64 },
      { o: 64, h: 66, l: 56, c: 58 },
      { o: 58, h: 62, l: 54, c: 60 },
      { o: 60, h: 61, l: 53, c: 55 },
      { o: 55, h: 82, l: 54, c: 80 },
    ],
    flag: { from: 3, to: 5 },
  },
  bandera_bajista: {
    candles: [
      { o: 86, h: 88, l: 70, c: 72 },
      { o: 72, h: 74, l: 52, c: 54 },
      { o: 54, h: 56, l: 34, c: 36 },
      { o: 36, h: 44, l: 34, c: 42 },
      { o: 42, h: 46, l: 38, c: 40 },
      { o: 40, h: 47, l: 39, c: 45 },
      { o: 45, h: 46, l: 18, c: 20 },
    ],
    flag: { from: 3, to: 5 },
  },
};

// Las clases completas (Tailwind sólo ve las que aparecen escritas enteras).
const TONE = {
  muted: { stroke: "stroke-ink-3", fill: "fill-ink-3" },
  flat: { stroke: "stroke-ink-2", fill: "fill-ink-2" },
  bull: { stroke: "stroke-bull", fill: "fill-bull" },
  bear: { stroke: "stroke-bear", fill: "fill-bear" },
} as const;

const STEP = 12;
const BODY = 7;
const H = 64;
const PAD = 4;

export function PatternGlyph({ id, className }: { id: PatternId; className?: string }) {
  const { candles, flag } = GLYPHS[id];
  const width = candles.length * STEP + PAD;
  const y = (price: number) => PAD + ((100 - price) / 100) * (H - 2 * PAD);
  const x = (i: number) => PAD / 2 + i * STEP + STEP / 2;
  return (
    <svg
      viewBox={`0 0 ${width} ${H}`}
      role="img"
      aria-label={`Dibujo de ${PATTERNS[id].name.toLowerCase()}`}
      className={cn("h-16 w-auto shrink-0", className)}
    >
      {flag && (
        <rect
          x={x(flag.from) - STEP / 2 + 1}
          y={y(Math.max(...candles.slice(flag.from, flag.to + 1).map((c) => c.h))) - 2}
          width={(flag.to - flag.from + 1) * STEP - 2}
          height={
            y(Math.min(...candles.slice(flag.from, flag.to + 1).map((c) => c.l))) -
            y(Math.max(...candles.slice(flag.from, flag.to + 1).map((c) => c.h))) +
            4
          }
          rx={2}
          className="fill-gold/10 stroke-gold/60"
          strokeDasharray="3 2"
        />
      )}
      {candles.map((candle, i) => {
        const tone = TONE[candle.muted ? "muted" : Math.abs(candle.c - candle.o) < 1 ? "flat" : candle.c > candle.o ? "bull" : "bear"];
        const top = y(Math.max(candle.o, candle.c));
        const bottom = y(Math.min(candle.o, candle.c));
        return (
          <g key={i}>
            <line x1={x(i)} x2={x(i)} y1={y(candle.h)} y2={y(candle.l)} strokeWidth={1.5} className={tone.stroke} />
            <rect x={x(i) - BODY / 2} y={top} width={BODY} height={Math.max(1.5, bottom - top)} rx={1} className={tone.fill} />
          </g>
        );
      })}
    </svg>
  );
}

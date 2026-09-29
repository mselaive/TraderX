import {
  MIN_PATTERN_OCCURRENCES,
  PATTERNS,
  PATTERN_VERDICT_LABEL,
  RECENT_PATTERN_DAYS,
  type PatternId,
  type PatternStat,
  type PatternStudy,
  type PatternVerdict,
  type RecentPattern,
} from "@tradex/core";
import type { Metadata } from "next";
import Link from "next/link";
import { CandleChart, type CandleMark, type ChartFlag } from "@/components/candle-chart";
import { CoinIcon } from "@/components/coin-icon";
import { PatternGlyph } from "@/components/pattern-glyph";
import { DirectionBadge, PageHeader, Panel, SectionHeading, buttonStyles, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getMarketOverview } from "@/lib/data";
import { formatNumber, formatPrice, formatSignedPct } from "@/lib/format";
import { getDailyCandles, getStrategyReport } from "@/lib/strategies";

export const metadata: Metadata = { title: "Patrones" };

const VERDICT_TONE: Record<PatternVerdict, string> = {
  le_gana: "border-bull/30 bg-bull/10 text-bull",
  inconstante: "border-risk-3/30 bg-risk-3/10 text-risk-3",
  azar: "border-rule-strong bg-raised text-ink-2",
  peor: "border-bear/30 bg-bear/10 text-bear",
  pocos: "border-rule bg-raised text-ink-3",
};
const VERDICT_ORDER: readonly PatternVerdict[] = ["le_gana", "inconstante", "azar", "peor", "pocos"];

/** Cuántas velas marcar en el gráfico (la bandera se dibuja aparte: se marca la ruptura). */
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

const monthYear = new Intl.DateTimeFormat("es", { month: "short", year: "numeric", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC" });

function VerdictTag({ verdict, className }: { verdict: PatternVerdict; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-sm border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", VERDICT_TONE[verdict], className)}>
      {PATTERN_VERDICT_LABEL[verdict]}
    </span>
  );
}

const outOf100 = (value: number | null) => (value === null ? "—" : `${formatNumber(value, 0)} de 100`);

/** Los patrones de una moneda en los últimos días, con su gráfico. */
function RecentCoin({
  patterns,
  candles,
  image,
  verdicts,
}: {
  patterns: readonly RecentPattern[];
  candles: Awaited<ReturnType<typeof getDailyCandles>>;
  image: string | null;
  verdicts: ReadonlyMap<PatternId, PatternVerdict>;
}) {
  const first = patterns[0]!;
  const marks: CandleMark[] = patterns.map((p, i) => ({
    time: p.time,
    span: SPAN[p.id],
    label: String(i + 1),
    tone: p.direction === "long" ? "bull" : "bear",
  }));
  const withFlag = patterns.find((p) => p.flag);
  const flag: ChartFlag | undefined = withFlag?.flag ? { ...withFlag.flag, time: withFlag.time } : undefined;
  const caption = `${first.baseAsset}: velas diarias con ${patterns.map((p) => PATTERNS[p.id].name.toLowerCase()).join(", ")} marcados.`;
  // En el celular, las últimas 30 velas; si la bandera empezó antes, desde su mástil (para que se vea entera).
  const mobileFrom = Math.max(0, candles.length - 30);
  const poleAt = flag ? candles.findIndex((c) => c.openTime === flag.poleFromTime) : -1;
  const mobile = candles.slice(poleAt >= 0 ? Math.min(mobileFrom, poleAt) : mobileFrom);
  return (
    <Panel className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2">
          <CoinIcon symbol={first.symbol} image={image} size={24} />
          <span className="font-semibold text-ink">{first.baseAsset}</span>
        </p>
        {candles.length > 0 && <p className="text-xs text-ink-3 tabular-nums">Último cierre {formatPrice(candles.at(-1)!.close)}</p>}
      </div>
      {candles.length > 1 && (
        <>
          <div className="sm:hidden">
            <CandleChart candles={mobile} marks={marks} flag={flag} caption={caption} width={380} height={200} />
          </div>
          <div className="hidden sm:block">
            <CandleChart candles={candles} marks={marks} flag={flag} caption={caption} width={560} height={220} />
          </div>
          {flag && (
            <p className="text-xs text-ink-3">
              En dorado, la bandera: el mástil, la pausa y el objetivo de los libros (repetir el mástil desde la ruptura).
            </p>
          )}
        </>
      )}
      <ol className="space-y-2">
        {patterns.map((p, i) => {
          const verdict = verdicts.get(p.id) ?? "pocos";
          return (
            <li key={`${p.id}-${p.time}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span
                aria-hidden
                className={cn(
                  "inline-flex size-5 items-center justify-center rounded-full border text-[10px] font-semibold",
                  p.direction === "long" ? "border-bull text-bull" : "border-bear text-bear",
                )}
              >
                {i + 1}
              </span>
              <span className="font-medium text-ink">{PATTERNS[p.id].name}</span>
              <DirectionBadge direction={p.direction} />
              <span className="text-xs text-ink-3">
                vela del {dayMonth.format(p.time)}
                {p.age === 0 ? " (la última)" : ` · desde entonces ${formatSignedPct(p.sincePct, 1)} hacia donde anticipaba`}
              </span>
              <VerdictTag verdict={verdict} className="ml-auto" />
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/** Un patrón: el dibujo, qué es y qué pasó las veces que apareció. */
function PatternRow({ stat, study }: { stat: PatternStat; study: PatternStudy }) {
  const info = PATTERNS[stat.id];
  const main = stat.horizons.find((h) => h.days === study.mainHorizon);
  const split = monthYear.format(study.splitTime);
  return (
    <li className="grid gap-4 border-b border-rule p-4 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-6">
      <div className="min-w-0 space-y-2">
        <div className="flex items-start gap-3">
          <div className="flex h-20 w-24 shrink-0 items-center justify-center rounded-md border border-rule bg-inset">
            <PatternGlyph id={stat.id} className="h-16 max-w-[5.5rem]" />
          </div>
          <div className="min-w-0 space-y-1.5">
            <h3 className="font-semibold text-ink">{info.name}</h3>
            <VerdictTag verdict={stat.verdict} />
            <p className="text-xs text-ink-3">
              {info.size} · según los libros, {info.bias === "giro" ? "anticipa un giro" : `anticipa ${info.bias === "alcista" ? "una subida" : "una bajada"}`}
            </p>
          </div>
        </div>
        <p className="text-sm text-ink-2">{info.looks}</p>
        <p className="text-sm text-ink-3 italic">{info.meaning}</p>
      </div>
      <div className="min-w-0 space-y-3 text-sm">
        {stat.verdict === "pocos" || !main ? (
          <p className="text-ink-2">
            Apareció {stat.occurrences} {stat.occurrences === 1 ? "vez" : "veces"}: muy pocas para compararlo con el azar (hacen falta{" "}
            {MIN_PATTERN_OCCURRENCES}).
          </p>
        ) : (
          <>
            <p className="text-ink-2">
              Apareció <span className="font-medium text-ink">{formatNumber(stat.occurrences, 0)} veces</span>. A una semana, el precio fue
              hacia donde anticipaba el <span className="font-medium text-ink">{formatNumber(main.hitRatePct, 0)}%</span> de las veces (en días
              al azar, el {formatNumber(main.baseHitRatePct ?? 0, 0)}%).
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="text-ink-3">
                  <tr>
                    <th scope="col" className="py-1 pr-2 text-left font-normal">
                      Después de
                    </th>
                    <th scope="col" className="px-2 py-1 text-right font-normal">
                      Promedio
                    </th>
                    <th scope="col" className="px-2 py-1 text-right font-normal">
                      Al azar
                    </th>
                    <th scope="col" className="py-1 pl-2 text-right font-normal">
                      Le gana en
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {stat.horizons.map((h) => (
                    <tr key={h.days} className={cn("border-t border-rule", h.days === study.mainHorizon && "font-medium text-ink")}>
                      <th scope="row" className="py-1 pr-2 text-left font-normal text-ink-2">
                        {h.days} {h.days === 1 ? "día" : "días"}
                      </th>
                      <td className={cn("px-2 py-1 text-right", h.avgPct > 0 ? "text-bull" : h.avgPct < 0 ? "text-bear" : "text-ink-2")}>
                        {formatSignedPct(h.avgPct)}
                      </td>
                      <td className="px-2 py-1 text-right text-ink-2">{formatSignedPct(h.baseAvgPct)}</td>
                      <td className="py-1 pl-2 text-right text-ink-2">{outOf100(h.beatsRandomPct)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-ink-3">
              Promedio: cuánto se movió el precio hacia donde anticipaba (negativo: fue en contra). En cada mitad del historial, a una semana: hasta{" "}
              {split}, le gana en {outOf100(stat.halves[0]?.beatsRandomPct ?? null)} ({formatNumber(stat.halves[0]?.occurrences ?? 0, 0)} veces); desde{" "}
              {split}, en {outOf100(stat.halves[1]?.beatsRandomPct ?? null)} ({formatNumber(stat.halves[1]?.occurrences ?? 0, 0)} veces).
            </p>
            {stat.byDirection && (
              <ul className="space-y-1 text-xs text-ink-3">
                {stat.byDirection.map((d) => (
                  <li key={d.direction}>
                    {d.direction === "long" ? "Después de una caída (anticipa subida)" : "Después de una subida (anticipa bajada)"}:{" "}
                    {formatNumber(d.occurrences, 0)} veces, {formatSignedPct(d.avgPct)} (al azar {formatSignedPct(d.baseAvgPct)}), le gana en{" "}
                    {outOf100(d.beatsRandomPct)}.
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {stat.id === "bandera_alcista" && (
          <p className="text-xs text-ink-2">
            También se prueba como estrategia completa, con stop, objetivo y plazo. Ahí se mide otra cosa (cuánto gana cada operación hasta que
            sale, no el precio a una semana) y pasa sus pruebas:{" "}
            <Link href="/panel/estrategias/bandera" className="font-medium text-gold hover:text-gold-hover">
              ver Bandera alcista
            </Link>
            .
          </p>
        )}
      </div>
    </li>
  );
}

export default async function PatternsPage() {
  await requireUser();
  const [report, market] = await Promise.all([getStrategyReport(), getMarketOverview()]);
  const patterns = report?.patterns ?? null;

  if (!patterns) {
    return (
      <div className="space-y-6">
        <PageHeader title="Patrones" description="Velas y banderas que, según los libros, anticipan hacia dónde va el precio." />
        <Panel className="flex flex-col items-start gap-3 p-5">
          <p className="text-sm text-ink-2">
            Todavía no hay una prueba de los patrones. Aparece con el próximo briefing (el motor la calcula junto con las estrategias, sin IA).
          </p>
          <Link href="/panel" className={buttonStyles.secondary}>
            Volver al briefing
          </Link>
        </Panel>
      </div>
    );
  }

  const { study, recent } = patterns;
  const verdicts = new Map(study.stats.map((s) => [s.id, s.verdict]));
  const stats = [...study.stats].sort(
    (a, b) => VERDICT_ORDER.indexOf(a.verdict) - VERDICT_ORDER.indexOf(b.verdict) || b.occurrences - a.occurrences,
  );
  const winners = stats.filter((s) => s.verdict === "le_gana");
  const shaky = stats.filter((s) => s.verdict === "inconstante");
  const worse = stats.filter((s) => s.verdict === "peor");
  const names = (list: readonly PatternStat[]) =>
    new Intl.ListFormat("es", { type: "conjunction" }).format(list.map((s) => PATTERNS[s.id].name.toLowerCase()));

  // Los de los últimos días, por moneda: primero los que le ganan al azar.
  const bySymbol = new Map<string, RecentPattern[]>();
  for (const p of recent) bySymbol.set(p.symbol, [...(bySymbol.get(p.symbol) ?? []), p]);
  const rank = (list: readonly RecentPattern[]) => Math.min(...list.map((p) => VERDICT_ORDER.indexOf(verdicts.get(p.id) ?? "pocos")));
  const coins = [...bySymbol.entries()].sort((a, b) => rank(a[1]) - rank(b[1]));
  const candles = new Map(
    await Promise.all(coins.map(async ([symbol]) => [symbol, await getDailyCandles(symbol, 45).catch(() => [])] as const)),
  );
  const images = new Map((market?.universe ?? []).map((c) => [c.symbol, c.image]));

  return (
    <div className="space-y-10">
      <PageHeader
        title="Patrones"
        description={`Velas y banderas que, según los libros, anticipan hacia dónde va el precio. Aquí se miden con ${formatNumber(study.days, 0)} días de ${study.coins} monedas: ¿le ganan al azar?`}
        action={
          <Link href="/panel/estrategias" className={buttonStyles.secondary}>
            Ver las estrategias
          </Link>
        }
      />

      <Panel className="space-y-2 p-5">
        <p className="text-base text-ink">
          De {study.stats.length} patrones,{" "}
          {winners.length === 0 ? (
            "ninguno le gana al azar con claridad"
          ) : (
            <>
              <span className="font-semibold text-bull">
                {winners.length === 1 ? "sólo uno le gana" : `${winners.length} le ganan`} al azar
              </span>{" "}
              y se sostiene{winners.length === 1 ? "" : "n"} en el tiempo: {names(winners)}
            </>
          )}
          .
        </p>
        <p className="text-sm text-ink-2">
          {shaky.length > 0 &&
            `${
              winners.length === 0
                ? shaky.length === 1
                  ? "Uno ganó"
                  : `${shaky.length} ganaron`
                : shaky.length === 1
                  ? "Otro ganó"
                  : `Otros ${shaky.length} ganaron`
            } en el total, pero no en las dos mitades del historial (${names(shaky)}): puede ser la suerte de una época. `}
          {worse.length > 0 && `Peor que el azar: ${names(worse)}. `}
          {winners.length + shaky.length + worse.length > 0 ? "El resto no se distingue del azar" : "Ninguno se distingue del azar"}: el precio hizo
          lo mismo que cualquier otro día. Es evidencia con el pasado, no una garantía.
        </p>
      </Panel>

      <section aria-labelledby="recientes" className="space-y-4">
        <SectionHeading
          id="recientes"
          title={`En los últimos ${RECENT_PATTERN_DAYS} días`}
          description="Los patrones de las últimas velas diarias cerradas, en las monedas que hoy sirven para las estrategias."
        />
        {coins.length === 0 ? (
          <Panel className="p-5">
            <p className="text-sm text-ink-2">No hubo patrones en los últimos {RECENT_PATTERN_DAYS} días.</p>
          </Panel>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {coins.map(([symbol, list]) => (
              <RecentCoin key={symbol} patterns={list} candles={candles.get(symbol) ?? []} image={images.get(symbol) ?? null} verdicts={verdicts} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="evidencia" className="space-y-4">
        <SectionHeading
          id="evidencia"
          title="¿Funcionan?"
          description={`Cada vez que apareció en ${study.coins} monedas (de ${monthYear.format(study.from)} a ${monthYear.format(study.to)}): cuánto se movió el precio después, contra días al azar de la misma moneda.`}
        />
        <Panel>
          <ul>
            {stats.map((stat) => (
              <PatternRow key={stat.id} stat={stat} study={study} />
            ))}
          </ul>
        </Panel>
        <details className="group rounded-lg border border-rule bg-panel p-4 text-sm text-ink-2">
          <summary className="cursor-pointer font-medium text-ink">Cómo se mide</summary>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            <li>Los patrones se buscan con reglas fijas en las velas diarias, mirando sólo hasta el día del patrón: nada del futuro.</li>
            <li>
              Cada vez que aparece, se mide cuánto se movió el precio 1, 3, 5 y 10 días después, hacia donde anticipaba. Un mismo patrón en la misma
              moneda a menos de 4 días cuenta una vez.
            </li>
            <li>
              Se compara con días elegidos al azar de la misma moneda, con la misma mezcla de subidas y bajadas anticipadas. En un mercado que subió,
              cualquier señal alcista gana: la comparación separa el patrón de la subida.
            </li>
            <li>
              «Le gana al azar»: a una semana, le ganaría a 95 de cada 100 sorteos de días al azar, y a 75 de cada 100 en cada mitad del historial
              (hasta {monthYear.format(study.splitTime)} y desde ahí), para no creerle a una sola época. La cuenta no se sortea: es una prueba
              estadística (la t de Student) sobre la diferencia contra los días de cada moneda.
            </li>
            <li>
              Cuando el mercado se mueve, se mueve todo junto: diez monedas con el mismo patrón la misma semana no son diez pruebas distintas. Por eso
              las veces de un mismo tramo de tiempo (una semana, o el doble del plazo) se cuentan juntas al medir cuánto se puede confiar.
            </li>
            <li>Con {study.stats.length} patrones, alguno puede salir bien por casualidad: por eso se pide que se sostenga en las dos mitades.</li>
          </ul>
        </details>
      </section>
    </div>
  );
}

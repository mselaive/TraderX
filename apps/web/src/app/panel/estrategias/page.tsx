import { STRATEGIES, isStrategyId, type TodaySignal } from "@tradex/core";
import type { Metadata } from "next";
import Link from "next/link";
import { CoinIcon } from "@/components/coin-icon";
import { EvidenceBadge } from "@/components/evidence-badge";
import { Glossary } from "@/components/glossary";
import { sensitivityVerdict } from "@/lib/sensitivity";
import { ChevronDown, Flask } from "@/components/icons";
import { StrategyStatGrid } from "@/components/strategy-stats";
import { DirectionBadge, PageHeader, Panel, PanelHeader, SectionHeading, buttonStyles, cn } from "@/components/ui";
import { YearBars } from "@/components/year-bars";
import { requireUser } from "@/lib/auth";
import { getDecisions, getMarketOverview } from "@/lib/data";
import { formatDrawdown, formatNumber, formatPrice, formatSignedPct, formatUsd } from "@/lib/format";
import { getIdeaScorecard } from "@/lib/outcomes";
import { getStrategyReport } from "@/lib/strategies";

export const metadata: Metadata = { title: "Estrategias" };

const SOURCE_LABEL: Record<string, string> = {
  ia: "Análisis de la IA",
  manual: "Análisis escrito a mano",
  reglas: "Regla simple de tendencia",
};

const monthYear = new Intl.DateTimeFormat("es", { month: "long", year: "numeric", timeZone: "UTC" });

function SignalRow({ signal, image, ideaId }: { signal: TodaySignal; image: string | null; ideaId: string | null }) {
  const info = STRATEGIES[signal.strategy];
  return (
    <li className="grid gap-x-4 gap-y-2 border-b border-rule px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_15rem] md:items-center">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <CoinIcon symbol={signal.symbol} image={image} size={24} />
        <span className="font-semibold text-ink">{signal.baseAsset}</span>
        <DirectionBadge direction={signal.direction} />
        <span className="text-sm text-ink-2">{info.name}</span>
      </div>
      <div className="min-w-0 space-y-0.5 text-xs">
        <p className="text-ink-2">{signal.reason}</p>
        <p className="text-ink-3 tabular-nums">
          Entrada {formatPrice(signal.entry)} · Stop {formatPrice(signal.stop)} · Objetivo {formatPrice(signal.target)}
        </p>
      </div>
      <div className="text-sm md:text-right">
        {signal.accepted && ideaId ? (
          <Link href={`/panel/operaciones/${ideaId}`} className="inline-flex items-center gap-1 font-medium text-gold hover:text-gold-hover">
            Ver la idea
            <ChevronDown className="size-4 -rotate-90" />
          </Link>
        ) : signal.accepted ? (
          <span className="font-medium text-bull">Se usa hoy</span>
        ) : (
          <span className="block text-xs text-ink-3">
            <span className="font-medium text-ink-2">Descartada: </span>
            {signal.rejection}
          </span>
        )}
      </div>
    </li>
  );
}

export default async function StrategiesPage() {
  await requireUser();
  const [report, market, scorecard] = await Promise.all([getStrategyReport(), getMarketOverview(), getIdeaScorecard()]);

  if (!report) {
    return (
      <div className="space-y-6">
        <PageHeader title="Estrategias" description="Reglas fijas, sin IA, probadas con años de velas de Binance." />
        <Panel className="flex flex-col items-start gap-3 p-5">
          <p className="text-sm text-ink-2">
            Todavía no hay una prueba de las estrategias. Aparece con el próximo briefing (el motor la calcula sola, gratis y sin IA).
          </p>
          <Link href="/panel" className={buttonStyles.secondary}>
            Volver al briefing
          </Link>
        </Panel>
      </div>
    );
  }

  const decisions = market && market.snapshotId === report.snapshotId ? await getDecisions(market.snapshotId) : null;
  const ideaFor = (s: TodaySignal) =>
    decisions?.byMode.tecnico.ideas.find((i) => i.strategy === s.strategy && i.symbol === s.symbol)?.id ??
    decisions?.byMode.hibrido.ideas.find((i) => i.strategy === s.strategy && i.symbol === s.symbol)?.id ??
    null;
  const images = new Map((market?.universe ?? []).map((c) => [c.symbol, c.image]));
  const years = Math.max(1, Math.round((new Date(report.to).getTime() - new Date(report.from).getTime()) / (365 * 86_400_000)));
  const accepted = report.signals.filter((s) => s.accepted);
  const signals = [...accepted, ...report.signals.filter((s) => !s.accepted)];

  return (
    <div className="space-y-10">
      <PageHeader
        title="Estrategias"
        description={`Reglas fijas, sin IA, probadas con ${years} años de velas diarias de ${report.coins} monedas de Binance (${monthYear.format(new Date(report.from))} a ${monthYear.format(new Date(report.to))}). Las que ganan en la prueba y le ganan a entrar al azar ponen las ideas técnicas de cada día.`}
      />

      <section aria-labelledby="senales" className="space-y-4">
        <SectionHeading
          id="senales"
          title="Señales de hoy"
          description={
            accepted.length > 0
              ? `${accepted.length} ${accepted.length === 1 ? "señal pasa" : "señales pasan"} los filtros y ${accepted.length === 1 ? "es una idea" : "son ideas"} del día. Las demás se descartan por su historial o por la moneda.`
              : "Ninguna señal pasa los filtros hoy. Esperar también es una decisión."
          }
        />
        {signals.length === 0 ? (
          <Panel className="p-5 text-sm text-ink-2">Hoy ninguna estrategia da señal en las monedas revisadas.</Panel>
        ) : (
          <Panel className="overflow-hidden">
            <ul>
              {signals.map((signal) => (
                <SignalRow
                  key={`${signal.strategy}-${signal.symbol}`}
                  signal={signal}
                  image={images.get(signal.symbol) ?? null}
                  ideaId={signal.accepted ? ideaFor(signal) : null}
                />
              ))}
            </ul>
          </Panel>
        )}
      </section>

      <section aria-labelledby="estrategias" className="space-y-4">
        <SectionHeading
          id="estrategias"
          title="Cómo le fue a cada estrategia"
          description="Sumando todas las monedas, con comisiones y funding, sin apalancamiento. Las que perdieron en la prueba o no le ganan al azar no dan ideas."
        />
        <div className="grid gap-4 lg:grid-cols-2">
          {report.summaries.map((summary) => {
            const info = STRATEGIES[summary.strategy];
            return (
              <article key={summary.strategy} className="reveal flex flex-col gap-4 rounded-xl border border-rule bg-panel p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-ink">{info.name}</h3>
                    <p className="text-xs text-ink-3">{info.style}</p>
                  </div>
                  <EvidenceBadge level={summary.evidence} />
                </div>
                <p className="text-sm text-ink-2">{info.summary}</p>
                <StrategyStatGrid stats={summary.stats} compact />
                <div className="space-y-2 border-t border-rule pt-4">
                  <p className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-ink-3">
                    <span>Promedio por operación en cada año</span>
                    <span>
                      Último año:{" "}
                      <span className={cn("font-medium tabular-nums", (summary.lastYear.avg ?? 0) >= 0 ? "text-bull" : "text-bear")}>
                        {formatSignedPct(summary.lastYear.avg)}
                      </span>{" "}
                      en {formatNumber(summary.lastYear.trades, 0)}
                    </span>
                  </p>
                  <YearBars years={summary.years} />
                </div>
                {summary.portfolio && (
                  <p className="text-xs text-ink-3">
                    Con {formatUsd(summary.portfolio.startEquity)} siguiéndola en todas las monedas habrías terminado con{" "}
                    <span className={cn("font-medium tabular-nums", summary.portfolio.totalReturnPct >= 0 ? "text-bull" : "text-bear")}>
                      {formatUsd(summary.portfolio.endEquity)} ({formatSignedPct(summary.portfolio.totalReturnPct, 0)})
                    </span>
                    , con una caída máxima de {formatDrawdown(summary.portfolio.maxDrawdownPct, 0)}
                    {summary.portfolio.range &&
                      ` (según qué señales se tomen cuando no hay lugar, entre ${formatSignedPct(summary.portfolio.range.minReturnPct, 0)} y ${formatSignedPct(summary.portfolio.range.maxReturnPct, 0)})`}
                    .
                  </p>
                )}
                {(() => {
                  const verdict = sensitivityVerdict(summary.sensitivity ?? []);
                  if (!verdict) return null;
                  return (
                    <p className="text-xs text-ink-3">
                      Con {info.exits.target.kind === "media" ? "el stop" : "el stop y el objetivo"} un 25% más cerca o más lejos:{" "}
                      <span className={cn("font-medium", verdict.tone === "bull" ? "text-bull" : verdict.tone === "bear" ? "text-bear" : "text-risk-3")}>
                        gana en {verdict.winners} de {verdict.total}
                      </span>
                      .
                    </p>
                  );
                })()}
                <Link
                  href={`/panel/estrategias/${summary.strategy}`}
                  className="mt-auto inline-flex items-center gap-1 self-start text-sm font-medium text-gold hover:text-gold-hover"
                >
                  Cómo funciona y resultados por moneda
                  <ChevronDown className="size-4 -rotate-90" />
                </Link>
              </article>
            );
          })}
          <article className="flex flex-col gap-3 rounded-xl border border-dashed border-rule-strong p-5">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Flask className="size-4 text-gold" />
              Cómo se prueba
            </p>
            <ul className="space-y-1.5 text-sm text-ink-2">
              <li>• Se recorre cada día del pasado como si fuera hoy, sin mirar el futuro.</li>
              <li>• La señal se ve al cierre del día y se entra en la apertura del siguiente.</li>
              <li>• Si en un mismo día se tocan el stop y el objetivo, se asume lo peor: el stop.</li>
              <li>• Se cobran 0,05 % de comisión al entrar y al salir, y el funding real de Binance.</li>
              <li>
                • Los parámetros son los clásicos de cada estrategia: no se ajustan mirando el pasado. La excepción es la bandera, que quedó sólo
                alcista después de ver que la bajista perdía (lo explica su página).
              </li>
              <li>• También se prueba con el stop y el objetivo un 25 % más cerca o más lejos: si sólo gana con sus números exactos, no es confiable.</li>
              <li>• Y como un portafolio de 10.000 US$ con hasta 5 operaciones a la vez, para ver cuánto habría ganado y su peor caída.</li>
              <li>
                • Ojo: se prueba con las monedas más líquidas de hoy. Las que se hundieron o salieron de Binance no están, y eso hace que la
                prueba se vea algo mejor de lo que habría sido.
              </li>
            </ul>
            <p className="text-xs text-ink-3">
              Que haya ganado antes no asegura que gane después. La prueba sirve para descartar lo que no funciona y para saber qué esperar:
              cuántas veces acierta y qué tan larga puede ser una mala racha.
            </p>
          </article>
        </div>
      </section>

      <section aria-labelledby="resultados" className="space-y-4">
        <SectionHeading
          id="resultados"
          title="Cómo les fue a las ideas publicadas"
          description="Cada idea se evalúa sola con el precio real: si llegó a la zona de entrada, si después tocó el objetivo o el stop, o si se cumplió su plazo. Una idea que sale en varios briefings cuenta una vez. Últimos 45 días, sin apalancamiento y con comisiones."
        />
        {scorecard.length === 0 ? (
          <Panel className="p-5 text-sm text-ink-2">Todavía no hay ideas evaluadas. El motor las revisa cada hora.</Panel>
        ) : (
          <Panel className="relative overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead className="text-left text-xs text-ink-3">
                <tr className="border-b border-rule">
                  <th scope="col" className="px-4 py-2 font-normal">De dónde salió</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Ideas</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal" title="Las que llegaron a la zona de entrada">
                    Entraron
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Abiertas</th>
                  <th scope="col" className="px-3 py-2 text-right font-normal" title="Tocaron el objetivo o el stop, o se cumplió su plazo">
                    Terminadas
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">Acierto</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Promedio</th>
                </tr>
              </thead>
              <tbody>
                {scorecard.map((score) => (
                  <tr key={score.source} className="border-b border-rule last:border-b-0">
                    <th scope="row" className="px-4 py-2.5 text-left font-medium text-ink">
                      {isStrategyId(score.source) ? (
                        <Link href={`/panel/estrategias/${score.source}`} className="inline-flex items-center gap-1.5 hover:text-gold">
                          <Flask className="size-3.5 text-gold" />
                          {STRATEGIES[score.source].name}
                        </Link>
                      ) : (
                        (SOURCE_LABEL[score.source] ?? score.source)
                      )}
                    </th>
                    <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">{score.ideas}</td>
                    <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">{score.entered}</td>
                    <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">{score.open}</td>
                    <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">{score.closed}</td>
                    <td className="px-3 py-2.5 text-right text-ink tabular-nums">
                      {score.winRatePct === null ? "—" : `${formatNumber(score.winRatePct, 0)}%`}
                    </td>
                    <td
                      className={cn(
                        "px-4 py-2.5 text-right font-medium tabular-nums",
                        (score.avgResultPct ?? 0) > 0 ? "text-bull" : (score.avgResultPct ?? 0) < 0 ? "text-bear" : "text-ink-2",
                      )}
                    >
                      {formatSignedPct(score.avgResultPct, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {scorecard.reduce((sum, s) => sum + s.closed, 0) < 20 && (
              <p className="border-t border-rule px-4 py-3 text-xs text-ink-3">
                Todavía hay pocas ideas terminadas: con tan pocas, una sola buena o mala cambia todo. Los números se vuelven confiables con las
                semanas.
              </p>
            )}
          </Panel>
        )}
      </section>

      {report.filtered.length > 0 && (
        <Panel className="overflow-hidden">
          <PanelHeader
            title="Monedas que hoy no se usan"
            description="Filtros como los de los bots de trading: monedas nuevas, muy volátiles, con un movimiento extremo o por salir de Binance."
          />
          <ul>
            {report.filtered.map((coin) => (
              <li key={coin.symbol} className="flex items-start gap-3 border-b border-rule px-4 py-3 text-sm last:border-b-0">
                <CoinIcon symbol={coin.symbol} image={images.get(coin.symbol) ?? null} size={22} />
                <span className="w-20 shrink-0 font-semibold text-ink">{coin.baseAsset}</span>
                <span className="text-ink-2">{coin.reasons.map((r) => r.detail).join(" ")}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Glossary />
    </div>
  );
}

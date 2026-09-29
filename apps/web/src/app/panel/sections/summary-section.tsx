import { FearGreedGauge } from "@/components/fear-greed-gauge";
import { Change, Panel, StatTile, cn } from "@/components/ui";
import type { AnalystSource, MarketOverview } from "@/lib/data";
import { formatNumber, formatUsdCompact } from "@/lib/format";
import { REGIME_LABEL } from "@/lib/labels";

const IMPACT_DOT = { alto: "bg-risk-4", medio: "bg-risk-3", bajo: "bg-ink-3" } as const;

const REGIME_STYLE = {
  risk_on: "border-bull/30 bg-bull/10 text-bull",
  risk_off: "border-bear/30 bg-bear/10 text-bear",
  neutral: "border-rule-strong bg-raised text-ink-2",
} as const;

function analystText(source: AnalystSource): string {
  if (source.kind === "manual") return `Análisis de prueba escrito por ${source.name}, sin costo de IA`;
  if (source.kind === "reglas") return "Sin IA: resumen automático e ideas de las estrategias probadas";
  return "Análisis de la IA";
}

export function SummarySection({ market }: { market: MarketOverview }) {
  return (
    <section id="resumen" aria-labelledby="resumen-titulo" className="scroll-mt-32 space-y-4">
      <h2 id="resumen-titulo" className="sr-only">
        Resumen del día
      </h2>
      <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <Panel className="animate-fade-up space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-semibold text-ink">Qué pasó en las últimas 24 horas</p>
            {market.regime && (
              <span className={cn("rounded-sm border px-2 py-0.5 text-xs font-medium", REGIME_STYLE[market.regime])}>
                {REGIME_LABEL[market.regime]}
              </span>
            )}
          </div>
          {market.summary.length > 0 ? (
            <ol className="space-y-3">
              {market.summary.map((line, i) => (
                <li key={line} className="flex gap-3 text-[15px] leading-relaxed text-ink-2">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm bg-gold/15 text-xs font-semibold text-gold tabular-nums">
                    {i + 1}
                  </span>
                  <span>{line}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-2">El resumen aparece con el primer briefing del día.</p>
          )}
          {market.keyEvents.length > 0 && (
            <div className="space-y-2 border-t border-rule pt-4">
              <p className="text-xs font-medium text-ink-2">Eventos a vigilar</p>
              <ul className="space-y-2 text-sm">
                {market.keyEvents.map((event) => (
                  <li key={event.title} className="flex gap-2">
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", IMPACT_DOT[event.impact])} aria-hidden />
                    <span className="text-ink-2">
                      {event.title} <span className="text-ink-3">({event.when}, impacto {event.impact})</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="flex items-center gap-2 border-t border-rule pt-4 text-xs text-ink-3">
            <span className="size-1.5 rounded-full bg-gold" aria-hidden />
            {analystText(market.analyst)}
          </p>
        </Panel>

        <Panel className="animate-fade-up flex flex-col gap-5 p-5 [animation-delay:100ms]">
          {market.fearGreed ? (
            <div className="space-y-1">
              <p className="text-xs text-ink-3">Fear &amp; Greed: el ánimo del mercado</p>
              <FearGreedGauge
                value={market.fearGreed.value}
                label={market.fearGreed.label}
                previousValue={market.fearGreed.previousValue}
              />
            </div>
          ) : (
            <p className="text-sm text-ink-3">Sin dato de Fear &amp; Greed hoy.</p>
          )}
          {market.global && (
            <div className="grid grid-cols-2 gap-4 border-t border-rule pt-4">
              <StatTile label="Mercado cripto en 24 h" value={<Change value={market.global.marketCapChange24hPct} />} />
              <StatTile label="Dominancia de BTC" value={`${formatNumber(market.global.btcDominancePct)}%`} />
              <StatTile
                className="col-span-2"
                label="Valor de todas las criptomonedas"
                value={formatUsdCompact(market.global.totalMarketCapUsd)}
              />
            </div>
          )}
        </Panel>
      </div>
    </section>
  );
}

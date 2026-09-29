import { ANALYSIS_MODES, STRATEGIES, isStrategyId, isWithinTolerance, type AnalysisMode, type Bias, type RiskLevel } from "@tradex/core";
import Link from "next/link";
import { CoinIcon } from "@/components/coin-icon";
import { ChevronDown } from "@/components/icons";
import { Panel, PanelHeader, RiskMeter, SectionHeading, VerdictBadge, buttonStyles, cn, type Verdict } from "@/components/ui";
import type { CoinAnalysis, IdeaRow } from "@/lib/data";
import { MODE_LABEL } from "@/lib/labels";

const BIAS_LABEL: Record<Bias, string> = { alcista: "Alcista", bajista: "Bajista", neutral: "Neutral" };

type IdeasByMode = Record<AnalysisMode, { marketNote: string | null; ideas: IdeaRow[] }>;

function bothNote(analysis: CoinAnalysis, hasIdea: boolean): string {
  if (hasIdea) return "Los dos análisis juntos";
  const t = analysis.technical.bias;
  const f = analysis.fundamental.bias;
  if (t !== "neutral" && t === f) return "Coinciden, sin entrada clara";
  if (t !== "neutral" && f !== "neutral") return "Se contradicen";
  return "Sin señal clara";
}

function VerdictCell({ verdict, note, idea }: { verdict: Verdict; note: string; idea?: IdeaRow }) {
  // En celular la flecha se oculta para que quepan las tres columnas; la palabra ya lo dice.
  const badge = <VerdictBadge verdict={verdict} className="max-sm:[&_svg]:hidden" />;
  return (
    <td className="px-2 py-2.5 sm:px-4">
      <div className="flex flex-col items-start gap-1">
        {idea ? (
          <Link href={`/panel/operaciones/${idea.id}`} className="rounded-sm transition-opacity duration-150 hover:opacity-80" title="Ver la operación">
            {badge}
          </Link>
        ) : (
          badge
        )}
        <span className="hidden text-xs text-ink-3 sm:block">{note}</span>
      </div>
    </td>
  );
}

export function DecisionsSection({
  analyses,
  byMode,
  preferred,
  maxRisk,
  maxLeverage,
  excluded,
  images,
}: {
  analyses: CoinAnalysis[];
  byMode: IdeasByMode;
  preferred: AnalysisMode;
  maxRisk: RiskLevel;
  maxLeverage: number;
  excluded: ReadonlySet<string>;
  images: Map<string, string | null>;
}) {
  const ideaFor = (m: AnalysisMode, symbol: string) => byMode[m].ideas.find((i) => i.symbol === symbol);
  const rows = analyses
    .filter((a) => !excluded.has(a.symbol))
    .map((analysis) => ({ analysis, hasIdea: ANALYSIS_MODES.some((m) => ideaFor(m, analysis.symbol)) }))
    .sort((a, b) => Number(b.hasIdea) - Number(a.hasIdea) || a.analysis.rank - b.analysis.rank);
  const ideas = byMode[preferred].ideas.filter((idea) => !excluded.has(idea.symbol));
  const withinLimit = ideas.filter((idea) => isWithinTolerance(idea.risk_level, maxRisk)).length;

  return (
    <section id="decisiones" aria-labelledby="decisiones-titulo" className="scroll-mt-32 space-y-4">
      <SectionHeading
        id="decisiones-titulo"
        title="Decisiones del día"
        description="Long es comprar esperando que suba; Short es vender esperando que baje. Esperar significa que hoy no hay una entrada clara."
        action={
          <p className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
            Tu límite
            <RiskMeter level={maxRisk} />
            <span className="text-ink-2 tabular-nums">hasta {maxLeverage}x</span>
            <Link href="/panel/preferencias" className="font-medium text-gold hover:text-gold-hover">
              Editar
            </Link>
          </p>
        }
      />

      {rows.length > 0 && (
        <Panel className="reveal overflow-hidden">
          <PanelHeader
            title="Qué dice cada análisis"
            description="Toca Long o Short para ver la operación completa: el porqué, el riesgo y cómo hacerla en Binance."
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[20rem] text-sm">
              <thead className="text-left text-xs text-ink-3">
                <tr className="border-b border-rule">
                  <th scope="col" className="px-2 py-2 font-normal sm:px-4">Moneda</th>
                  {ANALYSIS_MODES.map((m) => (
                    <th key={m} scope="col" className="px-2 py-2 font-normal sm:px-4">
                      {MODE_LABEL[m]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ analysis }) => {
                  const technical = ideaFor("tecnico", analysis.symbol);
                  const fundamental = ideaFor("fundamental", analysis.symbol);
                  const both = ideaFor("hibrido", analysis.symbol);
                  return (
                    <tr key={analysis.symbol} className="border-b border-rule transition-colors duration-150 last:border-b-0 hover:bg-raised/40">
                      <th scope="row" className="py-2.5 pr-2 pl-3 text-left font-normal sm:px-4">
                        <span className="flex items-center gap-2">
                          <CoinIcon symbol={analysis.symbol} image={images.get(analysis.symbol)} size={22} />
                          <span className="font-semibold text-ink">{analysis.symbol.replace(/USDT$/, "")}</span>
                        </span>
                      </th>
                      <VerdictCell
                        verdict={technical?.direction ?? "esperar"}
                        note={
                          technical?.strategy && isStrategyId(technical.strategy)
                            ? `🧪 ${STRATEGIES[technical.strategy].name}`
                            : `${BIAS_LABEL[analysis.technical.bias]} · ${analysis.technical.confidence}%`
                        }
                        idea={technical}
                      />
                      <VerdictCell
                        verdict={fundamental?.direction ?? "esperar"}
                        note={`${BIAS_LABEL[analysis.fundamental.bias]} · ${analysis.fundamental.confidence}%`}
                        idea={fundamental}
                      />
                      <VerdictCell
                        verdict={both?.direction ?? "esperar"}
                        note={both?.strategy ? "Estrategia y noticias" : bothNote(analysis, Boolean(both))}
                        idea={both}
                      />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel className="reveal relative overflow-hidden border-gold/30 p-6">
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(30rem_12rem_at_100%_0%,rgb(245_184_46/0.12),transparent)]"
          aria-hidden
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-lg font-semibold text-ink">
              {ideas.length} {ideas.length === 1 ? "operación" : "operaciones"} para hoy en modo {MODE_LABEL[preferred].toLowerCase()}
            </p>
            <p className="text-sm text-ink-2">
              {withinLimit} dentro de tu límite. Cada una explica el porqué, el apalancamiento y cómo hacerla en Binance.
            </p>
          </div>
          <Link href="/panel/operaciones" className={cn(buttonStyles.primary, "h-11 px-5")}>
            Ver las operaciones del día
            <ChevronDown className="size-4 -rotate-90" />
          </Link>
        </div>
      </Panel>
    </section>
  );
}

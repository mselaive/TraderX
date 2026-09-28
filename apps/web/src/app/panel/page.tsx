import { ANALYSIS_MODES, isWithinTolerance, type AnalysisMode } from "@tradex/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Change, PageHeader, Panel, PanelHeader, RiskMeter, buttonStyles, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccount, getLatestBriefing, type FearGreed } from "@/lib/data";
import { formatDateTime, formatNumber } from "@/lib/format";
import { MODE_LABEL } from "@/lib/labels";
import { IDEA_COLUMNS } from "./idea-columns";
import { IdeaRow } from "./idea-row";

export const metadata: Metadata = { title: "Briefing del día" };

const IMPACT_DOT = { alto: "bg-risk-4", medio: "bg-risk-3", bajo: "bg-ink-3" } as const;

// Zonas del índice Fear & Greed, de miedo extremo a codicia extrema.
const FEAR_GREED_ZONES = [
  { until: 25, className: "bg-bear" },
  { until: 45, className: "bg-risk-3" },
  { until: 55, className: "bg-ink-4" },
  { until: 75, className: "bg-risk-2" },
  { until: 100, className: "bg-bull" },
].map((zone, i, all) => ({ ...zone, width: zone.until - (all[i - 1]?.until ?? 0) }));

function FearGreedGauge({ fearGreed }: { fearGreed: FearGreed }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between">
        <span className="text-xs text-ink-3">Fear &amp; Greed</span>
        <span className="text-sm text-ink-2 first-letter:uppercase">{fearGreed.label}</span>
      </div>
      <div className="text-2xl font-semibold text-ink tabular-nums">{fearGreed.value}</div>
      <div className="relative" role="img" aria-label={`Índice Fear & Greed en ${fearGreed.value} de 100`}>
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
          {FEAR_GREED_ZONES.map((zone) => (
            <span key={zone.until} className={cn("h-full opacity-60", zone.className)} style={{ width: `${zone.width}%` }} />
          ))}
        </div>
        <span
          className="absolute -top-1 h-3.5 w-0.5 -translate-x-1/2 rounded-full bg-ink"
          style={{ left: `${fearGreed.value}%` }}
          aria-hidden
        />
      </div>
    </div>
  );
}

function ModeSwitch({ current, preferred }: { current: AnalysisMode; preferred: AnalysisMode }) {
  return (
    <nav aria-label="Modo de análisis" className="inline-flex rounded border border-rule bg-panel p-0.5">
      {ANALYSIS_MODES.map((m) => (
        <Link
          key={m}
          href={m === preferred ? "/panel" : `/panel?modo=${m}`}
          aria-current={m === current ? "page" : undefined}
          className={cn(
            "flex h-8 items-center rounded-sm px-3 text-sm font-medium transition-colors duration-150",
            m === current ? "bg-raised text-gold" : "text-ink-2 hover:text-ink",
          )}
        >
          {MODE_LABEL[m]}
        </Link>
      ))}
    </nav>
  );
}

export default async function BriefingPage({ searchParams }: PageProps<"/panel">) {
  const user = await requireUser();
  const { prefs } = await getAccount(user.id);
  if (!prefs.onboarded_at) redirect("/panel/bienvenida");

  const params = await searchParams;
  const requested = typeof params.modo === "string" ? params.modo : undefined;
  const mode: AnalysisMode = ANALYSIS_MODES.includes(requested as AnalysisMode) ? (requested as AnalysisMode) : prefs.mode;
  const briefing = await getLatestBriefing(mode);
  const excluded = new Set(prefs.excluded_symbols);
  const ideas = briefing?.ideas.filter((idea) => !excluded.has(idea.symbol)) ?? [];
  const withinLimit = ideas.filter((idea) => isWithinTolerance(idea.risk_level, prefs.max_risk)).length;
  const hour = `${String(prefs.briefing_hour).padStart(2, "0")}:00`;
  const otherMode: AnalysisMode = mode === "hibrido" ? "tecnico" : "hibrido";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Briefing del día"
        description={
          briefing
            ? `Datos tomados el ${formatDateTime(briefing.takenAt, prefs.timezone)}.`
            : `Se genera cada día a las ${hour}.`
        }
        action={<ModeSwitch current={mode} preferred={prefs.mode} />}
      />

      {!briefing ? (
        <Panel className="flex flex-col items-start gap-4 p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-ink">El primer briefing todavía no está listo</h2>
            <p className="max-w-prose text-sm text-ink-2">
              Cada día a las {hour} aparecerán aquí las ideas del día, ordenadas de menos a más riesgo.
            </p>
          </div>
          <Link href="/panel/preferencias" className={buttonStyles.secondary}>
            Revisar mis preferencias
          </Link>
        </Panel>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <Panel className="overflow-hidden">
            <PanelHeader
              title="Ideas de hoy"
              description={briefing.marketNote}
              action={
                <p className="shrink-0 text-right text-xs text-ink-3">
                  <span className="font-medium text-ink tabular-nums">{ideas.length}</span> ideas
                  <br />
                  <span className="font-medium text-ink tabular-nums">{withinLimit}</span> dentro de tu límite
                </p>
              }
            />
            {ideas.length === 0 ? (
              <div className="flex flex-col items-start gap-3 p-6">
                <p className="text-sm text-ink-2">No hay ideas en modo {MODE_LABEL[mode].toLowerCase()} hoy.</p>
                <Link href={otherMode === prefs.mode ? "/panel" : `/panel?modo=${otherMode}`} className={buttonStyles.secondary}>
                  Ver el modo {MODE_LABEL[otherMode].toLowerCase()}
                </Link>
              </div>
            ) : (
              <>
                <div
                  className={cn(
                    "hidden gap-x-4 border-b border-rule px-4 py-2 text-xs text-ink-3 sm:grid",
                    IDEA_COLUMNS,
                  )}
                  aria-hidden
                >
                  <span>Par</span>
                  <span>Entrada</span>
                  <span>Objetivo</span>
                  <span>R:R</span>
                  <span>Riesgo</span>
                  <span />
                </div>
                {ideas.map((idea) => (
                  <IdeaRow key={idea.id} idea={idea} mode={mode} maxRisk={prefs.max_risk} maxLeverage={prefs.max_leverage} />
                ))}
              </>
            )}
          </Panel>

          <aside className="space-y-6">
            <Panel className="space-y-4 p-4">
              {briefing.fearGreed && <FearGreedGauge fearGreed={briefing.fearGreed} />}
              {briefing.global && (
                <dl className="space-y-2 border-t border-rule pt-4 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-ink-3">Mercado en 24 h</dt>
                    <dd>
                      <Change value={briefing.global.marketCapChange24hPct} className="font-medium" />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-3">Dominancia de BTC</dt>
                    <dd className="font-medium text-ink tabular-nums">{formatNumber(briefing.global.btcDominancePct)}%</dd>
                  </div>
                </dl>
              )}
            </Panel>

            {briefing.recap && (
              <Panel>
                <PanelHeader title="Qué pasó en 24 horas" />
                <div className="space-y-4 p-4">
                  <ul className="space-y-2 text-sm text-ink-2">
                    {briefing.recap.summary.map((line) => (
                      <li key={line} className="flex gap-2">
                        <span className="mt-2 size-1 shrink-0 rounded-full bg-ink-3" aria-hidden />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                  {briefing.recap.keyEvents.length > 0 && (
                    <div className="space-y-2 border-t border-rule pt-4">
                      <p className="text-xs font-medium text-ink-2">Eventos a vigilar</p>
                      <ul className="space-y-2 text-sm">
                        {briefing.recap.keyEvents.map((event) => (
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
                </div>
              </Panel>
            )}

            <Panel>
              <PanelHeader
                title="Tu perfil de riesgo"
                action={
                  <Link href="/panel/preferencias" className="text-xs font-medium text-gold hover:text-gold-hover">
                    Editar
                  </Link>
                }
              />
              <dl className="space-y-3 p-4 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-3">Modo</dt>
                  <dd className="text-ink">{MODE_LABEL[prefs.mode]}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-3">Riesgo máximo</dt>
                  <dd>
                    <RiskMeter level={prefs.max_risk} />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-ink-3">Apalancamiento máximo</dt>
                  <dd className="text-ink tabular-nums">{prefs.max_leverage}x</dd>
                </div>
              </dl>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}

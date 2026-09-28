"use client";

import {
  assessRisk,
  buildLessons,
  isWithinTolerance,
  type AnalysisMode,
  type RiskLevel,
} from "@tradex/core";
import { useMemo, useState } from "react";
import { Alert, ChevronDown } from "@/components/icons";
import { RiskRuler } from "@/components/risk-ruler";
import { DirectionTag, RiskMeter, cn } from "@/components/ui";
import type { IdeaRow as IdeaData } from "@/lib/data";
import { formatNumber, formatPct, formatPrice } from "@/lib/format";
import { HORIZON_LABEL, MODE_LABEL } from "@/lib/labels";
import { IDEA_COLUMNS } from "./idea-columns";

const MAX_SIMULATED_LEVERAGE = 20;
const LEVERAGE_TICKS = [1, 5, 10, 15, 20];

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bull" | "bear" }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-ink-3">{label}</dt>
      <dd className={cn("text-sm font-medium tabular-nums", tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : "text-ink")}>
        {value}
      </dd>
    </div>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="text-ink-3">{label}</span>
        <span className="font-medium text-ink tabular-nums">{value}%</span>
      </div>
      <div className="h-1 rounded-full bg-raised">
        <div className="h-1 rounded-full bg-ink-2" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
    </div>
  );
}

export function IdeaRow({
  idea,
  mode,
  maxRisk,
  maxLeverage,
}: {
  idea: IdeaData;
  mode: AnalysisMode;
  maxRisk: RiskLevel;
  maxLeverage: number;
}) {
  const [leverage, setLeverage] = useState(idea.leverage);
  const entry = (Number(idea.entry_low) + Number(idea.entry_high)) / 2;
  const atrPct = Number(idea.atr_pct);
  const stop = Number(idea.stop);
  const target = Number(idea.target_1);

  // El mismo cálculo que hizo el motor, recalculado en vivo con el apalancamiento elegido.
  const risk = useMemo(
    () =>
      assessRisk({
        symbol: idea.symbol,
        direction: idea.direction,
        entry,
        stop,
        target,
        leverage,
        atrPct,
        liquidityRank: idea.liquidity_rank,
        mode,
        technicalAlignment: Number(idea.technical_alignment),
        fundamentalAlignment: Number(idea.fundamental_alignment),
        eventRisk: idea.event_risk,
        fundingRate: idea.funding_rate === null ? null : Number(idea.funding_rate),
      }),
    [idea, entry, stop, target, atrPct, leverage, mode],
  );
  const lessons = useMemo(() => buildLessons(risk, leverage, atrPct), [risk, leverage, atrPct]);
  const m = risk.metrics;
  const overRisk = !isWithinTolerance(risk.level, maxRisk);
  const base = idea.symbol.replace(/USDT$/, "");
  const entryText = `${formatPrice(Number(idea.entry_low))} – ${formatPrice(Number(idea.entry_high))}`;
  const rrText = m.riskReward === null ? "n/d" : formatNumber(m.riskReward, 2);

  return (
    <details className="group border-b border-rule last:border-b-0 open:bg-inset/50">
      <summary
        className={cn(
          "grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 px-4 py-3 transition-colors duration-150 hover:bg-raised/50 [&::-webkit-details-marker]:hidden",
          IDEA_COLUMNS,
        )}
      >
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="text-sm font-semibold text-ink">{base}</span>
          <span className="text-xs text-ink-3">/USDT</span>
          <DirectionTag direction={idea.direction} />
          <span className="text-xs text-ink-2 tabular-nums">{leverage}x</span>
        </div>
        <span className="hidden text-ink tabular-nums sm:block">{entryText}</span>
        <span className="hidden text-bull tabular-nums sm:block">{formatPrice(target)}</span>
        <span className="hidden text-ink tabular-nums sm:block">{rrText}</span>
        <div className="flex flex-col items-end gap-0.5 sm:items-start">
          <RiskMeter level={risk.level} score={risk.score} />
          {overRisk && <span className="text-xs text-risk-4">Sobre tu límite</span>}
        </div>
        <ChevronDown className="hidden size-4 text-ink-3 group-open:rotate-180 sm:block" />
        <div className="col-span-2 flex gap-4 text-xs text-ink-2 tabular-nums sm:hidden">
          <span>
            <span className="text-ink-3">Entrada </span>
            {entryText}
          </span>
          <span>
            <span className="text-ink-3">R:R </span>
            {rrText}
          </span>
        </div>
      </summary>

      <div className="grid gap-8 border-t border-rule px-4 py-5 lg:grid-cols-2">
        <div className="space-y-5">
          <p className="text-sm text-ink">{idea.thesis}</p>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Entrada" value={entryText} />
            <Stat label="Stop" value={formatPrice(stop)} tone="bear" />
            <Stat
              label={idea.target_2 === null ? "Objetivo" : "Objetivos"}
              value={idea.target_2 === null ? formatPrice(target) : `${formatPrice(target)} / ${formatPrice(Number(idea.target_2))}`}
              tone="bull"
            />
            <Stat label="Plazo" value={HORIZON_LABEL[idea.horizon]} />
          </dl>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-ink-3">Técnico</dt>
              <dd className="text-ink-2">{idea.technical_reason}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">Fundamental</dt>
              <dd className="text-ink-2">{idea.fundamental_reason}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-3">Se descarta si</dt>
              <dd className="text-ink-2">{idea.invalidation}</dd>
            </div>
          </dl>
          <div className="grid gap-3 sm:grid-cols-2">
            <Bar label="Confianza de la IA" value={idea.confidence} />
            <Bar label={`Apoyo de los análisis, modo ${MODE_LABEL[mode].toLowerCase()}`} value={idea.confidence_by_mode} />
          </div>
        </div>

        <div className="space-y-4 rounded-lg border border-rule bg-panel p-4">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={`lev-${idea.id}`} className="text-sm font-semibold text-ink">
              Simulador de apalancamiento
            </label>
            <span className="text-xs text-ink-3">
              Tu máximo <span className="text-ink-2 tabular-nums">{maxLeverage}x</span>
            </span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <input
                id={`lev-${idea.id}`}
                type="range"
                min={1}
                max={MAX_SIMULATED_LEVERAGE}
                step={1}
                value={leverage}
                onChange={(e) => setLeverage(Number(e.target.value))}
                className="w-full accent-gold"
                aria-valuetext={`${leverage}x`}
              />
              <div className="relative h-4 text-xs text-ink-3 tabular-nums" aria-hidden>
                {LEVERAGE_TICKS.map((tick) => (
                  <span
                    key={tick}
                    className="absolute -translate-x-1/2 first:translate-x-0 last:-translate-x-full"
                    style={{ left: `${((tick - 1) / (MAX_SIMULATED_LEVERAGE - 1)) * 100}%` }}
                  >
                    {tick}x
                  </span>
                ))}
              </div>
            </div>
            <span className={cn("w-12 text-right text-xl font-semibold tabular-nums", leverage > maxLeverage ? "text-risk-4" : "text-gold")}>
              {leverage}x
            </span>
          </div>

          <div>
            <RiskRuler
              direction={idea.direction}
              entry={entry}
              stop={stop}
              target={target}
              liquidationPrice={m.liquidationPrice}
              atrPct={atrPct}
            />
            <p className="text-xs text-ink-3">Cada marca es un día normal: la moneda se mueve ±{formatPct(atrPct)} en un día típico.</p>
          </div>

          <dl className="grid grid-cols-2 gap-4 border-t border-rule pt-4">
            <Stat
              label="Liquidación"
              value={m.liquidationDistancePct === null ? "No se liquida" : `-${formatPct(m.liquidationDistancePct)}`}
              tone={m.liquidationDistancePct === null ? undefined : "bear"}
            />
            <Stat label="Colchón" value={m.cushionAtrs === null ? "—" : `${formatNumber(m.cushionAtrs)} días`} />
            <Stat label="Un día en contra" value={`-${formatPct(m.badDayMarginLossPct, 0)} del margen`} tone="bear" />
            <Stat
              label="Funding por día"
              value={m.fundingPerDayPct === null ? "—" : `${m.fundingPerDayPct > 0 ? "-" : "+"}${formatPct(Math.abs(m.fundingPerDayPct), 2)}`}
            />
          </dl>

          <div className="space-y-2 border-t border-rule pt-4">
            <p className="text-xs font-medium text-ink-2">Por qué este riesgo</p>
            <ul className="space-y-1.5 text-sm">
              {risk.factors.map((f) => (
                <li key={f.key} className="flex justify-between gap-4 text-ink-2">
                  <span>{f.detail}</span>
                  <span className="shrink-0 text-ink-3 tabular-nums">+{formatNumber(f.points)}</span>
                </li>
              ))}
              {risk.flags.map((f) => (
                <li key={f.key} className="flex items-start gap-2 font-medium text-risk-4">
                  <Alert className="mt-0.5 size-4 shrink-0" />
                  <span>{f.detail}</span>
                </li>
              ))}
            </ul>
          </div>

          {lessons.length > 0 && (
            <div className="space-y-1.5 border-l-2 border-gold pl-3">
              <p className="text-xs font-medium text-gold">Para aprender</p>
              <ul className="space-y-1.5 text-sm text-ink-2">
                {lessons.map((lesson) => (
                  <li key={lesson}>{lesson}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}

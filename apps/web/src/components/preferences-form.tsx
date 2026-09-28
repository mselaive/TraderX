"use client";

import { ANALYSIS_MODES, HORIZONS, RISK_LEVELS, type AnalysisMode, type Horizon, type RiskLevel } from "@tradex/core";
import { useActionState, useState, useSyncExternalStore, type ReactNode } from "react";
import { Segmented } from "@/components/segmented";
import { SubmitButton } from "@/components/submit-button";
import { Field, FormMessage, Input, RiskMeter, Select } from "@/components/ui";
import { initialFormState } from "@/lib/actions/form-state";
import { savePreferences } from "@/lib/actions/preferences";
import { EXPERIENCE_LABEL, HORIZON_LABEL, MODE_DESCRIPTION, MODE_LABEL, type Experience } from "@/lib/labels";

export interface PreferencesValues {
  displayName: string;
  experience: Experience;
  mode: AnalysisMode;
  technicalWeight: number;
  maxRisk: RiskLevel;
  maxLeverage: number;
  horizon: Horizon;
  briefingHour: number;
  timezone: string;
  excludedSymbols: string[];
}

const RISK_HELP: Record<RiskLevel, string> = {
  conservadora: "Sólo ideas prudentes",
  moderada: "Algo de riesgo, sin excesos",
  riesgosa: "Acepto ideas agresivas",
  peligrosa: "Quiero ver todo",
};

const LEVERAGE_OPTIONS = ["1", "2", "3", "5", "10", "15", "20"] as const;

const noopSubscribe = () => () => {};

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="grid gap-4 px-6 py-6 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-8">
      <div className="space-y-1">
        <h2 id={id} className="text-sm font-semibold text-ink">
          {title}
        </h2>
        <p className="text-xs text-ink-3">{description}</p>
      </div>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

/** Grupo de opciones con su leyenda (para lectores de pantalla y teclado). */
function Group({ legend, hideLegend, children }: { legend: string; hideLegend?: boolean; children: ReactNode }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className={hideLegend ? "sr-only" : "mb-1.5 text-xs font-medium text-ink-2"}>{legend}</legend>
      {children}
    </fieldset>
  );
}

export function PreferencesForm({ initial, onboarding = false }: { initial: PreferencesValues; onboarding?: boolean }) {
  const [state, formAction] = useActionState(savePreferences, initialFormState);
  const [experience, setExperience] = useState<Experience>(initial.experience);
  const [mode, setMode] = useState<AnalysisMode>(initial.mode);
  const [weight, setWeight] = useState(initial.technicalWeight);
  const [maxRisk, setMaxRisk] = useState<RiskLevel>(initial.maxRisk);
  const [leverage, setLeverage] = useState(String(initial.maxLeverage));
  const [horizon, setHorizon] = useState<Horizon>(initial.horizon);

  // En el primer ingreso se usa la zona horaria del navegador (en el servidor no existe).
  const browserTimeZone = useSyncExternalStore(
    noopSubscribe,
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    () => null,
  );
  const timezone = onboarding ? (browserTimeZone ?? initial.timezone) : initial.timezone;
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} noValidate className="divide-y divide-rule">
      {onboarding && <input type="hidden" name="onboarding" value="1" />}
      <input type="hidden" name="timezone" value={timezone} />

      <Section id="sec-perfil" title="Tu perfil" description="Así te verán tus amigos en las ligas.">
        <Field label="Nombre" htmlFor="displayName" error={errors.displayName}>
          <Input
            id="displayName"
            name="displayName"
            autoComplete="nickname"
            defaultValue={state.values?.displayName ?? initial.displayName}
            aria-invalid={Boolean(errors.displayName)}
            aria-describedby="displayName-msg"
            className="max-w-sm"
          />
        </Field>
        <Group legend="Experiencia">
          <Segmented
            name="experience"
            value={experience}
            onChange={setExperience}
            options={(Object.keys(EXPERIENCE_LABEL) as Experience[]).map((value) => ({ value, label: EXPERIENCE_LABEL[value] }))}
          />
        </Group>
      </Section>

      <Section id="sec-modo" title="Cómo se arman tus ideas" description="Elige qué análisis manda. Puedes mirar los otros modos cuando quieras.">
        <Group legend="Modo de análisis" hideLegend>
          <Segmented
            name="mode"
            value={mode}
            onChange={setMode}
            className="grid sm:grid-cols-3"
            options={ANALYSIS_MODES.map((m) => ({ value: m, label: MODE_LABEL[m], description: MODE_DESCRIPTION[m] }))}
          />
        </Group>
        {mode === "hibrido" ? (
          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <label htmlFor="technicalWeight" className="font-medium text-ink-2">
                Peso de cada análisis
              </label>
              <span className="text-ink-3 tabular-nums">
                Técnico {weight}% / Fundamental {100 - weight}%
              </span>
            </div>
            <input
              id="technicalWeight"
              name="technicalWeight"
              type="range"
              min={0}
              max={100}
              step={10}
              value={weight}
              onChange={(e) => setWeight(Number(e.target.value))}
              aria-valuetext={`Técnico ${weight}%, fundamental ${100 - weight}%`}
              className="w-full max-w-md accent-gold"
            />
          </div>
        ) : (
          <input type="hidden" name="technicalWeight" value={weight} />
        )}
      </Section>

      <Section id="sec-riesgo" title="Tu límite de riesgo" description="Las ideas por encima de tu límite se muestran igual, pero con advertencia.">
        <Group legend="Riesgo máximo">
          <Segmented
            name="maxRisk"
            value={maxRisk}
            onChange={setMaxRisk}
            className="grid grid-cols-2 lg:grid-cols-4"
            options={RISK_LEVELS.map((level) => ({
              value: level,
              label: <RiskMeter level={level} />,
              description: RISK_HELP[level],
            }))}
          />
          {errors.maxRisk && <p className="text-xs text-bear">{errors.maxRisk}</p>}
        </Group>
        <Group legend="Apalancamiento máximo">
          <Segmented
            name="maxLeverage"
            value={leverage}
            onChange={setLeverage}
            options={LEVERAGE_OPTIONS.map((x) => ({ value: x, label: <span className="tabular-nums">{x}x</span> }))}
          />
          <p className="text-xs text-ink-3">1x es sin apalancamiento: un mal día duele, pero no te liquida.</p>
        </Group>
      </Section>

      <Section id="sec-horario" title="Horario y plazo" description="Cuándo recibes el briefing y cuánto tiempo quieres mantener cada operación.">
        <Field label="Hora del briefing" htmlFor="briefingHour" hint={`Zona horaria: ${timezone}`} error={errors.briefingHour ?? errors.timezone}>
          <Select
            id="briefingHour"
            name="briefingHour"
            defaultValue={state.values?.briefingHour ?? String(initial.briefingHour)}
            aria-describedby="briefingHour-msg"
            className="max-w-40"
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {`${String(h).padStart(2, "0")}:00`}
              </option>
            ))}
          </Select>
        </Field>
        <Group legend="Plazo de las operaciones">
          <Segmented
            name="horizon"
            value={horizon}
            onChange={setHorizon}
            options={HORIZONS.map((h) => ({ value: h, label: HORIZON_LABEL[h] }))}
          />
        </Group>
      </Section>

      <Section id="sec-excluidas" title="Monedas que no quieres ver" description="Opcional. No aparecerán en tus ideas.">
        <Field label="Monedas excluidas" htmlFor="excludedSymbols" hint="Separadas por comas, por ejemplo: DOGE, PEPE" error={errors.excludedSymbols}>
          <Input
            id="excludedSymbols"
            name="excludedSymbols"
            placeholder="DOGE, PEPE"
            aria-describedby="excludedSymbols-msg"
            className="max-w-md"
            defaultValue={
              state.values?.excludedSymbols ?? initial.excludedSymbols.map((s) => s.replace(/USDT$/, "")).join(", ")
            }
          />
        </Field>
      </Section>

      <div className="flex flex-col-reverse gap-3 px-6 py-5 sm:flex-row sm:items-center sm:justify-end">
        {state.message && (
          <div className="sm:mr-auto">
            <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message}</FormMessage>
          </div>
        )}
        <SubmitButton pendingText="Guardando…" className="sm:w-auto">
          {onboarding ? "Guardar y ver el briefing" : "Guardar cambios"}
        </SubmitButton>
      </div>
    </form>
  );
}

"use client";

import { PROTECTION_LIMITS, type ProtectionMode, type ProtectionSettings } from "@tradex/core";
import { useActionState, useId, useState } from "react";
import { Segmented } from "@/components/segmented";
import { SubmitButton } from "@/components/submit-button";
import { Input, cn } from "@/components/ui";
import { saveProtections } from "@/lib/actions/preferences";
import { initialFormState } from "@/lib/actions/form-state";

function NumberField({
  name,
  value,
  suffix,
  label,
  error,
}: {
  name: keyof typeof PROTECTION_LIMITS;
  value: number;
  suffix: string;
  label: string;
  error?: string;
}) {
  const id = useId();
  const [min, max] = PROTECTION_LIMITS[name];
  return (
    <span className="inline-flex items-center gap-1.5">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Input
        id={id}
        name={name}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        defaultValue={value}
        aria-invalid={error ? true : undefined}
        className="h-8 w-16 px-2 text-center tabular-nums"
      />
      <span className="text-ink-3">{suffix}</span>
    </span>
  );
}

/** Los frenos de seguridad: una regla por fila, escrita como frase, con los números editables. */
export function ProtectionsSettings({ settings }: { settings: ProtectionSettings }) {
  const [state, action] = useActionState(saveProtections, initialFormState);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [mode, setMode] = useState<ProtectionMode>(settings.mode);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-5">
      <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-rule bg-inset p-4 transition-colors duration-150 hover:border-rule-strong">
        <span className="space-y-0.5">
          <span className="block text-sm font-medium text-ink">Usar frenos de seguridad</span>
          <span className="block text-xs text-ink-3">
            Pausan las operaciones nuevas después de una mala racha, como hacen los bots de trading, para no operar con rabia.
          </span>
        </span>
        <input type="checkbox" name="enabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-gold" />
      </label>

      <div className={cn("space-y-5 transition-opacity duration-150", !enabled && "opacity-50")}>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium text-ink-2">Cuando se activa un freno</legend>
          <Segmented
            name="mode"
            value={mode}
            onChange={setMode}
            className="grid gap-2 sm:grid-cols-2"
            options={[
              { value: "avisar", label: "Sólo avisarme", description: "Ves la pausa, pero puedes operar igual." },
              { value: "bloquear", label: "Bloquear", description: "No puedes abrir operaciones hasta que termine." },
            ]}
          />
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="mb-1 text-sm font-medium text-ink-2">Las reglas</legend>
          <div className="space-y-3 rounded-lg border border-rule bg-inset p-4 text-sm leading-9 text-ink-2">
            <p>
              <span className="font-medium text-ink">Racha de stops: </span>si toco el stop{" "}
              <NumberField name="stopStreak" value={settings.stopStreak} suffix="veces" label="Cantidad de stops" error={errors.stopStreak} /> en{" "}
              <NumberField name="stopWindowHours" value={settings.stopWindowHours} suffix="horas" label="Ventana de la racha" error={errors.stopWindowHours} />
              , pausa todo.
            </p>
            <p>
              <span className="font-medium text-ink">Caída máxima: </span>si mi portafolio cae{" "}
              <NumberField name="maxDrawdownPct" value={settings.maxDrawdownPct} suffix="%" label="Caída máxima" error={errors.maxDrawdownPct} /> en{" "}
              <NumberField name="drawdownWindowDays" value={settings.drawdownWindowDays} suffix="días" label="Días de la caída" error={errors.drawdownWindowDays} />, pausa
              todo.
            </p>
            <p>
              <span className="font-medium text-ink">Cada pausa dura </span>
              <NumberField name="pauseHours" value={settings.pauseHours} suffix="horas" label="Duración de la pausa" error={errors.pauseHours} />.
            </p>
            <p>
              <span className="font-medium text-ink">Enfriamiento: </span>después de cerrar una moneda, espero{" "}
              <NumberField name="cooldownHours" value={settings.cooldownHours} suffix="horas" label="Horas de enfriamiento" error={errors.cooldownHours} /> antes de volver a
              entrar en ella.
            </p>
            <p>
              <span className="font-medium text-ink">Moneda perdedora: </span>si pierdo en{" "}
              <NumberField name="losingTradesPerCoin" value={settings.losingTradesPerCoin} suffix="operaciones" label="Operaciones perdedoras" error={errors.losingTradesPerCoin} /> de
              la misma moneda en esos días, la pauso.
            </p>
            <p>
              <span className="font-medium text-ink">Máximo abiertas: </span>no tener más de{" "}
              <NumberField
                name="maxOpenPositions"
                value={settings.maxOpenPositions}
                suffix="operaciones"
                label="Máximo de operaciones abiertas"
                error={errors.maxOpenPositions}
              />{" "}
              abiertas a la vez, sumando todos tus portafolios y las órdenes que esperan su precio.
            </p>
            <p>
              <span className="font-medium text-ink">Riesgo abierto: </span>si todo lo abierto en un portafolio tocara el stop a la vez, no
              perder más del{" "}
              <NumberField name="maxOpenRiskPct" value={settings.maxOpenRiskPct} suffix="%" label="Riesgo abierto máximo" error={errors.maxOpenRiskPct} /> de
              ese portafolio.
            </p>
            <p className="text-xs leading-normal text-ink-3">
              Un 0 en el enfriamiento, en la moneda perdedora, en el máximo o en el riesgo abierto apaga esa regla. La prueba de las
              estrategias supone hasta 5 operaciones a la vez en un portafolio. El riesgo abierto es la regla del 6 % de Alexander Elder:
              junto con la del 1 % por operación, evita que varias pérdidas seguidas hundan la cuenta. Lo ya ganado no cuenta como riesgo:
              un stop en la entrada no arriesga nada (no entra en la prueba, que usa montos iguales y sin apalancamiento).
            </p>
          </div>
        </fieldset>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pendingText="Guardando…" variant="secondary">
          Guardar frenos
        </SubmitButton>
        {state.message && <span className={cn("text-sm", state.status === "error" ? "text-bear" : "text-bull")}>{state.message}</span>}
      </div>
    </form>
  );
}

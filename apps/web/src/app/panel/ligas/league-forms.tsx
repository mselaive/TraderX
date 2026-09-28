"use client";

import { useActionState, useState } from "react";
import { Segmented } from "@/components/segmented";
import { SubmitButton } from "@/components/submit-button";
import { Field, FormMessage, Input, Panel, PanelHeader } from "@/components/ui";
import { initialFormState } from "@/lib/actions/form-state";
import { createLeague, joinLeague } from "@/lib/actions/leagues";

const CAPITALS = [
  { value: "1000", label: <span className="tabular-nums">1.000 US$</span> },
  { value: "10000", label: <span className="tabular-nums">10.000 US$</span> },
  { value: "100000", label: <span className="tabular-nums">100.000 US$</span> },
] as const;

export function CreateLeagueForm() {
  const [state, formAction] = useActionState(createLeague, initialFormState);
  const [capital, setCapital] = useState<string>(state.values?.capital ?? "10000");
  return (
    <Panel id="crear-liga" className="scroll-mt-24">
      <PanelHeader title="Crear una liga" description="Todos parten con el mismo capital simulado." />
      <form action={formAction} className="space-y-4 p-4" noValidate>
        {state.message && <FormMessage tone="error">{state.message}</FormMessage>}
        <Field label="Nombre de la liga" htmlFor="name" error={state.fieldErrors?.name}>
          <Input
            id="name"
            name="name"
            placeholder="Los del grupo"
            defaultValue={state.values?.name}
            aria-invalid={Boolean(state.fieldErrors?.name)}
            aria-describedby="name-msg"
          />
        </Field>
        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 text-xs font-medium text-ink-2">Capital inicial</legend>
          <Segmented name="capital" value={capital} onChange={setCapital} options={CAPITALS} className="grid grid-cols-3" />
          {state.fieldErrors?.capital && <p className="text-xs text-bear">{state.fieldErrors.capital}</p>}
        </fieldset>
        <SubmitButton pendingText="Creando…" className="w-full">
          Crear liga
        </SubmitButton>
      </form>
    </Panel>
  );
}

export function JoinLeagueForm() {
  const [state, formAction] = useActionState(joinLeague, initialFormState);
  return (
    <Panel>
      <PanelHeader title="Unirse con un código" description="Pídeselo a quien creó la liga." />
      <form action={formAction} className="space-y-4 p-4" noValidate>
        <Field label="Código de invitación" htmlFor="code" error={state.fieldErrors?.code}>
          <Input
            id="code"
            name="code"
            placeholder="a1b2c3d4e5"
            autoComplete="off"
            spellCheck={false}
            defaultValue={state.values?.code}
            aria-invalid={Boolean(state.fieldErrors?.code)}
            aria-describedby="code-msg"
            className="font-mono"
          />
        </Field>
        <SubmitButton pendingText="Uniéndote…" variant="secondary" className="w-full">
          Unirme a la liga
        </SubmitButton>
      </form>
    </Panel>
  );
}

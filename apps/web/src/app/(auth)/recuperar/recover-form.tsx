"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, FormMessage, Input } from "@/components/ui";
import { requestPasswordReset } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/actions/form-state";

export function RecoverForm() {
  const [state, formAction] = useActionState(requestPasswordReset, initialFormState);

  if (state.status === "success") return <FormMessage tone="success">{state.message}</FormMessage>;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      <Field label="Correo" htmlFor="email" error={state.fieldErrors?.email}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.values?.email}
          aria-invalid={Boolean(state.fieldErrors?.email)}
          aria-describedby="email-msg"
          required
        />
      </Field>
      <SubmitButton pendingText="Enviando…" className="w-full">
        Enviar enlace
      </SubmitButton>
    </form>
  );
}

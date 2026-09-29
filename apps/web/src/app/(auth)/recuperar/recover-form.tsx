"use client";

import { useActionState } from "react";
import { IconInput } from "@/components/auth-inputs";
import { Mail } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/ui";
import { requestPasswordReset } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/actions/form-state";

export function RecoverForm() {
  const [state, formAction] = useActionState(requestPasswordReset, initialFormState);
  const error = state.fieldErrors?.email;

  if (state.status === "success") {
    return (
      <div className="animate-fade-up space-y-4 text-center">
        <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-gold/15 text-gold">
          <Mail className="size-8" />
        </span>
        <p className="text-sm text-ink-2">{state.message}</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-5" noValidate>
      {state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      <div className="space-y-1.5">
        <label htmlFor="email" className="block text-sm font-medium text-ink-2">
          Correo de tu cuenta
        </label>
        <IconInput
          icon={<Mail />}
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="tucorreo@ejemplo.com"
          defaultValue={state.values?.email}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "email-msg" : undefined}
          required
        />
        {error && (
          <p id="email-msg" className="text-xs text-bear">
            {error}
          </p>
        )}
      </div>
      <SubmitButton pendingText="Enviando…" className="h-12 w-full text-base">
        Enviar enlace
      </SubmitButton>
    </form>
  );
}

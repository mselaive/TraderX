"use client";

import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, FormMessage, Input, buttonStyles } from "@/components/ui";
import { updatePassword } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/actions/form-state";

export function PasswordForm() {
  const [state, formAction] = useActionState(updatePassword, initialFormState);
  const errors = state.fieldErrors ?? {};

  if (state.status === "success") {
    return (
      <div className="space-y-4">
        <FormMessage tone="success">{state.message}</FormMessage>
        <Link href="/panel" className={buttonStyles.secondary}>
          Ir al briefing
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      <Field label="Contraseña nueva" htmlFor="password" error={errors.password}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby="password-msg"
        />
      </Field>
      <Field label="Repite la contraseña" htmlFor="confirm" error={errors.confirm}>
        <Input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          aria-invalid={Boolean(errors.confirm)}
          aria-describedby="confirm-msg"
        />
      </Field>
      <SubmitButton pendingText="Guardando…" className="w-full">
        Guardar contraseña
      </SubmitButton>
    </form>
  );
}

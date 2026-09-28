"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, FormMessage, Input } from "@/components/ui";
import { signUp } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/actions/form-state";

export function SignUpForm() {
  const [state, formAction] = useActionState(signUp, initialFormState);
  const errors = state.fieldErrors ?? {};

  if (state.status === "success") {
    return (
      <div className="space-y-3">
        <FormMessage tone="success">{state.message}</FormMessage>
        <p className="text-sm text-ink-3">Si no lo ves en unos minutos, revisa la carpeta de spam.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {state.message && <FormMessage tone="error">{state.message}</FormMessage>}
      <Field label="Nombre" htmlFor="displayName" hint="Así te verán tus amigos en las ligas." error={errors.displayName}>
        <Input
          id="displayName"
          name="displayName"
          autoComplete="nickname"
          defaultValue={state.values?.displayName}
          aria-invalid={Boolean(errors.displayName)}
          aria-describedby="displayName-msg"
          required
        />
      </Field>
      <Field label="Correo" htmlFor="email" error={errors.email}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={state.values?.email}
          aria-invalid={Boolean(errors.email)}
          aria-describedby="email-msg"
          required
        />
      </Field>
      <Field label="Contraseña" htmlFor="password" hint="Al menos 8 caracteres, con letras y números." error={errors.password}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby="password-msg"
          required
        />
      </Field>
      <SubmitButton pendingText="Creando tu cuenta…" className="w-full">
        Crear cuenta
      </SubmitButton>
    </form>
  );
}

"use client";

import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Field, FormMessage, Input } from "@/components/ui";
import { signIn } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/actions/form-state";

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const [state, formAction] = useActionState(signIn, initialFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {notice && state.status === "idle" && <FormMessage tone="error">{notice}</FormMessage>}
      {state.message && <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message}</FormMessage>}
      <input type="hidden" name="next" value={next ?? ""} />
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
      <Field label="Contraseña" htmlFor="password" error={errors.password}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby="password-msg"
          required
        />
      </Field>
      <div className="flex justify-end">
        <Link href="/recuperar" className="text-xs font-medium text-ink-2 hover:text-gold">
          ¿Olvidaste tu contraseña?
        </Link>
      </div>
      <SubmitButton pendingText="Entrando…" className="w-full">
        Entrar
      </SubmitButton>
    </form>
  );
}

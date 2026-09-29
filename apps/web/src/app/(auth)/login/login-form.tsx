"use client";

import Link from "next/link";
import { useActionState } from "react";
import { IconInput, PasswordInput } from "@/components/auth-inputs";
import { Lock, Mail } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/ui";
import { signIn } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/actions/form-state";

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const [state, formAction] = useActionState(signIn, initialFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-5" noValidate>
      {notice && state.status === "idle" && <FormMessage tone="error">{notice}</FormMessage>}
      {state.message && <FormMessage tone={state.status === "success" ? "success" : "error"}>{state.message}</FormMessage>}
      <input type="hidden" name="next" value={next ?? ""} />

      <div className="space-y-1.5">
        <label htmlFor="email" className="block text-sm font-medium text-ink-2">
          Correo
        </label>
        <IconInput
          icon={<Mail />}
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="tucorreo@ejemplo.com"
          defaultValue={state.values?.email}
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "email-msg" : undefined}
          required
        />
        {errors.email && (
          <p id="email-msg" className="text-xs text-bear">
            {errors.email}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between">
          <label htmlFor="password" className="block text-sm font-medium text-ink-2">
            Contraseña
          </label>
          <Link href="/recuperar" className="text-xs font-medium text-gold hover:text-gold-hover">
            ¿La olvidaste?
          </Link>
        </div>
        <PasswordInput
          icon={<Lock />}
          id="password"
          name="password"
          autoComplete="current-password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? "password-msg" : undefined}
          required
        />
        {errors.password && (
          <p id="password-msg" className="text-xs text-bear">
            {errors.password}
          </p>
        )}
      </div>

      <SubmitButton pendingText="Entrando…" className="h-12 w-full text-base">
        Iniciar sesión
      </SubmitButton>
    </form>
  );
}

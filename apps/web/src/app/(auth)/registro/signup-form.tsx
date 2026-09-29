"use client";

import { useActionState } from "react";
import { IconInput, PasswordInput } from "@/components/auth-inputs";
import { Lock, Mail, User } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/ui";
import { signUp } from "@/lib/actions/auth";
import { initialFormState } from "@/lib/actions/form-state";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs text-bear">
      {message}
    </p>
  );
}

export function SignUpForm() {
  const [state, formAction] = useActionState(signUp, initialFormState);
  const errors = state.fieldErrors ?? {};

  if (state.status === "success") {
    return (
      <div className="animate-fade-up space-y-5 text-center">
        <span className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-gold/15 text-gold">
          <Mail className="size-8" />
        </span>
        <div className="space-y-2">
          <p className="text-xl font-bold text-ink">Revisa tu correo</p>
          <p className="text-sm text-ink-2">{state.message}</p>
        </div>
        <p className="rounded-lg bg-inset px-4 py-3 text-xs text-ink-3">
          ¿No llega en unos minutos? Revisa la carpeta de spam o de promociones.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-5" noValidate>
      {state.message && <FormMessage tone="error">{state.message}</FormMessage>}

      <div className="space-y-1.5">
        <label htmlFor="displayName" className="block text-sm font-medium text-ink-2">
          Tu nombre
        </label>
        <IconInput
          icon={<User />}
          id="displayName"
          name="displayName"
          autoComplete="nickname"
          placeholder="Así te verán en las ligas"
          defaultValue={state.values?.displayName}
          aria-invalid={Boolean(errors.displayName)}
          aria-describedby={errors.displayName ? "displayName-msg" : undefined}
          required
        />
        <FieldError id="displayName-msg" message={errors.displayName} />
      </div>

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
        <FieldError id="email-msg" message={errors.email} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="password" className="block text-sm font-medium text-ink-2">
          Contraseña
        </label>
        <PasswordInput
          icon={<Lock />}
          showStrength
          id="password"
          name="password"
          autoComplete="new-password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={errors.password ? "password-msg" : undefined}
          required
        />
        <FieldError id="password-msg" message={errors.password} />
      </div>

      <SubmitButton pendingText="Creando tu cuenta…" className="h-12 w-full text-base">
        Crear cuenta
      </SubmitButton>
      <p className="text-center text-xs text-ink-3">
        Al crear tu cuenta aceptas que Tradex es un juego educativo con dinero simulado, no asesoría financiera.
      </p>
    </form>
  );
}

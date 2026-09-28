"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { safeNextPath } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fieldErrorsFrom, type FormState } from "./form-state";

const email = z.email("Escribe un correo válido.");
const password = z
  .string()
  .min(8, "Usa al menos 8 caracteres.")
  .regex(/[A-Za-z]/, "Incluye al menos una letra.")
  .regex(/\d/, "Incluye al menos un número.");

const AUTH_ERRORS: Record<string, string> = {
  invalid_credentials: "Correo o contraseña incorrectos.",
  email_not_confirmed: "Todavía no confirmas tu correo. Revisa tu bandeja de entrada.",
  weak_password: "La contraseña es muy débil. Usa al menos 8 caracteres con letras y números.",
  user_already_exists: "Ya existe una cuenta con ese correo.",
  email_exists: "Ya existe una cuenta con ese correo.",
  over_email_send_rate_limit: "Enviamos demasiados correos seguidos. Espera unos minutos y vuelve a intentar.",
  over_request_rate_limit: "Demasiados intentos. Espera un momento y vuelve a intentar.",
  same_password: "La contraseña nueva debe ser distinta de la anterior.",
};

function authErrorMessage(error: { code?: string }): string {
  return (error.code && AUTH_ERRORS[error.code]) || "No pudimos completar la acción. Intenta de nuevo en un momento.";
}

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = { email: text(formData, "email") };
  const parsed = z
    .object({ email, password: z.string().min(1, "Escribe tu contraseña.") })
    .safeParse({ email: values.email, password: String(formData.get("password") ?? "") });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsFrom(parsed.error.issues), values };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { status: "error", message: authErrorMessage(error), values };

  redirect(safeNextPath(text(formData, "next")));
}

export async function signUp(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = { displayName: text(formData, "displayName"), email: text(formData, "email") };
  const parsed = z
    .object({
      displayName: z.string().min(2, "Usa al menos 2 caracteres.").max(40, "Máximo 40 caracteres."),
      email,
      password,
    })
    .safeParse({ ...values, password: String(formData.get("password") ?? "") });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsFrom(parsed.error.issues), values };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: { data: { display_name: parsed.data.displayName } },
  });
  if (error) return { status: "error", message: authErrorMessage(error), values };

  // Si el proyecto no exige confirmar el correo, la sesión ya está abierta.
  if (data.session) redirect("/panel/bienvenida");
  return {
    status: "success",
    message: `Te enviamos un correo a ${parsed.data.email}. Abre el enlace para activar tu cuenta.`,
  };
}

export async function requestPasswordReset(_prev: FormState, formData: FormData): Promise<FormState> {
  const values = { email: text(formData, "email") };
  const parsed = email.safeParse(values.email);
  if (!parsed.success) return { status: "error", fieldErrors: { email: parsed.error.issues[0]!.message }, values };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data);
  if (error?.code?.startsWith("over_")) return { status: "error", message: authErrorMessage(error), values };

  // El mismo mensaje exista o no la cuenta, para no revelar qué correos están registrados.
  return {
    status: "success",
    message: "Si hay una cuenta con ese correo, te llegará un enlace para elegir una contraseña nueva.",
  };
}

export async function updatePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = z
    .object({ password, confirm: z.string() })
    .refine((v) => v.password === v.confirm, { message: "Las contraseñas no coinciden.", path: ["confirm"] })
    .safeParse({ password: String(formData.get("password") ?? ""), confirm: String(formData.get("confirm") ?? "") });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrorsFrom(parsed.error.issues) };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { status: "error", message: authErrorMessage(error) };
  return { status: "success", message: "Listo: tu contraseña quedó actualizada." };
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

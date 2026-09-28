import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Entrar" };

const NOTICES: Record<string, string> = {
  enlace: "El enlace no es válido o ya venció. Pide uno nuevo.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const error = typeof params.error === "string" ? NOTICES[params.error] : undefined;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-ink">Entra a tu cuenta</h1>
        <p className="text-sm text-ink-2">Revisa el briefing del día y tus ideas.</p>
      </div>
      <LoginForm next={next} notice={error} />
      <p className="text-sm text-ink-3">
        ¿No tienes cuenta?{" "}
        <Link href="/registro" className="font-medium text-gold hover:text-gold-hover">
          Crea una
        </Link>
      </p>
    </div>
  );
}

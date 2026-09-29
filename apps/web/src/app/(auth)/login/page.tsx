import type { Metadata } from "next";
import Link from "next/link";
import { buttonStyles, cn } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Iniciar sesión" };

const NOTICES: Record<string, string> = {
  enlace: "El enlace no es válido o ya venció. Pide uno nuevo.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const error = typeof params.error === "string" ? NOTICES[params.error] : undefined;

  return (
    <div className="space-y-7">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-ink">Iniciar sesión</h1>
        <p className="text-sm text-ink-2">Revisa el briefing del día y cómo van tus operaciones.</p>
      </div>
      <LoginForm next={next} notice={error} />
      <div className="space-y-4">
        <div className="flex items-center gap-3 text-xs text-ink-3" aria-hidden>
          <span className="h-px flex-1 bg-rule" />
          ¿Eres nuevo?
          <span className="h-px flex-1 bg-rule" />
        </div>
        <Link href="/registro" className={cn(buttonStyles.secondary, "h-12 w-full text-base")}>
          Crear una cuenta gratis
        </Link>
      </div>
    </div>
  );
}

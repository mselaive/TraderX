import type { Metadata } from "next";
import Link from "next/link";
import { RecoverForm } from "./recover-form";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function RecoverPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-ink">Recupera tu contraseña</h1>
        <p className="text-sm text-ink-2">Te enviaremos un enlace para elegir una nueva.</p>
      </div>
      <RecoverForm />
      <p className="text-sm text-ink-3">
        <Link href="/login" className="font-medium text-gold hover:text-gold-hover">
          Volver a entrar
        </Link>
      </p>
    </div>
  );
}

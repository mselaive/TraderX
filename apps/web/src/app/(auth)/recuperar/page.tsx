import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "@/components/icons";
import { RecoverForm } from "./recover-form";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function RecoverPage() {
  return (
    <div className="space-y-7">
      <Link href="/login" className="inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ChevronLeft />
        Volver
      </Link>
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-ink">Recupera tu contraseña</h1>
        <p className="text-sm text-ink-2">Te enviaremos un enlace para elegir una nueva. Dura una hora.</p>
      </div>
      <RecoverForm />
    </div>
  );
}

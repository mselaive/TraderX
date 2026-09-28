import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "./signup-form";

export const metadata: Metadata = { title: "Crear cuenta" };

export default function SignUpPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-ink">Crea tu cuenta</h1>
        <p className="text-sm text-ink-2">Empiezas con 10.000 US$ simulados para practicar.</p>
      </div>
      <SignUpForm />
      <p className="text-sm text-ink-3">
        ¿Ya tienes cuenta?{" "}
        <Link href="/login" className="font-medium text-gold hover:text-gold-hover">
          Entra
        </Link>
      </p>
    </div>
  );
}

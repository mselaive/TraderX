import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "./signup-form";

export const metadata: Metadata = { title: "Crear cuenta" };

export default function SignUpPage() {
  return (
    <div className="space-y-7">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight text-ink">Crea tu cuenta</h1>
        <p className="text-sm text-ink-2">
          Empiezas con <span className="font-semibold text-gold">10.000 US$ simulados</span>. Sin tarjeta ni dinero real.
        </p>
      </div>
      <SignUpForm />
      <p className="text-center text-sm text-ink-3">
        ¿Ya tienes cuenta?{" "}
        <Link href="/login" className="font-medium text-gold hover:text-gold-hover">
          Iniciar sesión
        </Link>
      </p>
    </div>
  );
}

import type { Metadata } from "next";
import { PageHeader, Panel } from "@/components/ui";
import { PasswordForm } from "./password-form";

export const metadata: Metadata = { title: "Nueva contraseña" };

export default function NewPasswordPage() {
  return (
    <div className="max-w-md space-y-6">
      <PageHeader title="Elige una contraseña nueva" description="Al menos 8 caracteres, con letras y números." />
      <Panel className="p-6">
        <PasswordForm />
      </Panel>
    </div>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PreferencesForm } from "@/components/preferences-form";
import { PageHeader, Panel } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccount } from "@/lib/data";
import { toPreferencesValues } from "@/lib/preferences";

export const metadata: Metadata = { title: "Bienvenida" };

export default async function WelcomePage() {
  const user = await requireUser();
  const { displayName, prefs } = await getAccount(user.id);
  if (prefs.onboarded_at) redirect("/panel");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cuéntanos cómo operas"
        description="Con esto elegimos qué ideas mostrarte y cuáles marcar con advertencia. Puedes cambiarlo cuando quieras."
      />
      <Panel>
        <PreferencesForm initial={toPreferencesValues(displayName, prefs)} onboarding />
      </Panel>
    </div>
  );
}

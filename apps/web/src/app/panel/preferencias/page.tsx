import type { Metadata } from "next";
import { PreferencesForm } from "@/components/preferences-form";
import { PageHeader, Panel } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccount } from "@/lib/data";
import { toPreferencesValues } from "@/lib/preferences";

export const metadata: Metadata = { title: "Preferencias" };

export default async function PreferencesPage() {
  const user = await requireUser();
  const { displayName, prefs } = await getAccount(user.id);

  return (
    <div className="space-y-6">
      <PageHeader title="Preferencias" description="Tus ideales de trading: definen el modo de tus ideas y tu límite de riesgo." />
      <Panel>
        <PreferencesForm initial={toPreferencesValues(displayName, prefs)} />
      </Panel>
    </div>
  );
}

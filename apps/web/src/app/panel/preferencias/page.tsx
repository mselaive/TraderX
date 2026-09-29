import { parseProtections } from "@tradex/core";
import type { Metadata } from "next";
import Link from "next/link";
import { PreferencesForm } from "@/components/preferences-form";
import { PageHeader, Panel, PanelHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccount } from "@/lib/data";
import { toPreferencesValues } from "@/lib/preferences";
import { protectionsOverview } from "@/lib/protections-effect";
import { getStrategyReport } from "@/lib/strategies";
import { ProtectionsSettings } from "./protections-settings";
import { TelegramSettings } from "./telegram-settings";

export const metadata: Metadata = { title: "Preferencias" };

export default async function PreferencesPage() {
  const user = await requireUser();
  const [{ displayName, prefs }, report] = await Promise.all([getAccount(user.id), getStrategyReport()]);
  // ¿Sirven los frenos? Lo que dijo la prueba de las estrategias con los valores por defecto.
  const brakesEvidence = report ? protectionsOverview(report.summaries) : null;
  const botUsername = process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "") || null;

  return (
    <div className="space-y-6">
      <PageHeader title="Preferencias" description="Tus ideales de trading: definen el modo de tus ideas y tu límite de riesgo." />
      <Panel>
        <PreferencesForm initial={toPreferencesValues(displayName, prefs)} />
      </Panel>
      <Panel id="frenos" className="scroll-mt-32">
        <PanelHeader
          title="Frenos de seguridad"
          description="Pausas automáticas después de una mala racha, para parar a tiempo y no operar con rabia."
        />
        <div className="space-y-5 p-5">
          <ProtectionsSettings settings={parseProtections(prefs.protections)} />
          {brakesEvidence && (
            <p className="rounded-lg border-l-2 border-rule-strong bg-inset px-4 py-3 text-sm text-ink-2">
              {brakesEvidence} Son para cuidar la cabeza, no una forma de ganar más.{" "}
              <Link href="/panel/estrategias" className="text-ink underline underline-offset-2">
                Ver cada estrategia
              </Link>
            </p>
          )}
        </div>
      </Panel>
      <Panel id="telegram" className="scroll-mt-32">
        <PanelHeader title="Avisos por Telegram" description="Recibe el briefing y tus operaciones en el celular, con gráficos." />
        <div className="p-5">
          <TelegramSettings
            botUsername={botUsername}
            status={{
              connected: prefs.telegram_chat_id !== null,
              username: prefs.telegram_username,
              briefing: prefs.telegram_briefing,
              alerts: prefs.telegram_alerts,
              signals: prefs.telegram_signals,
              weekly: prefs.telegram_weekly,
              briefingHour: prefs.briefing_hour,
            }}
          />
        </div>
      </Panel>
    </div>
  );
}

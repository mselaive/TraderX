import type { RiskLevel } from "@tradex/core";
import type { ReactNode } from "react";
import { Disclaimer, Logo, RiskMeter } from "@/components/ui";

const POINTS: Array<{ level: RiskLevel; text: string }> = [
  { level: "conservadora", text: "Cada día, a tu hora, un briefing con lo que pasó en el mercado y las ideas de hoy." },
  { level: "riesgosa", text: "Cada idea trae su semáforo, calculado con reglas fijas: igual para ti y para tus amigos." },
  { level: "peligrosa", text: "Antes de operar, simula el apalancamiento y mira a cuántos días normales estás de la liquidación." },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid flex-1 lg:grid-cols-2">
      <aside className="hidden flex-col justify-between border-r border-rule bg-panel p-10 lg:flex">
        <Logo />
        <div className="max-w-md space-y-8">
          <p className="text-3xl font-semibold text-ink">Opera con ideas claras y el riesgo a la vista.</p>
          <ul className="space-y-5">
            {POINTS.map((point) => (
              <li key={point.level} className="flex items-start gap-4 text-sm text-ink-2">
                <RiskMeter level={point.level} showLabel={false} className="mt-1.5 shrink-0" />
                <span>{point.text}</span>
              </li>
            ))}
          </ul>
        </div>
        <Disclaimer />
      </aside>
      <main className="flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-sm space-y-8">
          <div className="lg:hidden">
            <Logo />
          </div>
          {children}
          <Disclaimer className="lg:hidden" />
        </div>
      </main>
    </div>
  );
}

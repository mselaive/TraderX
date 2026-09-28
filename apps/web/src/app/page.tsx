import type { Direction, RiskLevel } from "@tradex/core";
import Link from "next/link";
import { RiskRuler } from "@/components/risk-ruler";
import { DirectionTag, Disclaimer, Logo, Panel, RiskMeter, buttonStyles } from "@/components/ui";
import { getSessionUser } from "@/lib/auth";

// Ideas de ejemplo para mostrar el producto (no son datos reales).
const SAMPLE_IDEAS: Array<{ base: string; direction: Direction; leverage: number; entry: string; level: RiskLevel; score: number }> = [
  { base: "BTC", direction: "long", leverage: 3, entry: "84.000", level: "conservadora", score: 22 },
  { base: "SOL", direction: "long", leverage: 2, entry: "121,93", level: "moderada", score: 29 },
  { base: "PUMP", direction: "long", leverage: 1, entry: "0,005145", level: "riesgosa", score: 51 },
  { base: "ETH", direction: "short", leverage: 15, entry: "2.676,40", level: "peligrosa", score: 78 },
];

const STEPS = [
  {
    title: "Cuéntanos tus ideales",
    text: "Eliges si prefieres el análisis técnico, el fundamental o ambos, y hasta dónde quieres arriesgar.",
  },
  {
    title: "Recibe el briefing",
    text: "A tu hora, la IA revisa el mercado cripto y lo que pasó ayer, y te propone las operaciones del día.",
  },
  {
    title: "Aprende y compite",
    text: "Tomas las ideas con dinero simulado y comparas resultados con tus amigos en una liga.",
  },
];

const LEVELS: Array<{ level: RiskLevel; text: string; example: string }> = [
  { level: "conservadora", text: "Poco apalancamiento, monedas líquidas y buena relación riesgo/beneficio.", example: "BTC long a 3x" },
  { level: "moderada", text: "Más volatilidad o apalancamiento, todavía con margen de error.", example: "SOL long a 2x" },
  { level: "riesgosa", text: "Movimientos fuertes: un par de días malos duelen de verdad.", example: "Una moneda que se mueve 9% al día" },
  { level: "peligrosa", text: "Un día normal en contra puede liquidarte. Sirve para aprender por qué no conviene.", example: "BTC long a 20x" },
];

export default async function HomePage() {
  const user = await getSessionUser();

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-rule">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Logo />
          {user ? (
            <Link href="/panel" className={buttonStyles.primary}>
              Ir a mi panel
            </Link>
          ) : (
            <nav className="flex items-center gap-2" aria-label="Cuenta">
              <Link href="/login" className={buttonStyles.ghost}>
                Entrar
              </Link>
              <Link href="/registro" className={buttonStyles.primary}>
                Crear cuenta
              </Link>
            </nav>
          )}
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:py-24">
          <div className="space-y-6">
            <h1 className="text-4xl font-semibold text-ink sm:text-5xl">Aprende a operar cripto sin arriesgar dinero real</h1>
            <p className="max-w-xl text-base text-ink-2">
              Cada día la IA analiza el mercado y te propone ideas de operaciones. El sistema clasifica cada una de
              conservadora a peligrosa, y tú decides cuáles tomar con tu portafolio simulado.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href={user ? "/panel" : "/registro"} className={buttonStyles.primary}>
                {user ? "Ver el briefing de hoy" : "Crear cuenta gratis"}
              </Link>
              {!user && (
                <Link href="/login" className={buttonStyles.secondary}>
                  Ya tengo cuenta
                </Link>
              )}
            </div>
          </div>

          <Panel className="overflow-hidden" aria-label="Ejemplo del briefing del día">
            <div className="flex items-center justify-between border-b border-rule px-4 py-3">
              <p className="text-sm font-semibold text-ink">Ideas de hoy</p>
              <p className="text-xs text-ink-3">Ejemplo</p>
            </div>
            <ul>
              {SAMPLE_IDEAS.map((idea) => (
                <li key={idea.base} className="flex items-center justify-between gap-4 border-b border-rule px-4 py-3 last:border-b-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-semibold text-ink">{idea.base}</span>
                    <span className="text-xs text-ink-3">/USDT</span>
                    <DirectionTag direction={idea.direction} />
                    <span className="text-xs text-ink-2 tabular-nums">{idea.leverage}x</span>
                  </div>
                  <span className="hidden text-sm text-ink tabular-nums sm:block">{idea.entry}</span>
                  <RiskMeter level={idea.level} score={idea.score} />
                </li>
              ))}
            </ul>
            <div className="border-t border-rule bg-inset/50 px-4 pt-3 pb-2">
              <p className="text-xs font-medium text-ink-2">Regla de riesgo de BTC a 3x, en días normales</p>
              <RiskRuler direction="long" entry={84000} stop={80598} target={90804} liquidationPrice={56225} atrPct={2.7} />
            </div>
          </Panel>
        </section>

        <section className="border-y border-rule bg-panel">
          <div className="mx-auto max-w-6xl px-4 py-16">
            <h2 className="text-2xl font-semibold text-ink">Cómo funciona</h2>
            <ol className="mt-8 grid gap-8 md:grid-cols-3">
              {STEPS.map((step, i) => (
                <li key={step.title} className="space-y-2">
                  <span className="flex size-8 items-center justify-center rounded border border-gold/40 text-sm font-semibold text-gold tabular-nums">
                    {i + 1}
                  </span>
                  <h3 className="text-base font-semibold text-ink">{step.title}</h3>
                  <p className="text-sm text-ink-2">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 py-16">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl font-semibold text-ink">Cada idea viene con su semáforo</h2>
            <p className="text-sm text-ink-2">
              El riesgo lo calcula el sistema con reglas fijas, no la IA: así es igual para todos y se puede comparar.
            </p>
          </div>
          <Panel className="mt-8 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="border-b border-rule text-left text-xs text-ink-3">
                <tr>
                  <th scope="col" className="px-4 py-2 font-normal">Nivel</th>
                  <th scope="col" className="px-4 py-2 font-normal">Qué significa</th>
                  <th scope="col" className="hidden px-4 py-2 font-normal md:table-cell">Por ejemplo</th>
                </tr>
              </thead>
              <tbody>
                {LEVELS.map((row) => (
                  <tr key={row.level} className="border-b border-rule last:border-b-0">
                    <td className="px-4 py-4 whitespace-nowrap">
                      <RiskMeter level={row.level} />
                    </td>
                    <td className="px-4 py-4 text-ink-2">{row.text}</td>
                    <td className="hidden px-4 py-4 text-ink-3 md:table-cell">{row.example}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </section>

        <section className="border-t border-rule">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-12 md:flex-row md:items-center">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold text-ink">Arma una liga con tus amigos</h2>
              <p className="text-sm text-ink-2">Mismo capital para todos, mismas ideas y un ranking para ver quién opera mejor.</p>
            </div>
            <Link href={user ? "/panel/ligas" : "/registro"} className={buttonStyles.primary}>
              {user ? "Ir a mis ligas" : "Crear cuenta gratis"}
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto max-w-6xl px-4 py-6">
          <Disclaimer />
        </div>
      </footer>
    </div>
  );
}

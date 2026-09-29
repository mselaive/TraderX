import { cn } from "@/components/ui";

// Las palabras que usa Tradex, en simple: para el grupo de amigos que está aprendiendo.

const TERMS: Array<{ term: string; meaning: string }> = [
  { term: "Long y Short", meaning: "Long gana si el precio sube; Short gana si baja." },
  {
    term: "Apalancamiento",
    meaning: "Multiplica lo que pones: con 5x, un 1 % en contra te cuesta 5 % del margen. Multiplica las ganancias y también las pérdidas.",
  },
  { term: "Liquidación", meaning: "El precio en que el exchange cierra tu posición y pierdes todo el margen. Con más apalancamiento, llega antes." },
  {
    term: "Día normal (ATR)",
    meaning: "Cuánto se mueve una moneda en un día típico. Los stops y objetivos se miden en días normales para que sirvan igual en BTC que en una moneda chica.",
  },
  { term: "R", meaning: "Lo que arriesga una operación hasta el stop. Ganar 2R es ganar el doble de lo que arriesgaste." },
  { term: "Stop y objetivo", meaning: "El precio en que se cierra para cortar la pérdida (stop) o para tomar la ganancia (objetivo)." },
  { term: "Stop móvil", meaning: "Un stop que sigue al precio cuando la operación va ganando: deja correr la ganancia y protege lo ganado." },
  {
    term: "Objetivo que se acerca",
    meaning: "Pedir menos ganancia mientras pasa el tiempo, hasta cerrar sin pérdida. Sirve en algunas estrategias y en otras recorta las mejores operaciones.",
  },
  { term: "Acierto", meaning: "Qué parte de las operaciones terminó ganando. Una estrategia puede acertar poco y ganar, si gana más de lo que pierde." },
  { term: "Factor de ganancia", meaning: "Lo que sumaron las ganadoras dividido por lo que sumaron las perdedoras. Sobre 1 gana; sobre 1,25 gana con margen." },
  { term: "Peor racha", meaning: "Cuántas pérdidas seguidas tuvo como máximo. Saberlo antes ayuda a no abandonar una estrategia en su mal momento." },
  { term: "Peor caída", meaning: "Lo más que bajó el portafolio desde un máximo. Mide cuánto hay que aguantar para ganar." },
  {
    term: "Sensibilidad",
    meaning: "Probar la estrategia con el stop y el objetivo un poco distintos. Si sólo gana con sus números exactos, probablemente quedó ajustada al pasado.",
  },
  { term: "Funding", meaning: "Lo que se pagan cada 8 horas los long y los short en los futuros perpetuos. Si es positivo, los long pagan." },
  { term: "Open interest", meaning: "El dinero apostado en futuros. Si sube mucho en poco tiempo, hay mucha gente apalancada y los movimientos bruscos son más probables." },
];

export function Glossary({ className }: { className?: string }) {
  return (
    <details className={cn("group rounded-xl border border-rule bg-panel", className)}>
      <summary className="cursor-pointer list-none px-5 py-4 text-sm font-semibold text-ink hover:text-gold">
        Glosario: las palabras que usamos
        <span className="ml-2 text-xs font-normal text-ink-3 group-open:hidden">Ábrelo para ver qué significa cada una</span>
      </summary>
      <dl className="grid gap-x-8 gap-y-3 border-t border-rule px-5 py-4 text-sm md:grid-cols-2">
        {TERMS.map((t) => (
          <div key={t.term} className="space-y-0.5">
            <dt className="font-medium text-ink">{t.term}</dt>
            <dd className="text-ink-2">{t.meaning}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

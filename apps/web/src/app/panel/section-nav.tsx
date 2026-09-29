const SECTIONS = [
  { id: "resumen", label: "Resumen" },
  { id: "noticias", label: "Noticias" },
  { id: "mercado", label: "Mercado" },
  { id: "balance", label: "Tu balance" },
  { id: "decisiones", label: "Decisiones" },
];

/** Atajos a las secciones del panel. En pantallas grandes quedan fijos bajo la barra superior. */
export function SectionNav() {
  return (
    <nav
      aria-label="Secciones del panel"
      className="z-[5] -mx-4 border-b border-rule bg-board/95 px-4 backdrop-blur sm:sticky sm:top-14"
    >
      <ul className="flex gap-1 overflow-x-auto py-2 [scrollbar-width:none]">
        {SECTIONS.map((section) => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              className="flex h-8 items-center rounded-full border border-rule px-3 text-xs font-medium whitespace-nowrap text-ink-2 transition-colors duration-150 hover:border-rule-strong hover:text-ink"
            >
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/components/ui";

const LINKS = [
  { href: "/panel", label: "Briefing" },
  { href: "/panel/operaciones", label: "Operaciones" },
  { href: "/panel/estrategias", label: "Estrategias" },
  { href: "/panel/patrones", label: "Patrones" },
  { href: "/panel/noticias", label: "Noticias" },
  { href: "/panel/ligas", label: "Ligas" },
  { href: "/panel/preferencias", label: "Preferencias" },
];

export function PanelNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Secciones" className="flex h-full items-stretch gap-1 overflow-x-auto [scrollbar-width:none]">
      {LINKS.map((link) => {
        const active = link.href === "/panel" ? pathname === "/panel" : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors duration-150",
              active ? "border-gold text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

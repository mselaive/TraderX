import Link from "next/link";
import { ChevronDown } from "@/components/icons";
import { HeadlineCard } from "@/components/news";
import { Panel, SectionHeading } from "@/components/ui";
import type { CoinQuote, Headline } from "@/lib/data";

const SHOWN = 3;

export function NewsSection({ headlines, coins }: { headlines: Headline[]; coins: Map<string, CoinQuote> }) {
  return (
    <section id="noticias" aria-labelledby="noticias-titulo" className="scroll-mt-32 space-y-4">
      <SectionHeading
        id="noticias-titulo"
        title="Noticias importantes"
        description="Las que más pueden mover el precio hoy, y por qué importan."
        action={
          <Link href="/panel/noticias" className="inline-flex items-center gap-1 text-sm font-medium text-gold hover:text-gold-hover">
            Ver todas las noticias
            <ChevronDown className="size-4 -rotate-90" />
          </Link>
        }
      />
      {headlines.length === 0 ? (
        <Panel className="p-5 text-sm text-ink-2">Hoy no hay noticias destacadas.</Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {headlines.slice(0, SHOWN).map((headline) => (
            <HeadlineCard key={headline.url || headline.title} headline={headline} coins={coins} />
          ))}
        </div>
      )}
    </section>
  );
}

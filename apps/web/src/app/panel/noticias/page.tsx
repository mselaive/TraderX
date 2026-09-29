import type { Metadata } from "next";
import { HeadlineCard, coinsMentioned } from "@/components/news";
import { PageHeader, Panel, SectionHeading } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccount, getMarketOverview, getRequestTime, newsKey } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { NewsList } from "./news-list";

export const metadata: Metadata = { title: "Noticias" };

export default async function NewsPage() {
  const user = await requireUser();
  const { prefs } = await getAccount(user.id);
  const market = await getMarketOverview();

  if (!market) {
    return (
      <div className="space-y-6">
        <PageHeader title="Noticias" />
        <Panel className="p-6 text-sm text-ink-2">Las noticias aparecen con el primer briefing del día.</Panel>
      </div>
    );
  }

  const coins = [...market.universe];
  const bySymbolBase = new Map(coins.map((c) => [c.baseAsset, c]));
  const [featured, ...rest] = market.headlines;
  const highlighted = new Set(market.headlines.map((h) => newsKey(h.url)));
  const now = getRequestTime();
  const items = market.articles
    .filter((a) => !highlighted.has(newsKey(a.url)))
    .map((article) => ({ article, mentioned: coinsMentioned(`${article.title} ${article.summary}`, coins) }));

  return (
    <div className="space-y-12">
      <PageHeader
        title="Noticias"
        description={`Lo que está moviendo al mercado, elegido y explicado. Actualizado el ${formatDateTime(market.takenAt, prefs.timezone)}.`}
      />

      {featured && (
        <section aria-labelledby="destacadas-titulo" className="space-y-4">
          <SectionHeading
            id="destacadas-titulo"
            title="Lo más importante hoy"
            description="Ordenadas de mayor a menor impacto, con lo que pasó y por qué importa."
          />
          <HeadlineCard headline={featured} coins={bySymbolBase} featured />
          {rest.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2">
              {rest.map((headline) => (
                <HeadlineCard key={headline.url || headline.title} headline={headline} coins={bySymbolBase} />
              ))}
            </div>
          )}
        </section>
      )}

      {items.length > 0 && (
        <section aria-labelledby="todas-titulo" className="space-y-4">
          <SectionHeading
            id="todas-titulo"
            title="Todas las noticias"
            description="Las últimas 36 horas de CoinDesk, Cointelegraph, Decrypt y The Block."
          />
          <NewsList items={items} now={now} />
        </section>
      )}
    </div>
  );
}

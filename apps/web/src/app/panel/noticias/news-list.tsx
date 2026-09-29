"use client";

import { useMemo, useState } from "react";
import { CoinIcon } from "@/components/coin-icon";
import { ArticleRow } from "@/components/news";
import { cn } from "@/components/ui";
import type { CoinQuote, NewsArticle } from "@/lib/data";

export interface ListedArticle {
  article: NewsArticle;
  mentioned: CoinQuote[];
}

/** Todas las noticias, con filtros por moneda. */
export function NewsList({ items, now }: { items: ListedArticle[]; now: number }) {
  const [coin, setCoin] = useState<string | null>(null);

  // Las monedas más mencionadas, para los filtros.
  const filters = useMemo(() => {
    const counts = new Map<string, { coin: CoinQuote; count: number }>();
    for (const { mentioned } of items) {
      for (const c of mentioned) counts.set(c.baseAsset, { coin: c, count: (counts.get(c.baseAsset)?.count ?? 0) + 1 });
    }
    return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 8);
  }, [items]);

  const shown = coin ? items.filter((i) => i.mentioned.some((c) => c.baseAsset === coin)) : items;

  return (
    <div className="space-y-4">
      {filters.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="Filtrar por moneda">
          <button
            type="button"
            onClick={() => setCoin(null)}
            aria-pressed={coin === null}
            className={cn(
              "h-8 shrink-0 rounded-full border px-3 text-xs font-medium transition-colors duration-150",
              coin === null ? "border-gold/60 bg-gold/10 text-gold" : "border-rule text-ink-2 hover:border-rule-strong hover:text-ink",
            )}
          >
            Todas ({items.length})
          </button>
          {filters.map(({ coin: c, count }) => (
            <button
              key={c.baseAsset}
              type="button"
              onClick={() => setCoin(c.baseAsset)}
              aria-pressed={coin === c.baseAsset}
              className={cn(
                "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-150",
                coin === c.baseAsset ? "border-gold/60 bg-gold/10 text-gold" : "border-rule text-ink-2 hover:border-rule-strong hover:text-ink",
              )}
            >
              <CoinIcon symbol={c.symbol} image={c.image} size={14} />
              {c.baseAsset} ({count})
            </button>
          ))}
        </div>
      )}
      <ul className="overflow-hidden rounded-xl border border-rule bg-panel">
        {shown.map((item) => (
          <ArticleRow key={item.article.url || item.article.title} article={item.article} mentioned={item.mentioned} now={now} />
        ))}
      </ul>
    </div>
  );
}

import { CoinIcon } from "@/components/coin-icon";
import { ExternalLink } from "@/components/icons";
import { NewsImage } from "@/components/news-image";
import { Change, cn } from "@/components/ui";
import type { CoinQuote, Headline, NewsArticle } from "@/lib/data";
import { timeAgo } from "@/lib/format";
import { CATEGORY_LABEL, IMPACT_LABEL, IMPACT_TEXT, SENTIMENT_LABEL } from "@/lib/labels";

const SENTIMENT_DOT = { positiva: "bg-bull", negativa: "bg-bear", neutral: "bg-ink-3" } as const;

export function safeUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Monedas que menciona un texto: por nombre ("Bitcoin") o por ticker de 3+ letras ("SOL"). */
export function coinsMentioned(text: string, coins: readonly CoinQuote[], max = 4): CoinQuote[] {
  const found: CoinQuote[] = [];
  for (const coin of coins) {
    const base = coin.baseAsset.replace(/^\d+/, "");
    const byName = coin.name && coin.name.length >= 3 && new RegExp(`\\b${escapeRegExp(coin.name)}\\b`, "i").test(text);
    const byTicker = base.length >= 3 && new RegExp(`(^|[^A-Za-z])\\$?${escapeRegExp(base)}([^A-Za-z]|$)`).test(text);
    if (byName || byTicker) found.push(coin);
    if (found.length >= max) break;
  }
  return found;
}

function CoinChip({ coin, base }: { coin?: CoinQuote; base: string }) {
  return (
    <li className="inline-flex items-center gap-1.5 rounded-md bg-raised px-2 py-1 text-xs">
      <CoinIcon symbol={`${base}USDT`} image={coin?.image} size={16} />
      <span className="font-semibold text-ink">{base}</span>
      {coin && <Change value={coin.change24hPct} className="text-[11px]" />}
    </li>
  );
}

function ReadLink({ url, source }: { url: string; source: string }) {
  const href = safeUrl(url);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-gold hover:text-gold-hover"
    >
      Leer en {source}
      <ExternalLink className="size-3.5" />
      <span className="sr-only">(se abre en otra pestaña)</span>
    </a>
  );
}

/** Noticia destacada por el análisis: foto, impacto, tema, qué pasó y por qué importa. */
export function HeadlineCard({
  headline,
  coins,
  featured = false,
  className,
}: {
  headline: Headline;
  coins: Map<string, CoinQuote>;
  featured?: boolean;
  className?: string;
}) {
  return (
    <article
      className={cn(
        "reveal group flex overflow-hidden rounded-xl border border-rule bg-panel transition-[border-color,translate] duration-200 hover:-translate-y-0.5 hover:border-rule-strong",
        featured ? "flex-col lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]" : "flex-col",
        className,
      )}
    >
      <NewsImage
        src={headline.image}
        source={headline.source}
        sizes={featured ? "(min-width: 1024px) 560px, 100vw" : "(min-width: 768px) 50vw, 100vw"}
        className={featured ? "aspect-[16/9] lg:aspect-auto lg:min-h-80" : "aspect-[16/9]"}
      />
      <div className={cn("flex flex-1 flex-col gap-3", featured ? "p-6" : "p-4")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink-2">
            <span className={cn("size-1.5 rounded-full", SENTIMENT_DOT[headline.sentiment])} aria-hidden />
            {SENTIMENT_LABEL[headline.sentiment]}
          </span>
          {headline.impact && <span className={cn("font-medium", IMPACT_TEXT[headline.impact])}>{IMPACT_LABEL[headline.impact]}</span>}
          {headline.category && <span className="rounded-sm bg-raised px-1.5 py-0.5 text-ink-2">{CATEGORY_LABEL[headline.category]}</span>}
          <span className="text-ink-3">
            {headline.source}
            {headline.publishedAt && ` · ${timeAgo(headline.publishedAt)}`}
          </span>
        </div>
        <h3 className={cn("leading-snug font-semibold text-ink", featured ? "text-xl sm:text-2xl" : "text-base")}>{headline.title}</h3>
        {headline.summary && <p className="text-sm text-ink-2">{headline.summary}</p>}
        <p className={cn("rounded-lg bg-inset px-3 py-2 text-sm text-ink-2", !featured && "text-[13px]")}>
          <span className="font-medium text-gold">Por qué importa: </span>
          {headline.why}
        </p>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
          <ul className="flex flex-wrap gap-1.5" aria-label="Monedas afectadas">
            {headline.symbols.length === 0 ? (
              <li className="text-xs text-ink-3">Todo el mercado</li>
            ) : (
              headline.symbols.slice(0, 4).map((base) => <CoinChip key={base} base={base} coin={coins.get(base)} />)
            )}
          </ul>
          <ReadLink url={headline.url} source={headline.source} />
        </div>
      </div>
    </article>
  );
}

/** Noticia del feed, en una fila: portada chica, titular, medio, hora y monedas que menciona. */
export function ArticleRow({ article, mentioned, now }: { article: NewsArticle; mentioned: CoinQuote[]; now: number }) {
  const href = safeUrl(article.url);
  const content = (
    <>
      <NewsImage src={article.image} source={article.source} sizes="120px" className="aspect-[4/3] w-24 shrink-0 rounded-lg sm:w-32" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-xs text-ink-3">
          {article.source} · {timeAgo(article.publishedAt, now)}
        </p>
        <p className="line-clamp-2 text-[15px] leading-snug font-medium text-ink group-hover:text-gold">{article.title}</p>
        {article.summary && <p className="line-clamp-1 hidden text-sm text-ink-3 sm:block">{article.summary}</p>}
        {mentioned.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pt-0.5" aria-label="Monedas mencionadas">
            {mentioned.map((coin) => (
              <CoinChip key={coin.symbol} base={coin.baseAsset} coin={coin} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
  return (
    <li className="border-b border-rule last:border-b-0">
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="group flex gap-4 px-4 py-4 transition-colors duration-150 hover:bg-raised/40">
          {content}
          <span className="sr-only">(se abre en otra pestaña)</span>
        </a>
      ) : (
        <div className="flex gap-4 px-4 py-4">{content}</div>
      )}
    </li>
  );
}

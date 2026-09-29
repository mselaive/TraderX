import { CoinIcon } from "@/components/coin-icon";
import { Change } from "@/components/ui";
import { getMarketStrip } from "@/lib/data";
import { formatNumber, formatPrice } from "@/lib/format";

/** Cinta de precios bajo la barra superior, como en un exchange. */
export async function MarketTicker({ timeZone }: { timeZone: string }) {
  const strip = await getMarketStrip();
  if (!strip) return null;
  const time = new Intl.DateTimeFormat("es", { timeStyle: "short", timeZone }).format(new Date(strip.takenAt));

  return (
    <div className="border-b border-rule bg-board">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-4">
        <ul className="flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:none]" aria-label="Precios de la última foto del mercado">
          {strip.tickers.map((t) => (
            <li key={t.symbol} className="flex shrink-0 items-center gap-2 border-r border-rule py-2 pr-4 pl-4 first:pl-0 text-xs">
              <CoinIcon symbol={t.symbol} image={t.image} size={16} />
              <span className="font-semibold text-ink">{t.baseAsset}</span>
              <span className="text-ink-2 tabular-nums">{formatPrice(t.lastPrice)}</span>
              <Change value={t.change24hPct} />
            </li>
          ))}
        </ul>
        <dl className="hidden shrink-0 items-baseline gap-4 py-2 text-xs lg:flex">
          {strip.fearGreed && (
            <div className="flex gap-1.5">
              <dt className="text-ink-3">Fear &amp; Greed</dt>
              <dd className="font-medium text-ink tabular-nums">{strip.fearGreed.value}</dd>
            </div>
          )}
          {strip.global && (
            <div className="flex gap-1.5">
              <dt className="text-ink-3">Dominancia BTC</dt>
              <dd className="font-medium text-ink tabular-nums">{formatNumber(strip.global.btcDominancePct)}%</dd>
            </div>
          )}
          <div className="flex gap-1.5">
            <dt className="text-ink-3">Corte</dt>
            <dd className="font-medium text-ink tabular-nums">{time}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

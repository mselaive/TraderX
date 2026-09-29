import { CoinIcon } from "@/components/coin-icon";
import { Sparkline } from "@/components/sparkline";
import { Change } from "@/components/ui";
import type { CoinQuote } from "@/lib/data";
import { formatPrice } from "@/lib/format";

function Item({ coin }: { coin: CoinQuote }) {
  return (
    <li className="flex shrink-0 items-center gap-3 border-r border-rule px-6 py-4">
      <CoinIcon symbol={coin.symbol} image={coin.image} size={28} />
      <div className="space-y-0.5">
        <p className="flex items-baseline gap-2 text-sm">
          <span className="font-semibold text-ink">{coin.baseAsset}</span>
          <Change value={coin.change24hPct} className="text-xs font-medium" />
        </p>
        <p className="text-xs text-ink-2 tabular-nums">{formatPrice(coin.lastPrice)} US$</p>
      </div>
      <Sparkline values={coin.spark24h.length > 1 ? coin.spark24h : coin.closes30} change={coin.change24hPct} width={72} height={26} />
    </li>
  );
}

/** Cinta de precios que se desliza sola (se detiene al pasar el mouse). */
export function PriceMarquee({ coins }: { coins: CoinQuote[] }) {
  if (coins.length === 0) return null;
  return (
    <section aria-label="Precios de las criptomonedas más transadas" className="border-y border-rule bg-panel/60">
      <div className="overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_6%,black_94%,transparent)]">
        <div className="animate-marquee flex w-max">
          <ul className="flex">
            {coins.map((coin) => (
              <Item key={coin.symbol} coin={coin} />
            ))}
          </ul>
          {/* Copia idéntica para que la cinta dé la vuelta sin saltos. */}
          <ul className="flex" aria-hidden>
            {coins.map((coin) => (
              <Item key={coin.symbol} coin={coin} />
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

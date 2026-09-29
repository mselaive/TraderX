import type { EconomicEvent } from "@tradex/core";
import { EconomicAgenda } from "@/components/economic-agenda";
import { CoinIcon } from "@/components/coin-icon";
import { Sparkline } from "@/components/sparkline";
import { Change, Panel, PanelHeader, SectionHeading, cn } from "@/components/ui";
import type { AnalyzedCoin, CoinQuote, TraditionalMarket } from "@/lib/data";
import { formatNumber, formatPrice } from "@/lib/format";

const MOVERS = 5;

function TraditionalTile({ market, timeZone }: { market: TraditionalMarket; timeZone: string }) {
  const asOf = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone }).format(
    new Date(market.asOf),
  );
  const value = formatPrice(market.price);
  return (
    <Panel className="reveal flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-ink">{market.name}</p>
        <Change value={market.changePct} className="text-xs font-medium" />
      </div>
      <p className="text-xl font-semibold text-ink">{market.key === "oro" ? `${value} US$` : value}</p>
      <Sparkline
        values={market.intraday?.length > 1 ? market.intraday : market.closes30}
        change={market.changePct}
        width={140}
        height={32}
        label={`Última sesión: ${market.changePct > 0 ? "+" : ""}${formatNumber(market.changePct, 2)}%`}
      />
      <p className="text-xs text-ink-3">Último precio: {asOf}</p>
    </Panel>
  );
}

function MoverRow({ coin }: { coin: CoinQuote }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-rule px-4 py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_88px_auto_4.5rem]">
      <div className="flex min-w-0 items-center gap-2.5">
        <CoinIcon symbol={coin.symbol} image={coin.image} size={24} />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{coin.baseAsset}</p>
          <p className="truncate text-xs text-ink-3">{coin.name ?? `${coin.baseAsset}/USDT`}</p>
        </div>
      </div>
      <Sparkline
        values={coin.spark24h?.length > 1 ? coin.spark24h : coin.closes30}
        change={coin.change24hPct}
        className="hidden sm:block"
        label={`Últimas 24 horas: ${coin.change24hPct > 0 ? "+" : ""}${formatNumber(coin.change24hPct, 2)}%`}
      />
      <span className="text-right text-sm text-ink tabular-nums">{formatPrice(coin.lastPrice)}</span>
      <Change value={coin.change24hPct} className="text-right text-sm font-medium" />
    </li>
  );
}

const fundingFormat = new Intl.NumberFormat("es", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

function fundingText(rate: number | null): string {
  if (rate === null) return "—";
  return `${rate > 0 ? "+" : ""}${fundingFormat.format(rate * 100)}%`;
}

export function MarketSection({
  universe,
  assets,
  traditional,
  calendar,
  now,
  timeZone,
}: {
  universe: CoinQuote[];
  assets: AnalyzedCoin[];
  traditional: TraditionalMarket[];
  /** La agenda económica de la semana (los datos de EE.UU. que mueven al cripto). */
  calendar: EconomicEvent[];
  now: number;
  timeZone: string;
}) {
  const byChange = [...universe].sort((a, b) => b.change24hPct - a.change24hPct);
  const gainers = byChange.slice(0, MOVERS);
  const losers = byChange.slice(-MOVERS).reverse();
  const flows = assets
    .filter((a) => a.derivatives.openInterestChange7dPct !== null)
    .sort((a, b) => b.derivatives.openInterestChange7dPct! - a.derivatives.openInterestChange7dPct!)
    .slice(0, MOVERS);

  return (
    <section id="mercado" aria-labelledby="mercado-titulo" className="scroll-mt-32 space-y-4">
      <SectionHeading
        id="mercado-titulo"
        title="Movimientos del mercado"
        description="Cómo les fue a la bolsa y a las criptomonedas, y hacia dónde está entrando el dinero."
      />

      {traditional.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-ink-2">Bolsa de EE.UU., oro y dólar</p>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {traditional.map((market) => (
              <TraditionalTile key={market.key} market={market} timeZone={timeZone} />
            ))}
          </div>
        </div>
      )}

      <EconomicAgenda events={calendar} now={now} timeZone={timeZone} />

      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="reveal overflow-hidden">
          <PanelHeader title="Las que más suben en 24 horas" description="Entre las 30 criptomonedas con más volumen." />
          <ul>
            {gainers.map((coin) => (
              <MoverRow key={coin.symbol} coin={coin} />
            ))}
          </ul>
        </Panel>
        <Panel className="reveal overflow-hidden">
          <PanelHeader title="Las que más bajan en 24 horas" description="Entre las 30 criptomonedas con más volumen." />
          <ul>
            {losers.map((coin) => (
              <MoverRow key={coin.symbol} coin={coin} />
            ))}
          </ul>
        </Panel>
      </div>

      {flows.length > 0 && (
        <Panel className="reveal overflow-hidden">
          <PanelHeader
            title="Dónde entra el dinero apalancado"
            description="Open interest: el dinero apostado en futuros. Si sube mucho, hay mucha gente apalancada y los movimientos bruscos se vuelven más probables."
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="text-left text-xs text-ink-3">
                <tr className="border-b border-rule">
                  <th scope="col" className="px-4 py-2 font-normal">Moneda</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Open interest en 7 días</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Cuentas long por cada short</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Funding cada 8 h</th>
                </tr>
              </thead>
              <tbody>
                {flows.map((coin) => {
                  const oi = coin.derivatives.openInterestChange7dPct!;
                  const ratio = coin.derivatives.longShortRatio;
                  return (
                    <tr key={coin.symbol} className="border-b border-rule last:border-b-0">
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-2.5">
                          <CoinIcon symbol={coin.symbol} image={coin.image} size={22} />
                          <span className="font-semibold text-ink">{coin.baseAsset}</span>
                          <Change value={coin.change24hPct} className="text-xs" />
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span className={cn("font-medium tabular-nums", oi > 0 ? "text-bull" : "text-bear")}>
                          {oi > 0 ? "+" : ""}
                          {formatNumber(oi, 1)}%
                        </span>
                      </td>
                      <td className={cn("px-4 py-2.5 text-right tabular-nums", ratio !== null && ratio >= 2 ? "text-risk-3" : "text-ink-2")}>
                        {ratio === null ? "—" : formatNumber(ratio, 2)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-ink-2 tabular-nums">{fundingText(coin.derivatives.fundingRate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-rule px-4 py-3 text-xs text-ink-3">
            Con 2 o más cuentas long por cada short (en naranjo), el mercado está cargado hacia un lado: si el precio baja, muchos cierran a la vez.
          </p>
        </Panel>
      )}
    </section>
  );
}

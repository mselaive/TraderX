import Image from "next/image";
import type { ReactNode } from "react";
import { CoinIcon } from "@/components/coin-icon";
import { Check } from "@/components/icons";
import { Sparkline } from "@/components/sparkline";
import { Change, DirectionBadge, Disclaimer, Logo, RiskMeter } from "@/components/ui";
import { getPublicMarket } from "@/lib/data";
import { formatPrice } from "@/lib/format";

const PHOTO = "https://images.unsplash.com/photo-1590283603385-17ffb3a7f29f?w=1600&q=80&auto=format&fit=crop";

const BENEFITS = [
  "10.000 US$ simulados para practicar, con precios reales de Binance",
  "Cada mañana: resumen, noticias y qué hacer con cada moneda",
  "El riesgo de cada operación, explicado antes de entrar",
  "Ligas con tus amigos y avisos por Telegram",
];

export default async function AuthLayout({ children }: { children: ReactNode }) {
  const market = await getPublicMarket();
  const quotes = market.slice(0, 3);

  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Panel de marca: foto, beneficios y precios reales. Sólo en pantallas grandes. */}
      <aside className="relative isolate hidden flex-col justify-between overflow-hidden border-r border-rule p-10 lg:flex xl:p-14">
        <Image src={PHOTO} alt="" fill loading="eager" sizes="50vw" className="-z-20 object-cover opacity-30" />
        <div
          className="absolute inset-0 -z-10 bg-[radial-gradient(40rem_24rem_at_20%_10%,rgb(245_184_46/0.16),transparent),linear-gradient(to_bottom,rgb(11_14_17/0.6),rgb(11_14_17/0.94))]"
          aria-hidden
        />
        <Logo />

        <div className="max-w-lg space-y-10">
          <div className="animate-fade-up space-y-5">
            <h2 className="text-4xl leading-tight font-bold tracking-tight text-ink xl:text-5xl">
              Practica trading con <span className="text-gold">precios reales</span> y dinero simulado
            </h2>
            <ul className="space-y-3">
              {BENEFITS.map((benefit) => (
                <li key={benefit} className="flex items-start gap-3 text-[15px] text-ink-2">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold">
                    <Check className="size-3.5" strokeWidth={2.5} />
                  </span>
                  {benefit}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative h-56" aria-hidden>
            <div className="animate-float absolute top-0 left-0 w-72 rounded-xl border border-rule-strong bg-panel/90 p-4 shadow-2xl backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <CoinIcon symbol="BTCUSDT" image={market.find((c) => c.baseAsset === "BTC")?.image} size={22} />
                  <span className="text-sm font-semibold text-ink">BTC</span>
                  <DirectionBadge direction="long" />
                  <span className="text-xs text-ink-2">2x</span>
                </span>
                <RiskMeter level="conservadora" showLabel={false} />
              </div>
              <p className="mt-3 text-xs text-ink-3">Operación de hoy</p>
              <p className="text-sm text-ink-2">Tendencia alcista y entradas récord a los ETF.</p>
            </div>
            {quotes.length > 0 && (
              <ul
                className="animate-float absolute right-0 bottom-0 w-64 divide-y divide-rule rounded-xl border border-rule-strong bg-panel/90 shadow-2xl backdrop-blur"
                style={{ animationDelay: "-3s" }}
              >
                {quotes.map((coin) => (
                  <li key={coin.symbol} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                    <span className="flex items-center gap-2">
                      <CoinIcon symbol={coin.symbol} image={coin.image} size={18} />
                      <span className="text-xs font-semibold text-ink">{coin.baseAsset}</span>
                    </span>
                    <Sparkline
                      values={coin.spark24h.length > 1 ? coin.spark24h : coin.closes30}
                      change={coin.change24hPct}
                      width={56}
                      height={18}
                    />
                    <span className="text-right">
                      <span className="block text-xs text-ink tabular-nums">{formatPrice(coin.lastPrice)}</span>
                      <Change value={coin.change24hPct} className="block text-[11px]" />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <Disclaimer />
      </aside>

      <main className="relative flex flex-col items-center justify-center px-4 py-10 sm:py-16">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(30rem_12rem_at_50%_0%,rgb(245_184_46/0.10),transparent)] lg:hidden"
          aria-hidden
        />
        <div className="relative w-full max-w-[26rem] space-y-8">
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="animate-fade-up rounded-2xl border border-rule bg-panel/70 p-6 shadow-[0_24px_60px_-30px_rgb(0_0_0/0.8)] sm:p-8">
            {children}
          </div>
          <Disclaimer className="text-center lg:hidden" />
        </div>
      </main>
    </div>
  );
}

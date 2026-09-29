import type { RiskLevel } from "@tradex/core";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { CoinIcon } from "@/components/coin-icon";
import { FearGreedGauge } from "@/components/fear-greed-gauge";
import { ChevronDown, Flask } from "@/components/icons";
import { RiskRuler } from "@/components/risk-ruler";
import { Sparkline } from "@/components/sparkline";
import { Change, Disclaimer, Logo, Panel, RiskMeter, VerdictBadge, buttonStyles, cn, type Verdict } from "@/components/ui";
import { YearBars } from "@/components/year-bars";
import { getSessionUser } from "@/lib/auth";
import { getPublicMarket } from "@/lib/data";
import { formatPrice } from "@/lib/format";
import { PhoneMockup } from "./_landing/phone-mockup";
import { PriceMarquee } from "./_landing/price-marquee";

// Fotos de Unsplash (licencia libre de Unsplash). Se piden ya achicadas y Next las optimiza.
const PHOTO = (id: string, width = 1600) => `https://images.unsplash.com/${id}?w=${width}&q=80&auto=format&fit=crop`;
const PHOTOS = {
  hero: PHOTO("photo-1611974789855-9c2a0a7236a3", 2000),
  screen: PHOTO("photo-1590283603385-17ffb3a7f29f", 1200),
  morning: PHOTO("photo-1563874162947-b140f5af5d43", 1200),
  couch: PHOTO("photo-1551612084-0fdf19cb8f72", 1200),
  friends: PHOTO("photo-1758272133641-e26014accac9", 1600),
};

const QUOTED = ["BTC", "ETH", "SOL"];

const STATS = [
  { value: 15, text: "monedas analizadas cada día" },
  { value: 3, text: "enfoques: técnico, fundamental y ambos" },
  { value: 4, text: "niveles de riesgo, de conservadora a peligrosa" },
];

const STEPS = [
  {
    photo: PHOTOS.screen,
    alt: "Pantalla con un gráfico de trading de Bitcoin",
    title: "Elige cómo operas",
    text: "Análisis técnico, fundamental o ambos, y hasta cuánto riesgo y apalancamiento aceptas.",
  },
  {
    photo: PHOTOS.morning,
    alt: "Un teléfono con una alarma a las 6:00 junto a una taza de café",
    title: "Recibe el briefing a tu hora",
    text: "En la web y en Telegram: qué pasó en el mercado, las noticias que importan y qué hacer con cada moneda.",
  },
  {
    photo: PHOTOS.couch,
    alt: "Dos amigos mirando un teléfono en un sillón",
    title: "Opera y compite",
    text: "Agregas las ideas a tus operaciones del día, el sistema las cierra solo en el stop o el objetivo, y compites con tus amigos.",
  },
];

const LEVELS: Array<{ level: RiskLevel; text: string; example: string }> = [
  { level: "conservadora", text: "Poco apalancamiento, monedas líquidas y buena relación riesgo/beneficio.", example: "BTC long a 2x" },
  { level: "moderada", text: "Más volatilidad o apalancamiento, todavía con margen de error.", example: "SOL long a 3x" },
  { level: "riesgosa", text: "Movimientos fuertes: un par de días malos duelen de verdad.", example: "Una moneda que se mueve 9% al día" },
  { level: "peligrosa", text: "Un día normal en contra puede liquidarte. Sirve para aprender por qué no conviene.", example: "BTC long a 20x" },
];

const VERDICTS: Array<{ base: string; verdicts: [Verdict, Verdict, Verdict] }> = [
  { base: "BTC", verdicts: ["long", "long", "long"] },
  { base: "DOGE", verdicts: ["esperar", "short", "esperar"] },
  { base: "QNT", verdicts: ["short", "short", "short"] },
];

const RANKING = [
  { name: "Cami", result: 12.4 },
  { name: "Matías", result: 8.1 },
  { name: "Nico", result: -2.3 },
  { name: "Fran", result: -5 },
];

const EQUITY_SAMPLE = [10000, 10040, 9980, 10110, 10090, 10230, 10180, 10320, 10290, 10410, 10482];

const FAQ = [
  {
    q: "¿Tradex usa dinero real?",
    a: "No. Todo es simulado: empiezas con 10.000 US$ ficticios y operas con precios reales de Binance. Sirve para aprender sin arriesgar tu plata.",
  },
  {
    q: "¿Qué significan Long y Short?",
    a: "Long es comprar esperando que el precio suba; Short es vender esperando que baje. En cada operación te decimos cuál conviene según el análisis técnico, el fundamental o ambos.",
  },
  {
    q: "¿Qué es el apalancamiento y por qué importa tanto?",
    a: "Multiplica tus ganancias y tus pérdidas. A 10x, un movimiento de 10% en contra te liquida. Por eso cada idea explica por qué usa ese apalancamiento y cuántos días normales de movimiento la separan de la liquidación.",
  },
  {
    q: "¿De dónde salen las ideas?",
    a: "De dos fuentes. Las técnicas, de cinco estrategias con reglas fijas probadas con 4 años de velas de Binance (sólo se usan las que ganaron en esa prueba, le ganan a entrar al azar y no dependen de una sola moneda). Las de noticias, del análisis diario de las monedas más interesantes. El riesgo siempre lo calcula el sistema con reglas fijas, no la IA.",
  },
  {
    q: "¿Qué es la prueba con el pasado?",
    a: "Recorre cada día de los últimos años como si fuera hoy, sin mirar el futuro, y anota qué habría pasado con cada señal: comisiones y funding incluidos. Además muestra cuánto habría ganado un portafolio de 10.000 US$ que la siguiera y si sigue ganando con el stop y el objetivo un poco distintos. Así sabes cuántas veces acierta una estrategia y qué tan larga puede ser una mala racha antes de arriesgar.",
  },
  {
    q: "¿Me avisa si una moneda llega a un precio?",
    a: "Sí. Crea una alerta de precio en Operaciones o en Telegram con /alerta SOL 125, y el bot te avisa apenas llegue (revisa cada minuto, contando las mechas). Desde una idea, un botón te avisa cuando el precio llegue a su zona de entrada.",
  },
  {
    q: "¿Cómo evito arriesgar de más?",
    a: "Con las reglas que usan los traders profesionales: el tamaño de cada operación puede salir de la regla del 1 % (si toca el stop pierdes el 1 % de tu portafolio), y la del 6 % te avisa si, sumando todo lo que tienes abierto en un portafolio, perderías más que eso si todo tocara el stop a la vez. Los frenos de seguridad pausan después de una racha de stops o de una caída grande.",
  },
  {
    q: "¿Puedo tomar ganancias por partes?",
    a: "Sí. Al abrir una operación puedes tomar la mitad en el objetivo 1 y dejar el resto hasta el objetivo 2, con el stop en tu entrada: esa mitad queda ganada aunque después el precio se devuelva. La prueba con el pasado muestra si a cada estrategia le conviene.",
  },
  {
    q: "¿Puedo copiar una operación en Binance?",
    a: "Cada operación trae los pasos para hacerla en Binance Futuros, con los precios exactos. Tradex no se conecta a tu cuenta ni opera por ti, y nada de esto es asesoría financiera.",
  },
];

function CountUp({ value }: { value: number }) {
  return (
    <>
      <span aria-hidden className="count-up" style={{ "--to": value } as CSSProperties} />
      <span className="sr-only">{value}</span>
    </>
  );
}

/** Título de sección al estilo de un exchange: grande, en negrita y sin rótulos encima. */
function SectionTitle({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="reveal flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl space-y-3">
        <h2 className="text-3xl leading-tight font-bold tracking-tight text-ink sm:text-[2.5rem]">{title}</h2>
        {text && <p className="text-base text-ink-2">{text}</p>}
      </div>
      {action}
    </div>
  );
}

function MoreLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-ink-2 transition-colors duration-150 hover:text-gold">
      {children}
      <ChevronDown className="size-4 -rotate-90" />
    </Link>
  );
}

export default async function HomePage() {
  const [user, market] = await Promise.all([getSessionUser(), getPublicMarket()]);
  const images = new Map(market.map((c) => [c.baseAsset, c.image]));
  const quotes = QUOTED.map((base) => market.find((c) => c.baseAsset === base)).filter((c) => c !== undefined);
  const cta = user ? { href: "/panel", label: "Ir a mi panel" } : { href: "/registro", label: "Crear cuenta gratis" };

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-20 border-b border-rule bg-board/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Logo />
          {user ? (
            <Link href="/panel" className={buttonStyles.primary}>
              Ir a mi panel
            </Link>
          ) : (
            <nav className="flex items-center gap-2" aria-label="Cuenta">
              <Link href="/login" className={buttonStyles.ghost}>
                Iniciar sesión
              </Link>
              <Link href="/registro" className={buttonStyles.primary}>
                Crear cuenta
              </Link>
            </nav>
          )}
        </div>
      </header>

      <main className="flex-1">
        {/* Portada: foto de velas de fondo, texto y el panel dentro de un teléfono. */}
        <section className="relative isolate overflow-hidden">
          <Image
            src={PHOTOS.hero}
            alt=""
            fill
            loading="eager"
            fetchPriority="high"
            sizes="100vw"
            className="-z-20 object-cover opacity-35"
          />
          <div
            className="absolute inset-0 -z-10 bg-[radial-gradient(60rem_30rem_at_75%_20%,rgb(245_184_46/0.14),transparent),linear-gradient(to_bottom,rgb(11_14_17/0.55),rgb(11_14_17/0.92)_70%,var(--color-board))]"
            aria-hidden
          />
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-4 pt-14 pb-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:pt-20 lg:pb-24">
            <div className="space-y-7">
              {quotes.length > 0 && (
                <ul className="animate-fade-up flex flex-wrap gap-x-6 gap-y-2" aria-label="Precios de Binance">
                  {quotes.map((coin) => (
                    <li key={coin.symbol} className="flex items-center gap-2 text-sm">
                      <CoinIcon symbol={coin.symbol} image={coin.image} size={18} />
                      <span className="font-semibold text-ink">{coin.baseAsset}</span>
                      <span className="text-ink-2 tabular-nums">{formatPrice(coin.lastPrice)}</span>
                      <Change value={coin.change24hPct} className="text-xs font-medium" />
                    </li>
                  ))}
                </ul>
              )}
              <h1 className="animate-fade-up text-4xl leading-[1.08] font-bold tracking-tight text-ink [animation-delay:80ms] sm:text-6xl">
                Aprende a operar cripto <span className="text-gold">sin arriesgar</span> dinero real
              </h1>
              <p className="animate-fade-up max-w-xl text-base text-ink-2 [animation-delay:160ms] sm:text-lg">
                Cada mañana recibes un resumen del mercado, las noticias que importan y qué hacer con cada moneda: Long, Short
                o esperar. Pruebas las ideas con 10.000 US$ simulados y compites con tus amigos.
              </p>
              <div className="animate-fade-up flex flex-wrap gap-3 [animation-delay:240ms]">
                <Link href={cta.href} className={cn(buttonStyles.primary, "h-12 px-6 text-base")}>
                  {cta.label}
                </Link>
                {!user && (
                  <Link href="/login" className={cn(buttonStyles.secondary, "h-12 px-6 text-base")}>
                    Ya tengo cuenta
                  </Link>
                )}
              </div>
              <dl className="animate-fade-up grid max-w-xl grid-cols-3 gap-4 border-t border-rule pt-6 [animation-delay:320ms]">
                {STATS.map((stat) => (
                  <div key={stat.text} className="flex flex-col gap-1">
                    <dt className="order-2 text-xs text-ink-3">{stat.text}</dt>
                    <dd className="text-3xl font-bold text-ink">
                      <CountUp value={stat.value} />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="relative">
              <div className="animate-float">
                <PhoneMockup images={images} />
              </div>
              <div
                className="animate-float absolute top-24 -left-2 hidden rounded-xl border border-rule-strong bg-panel/90 px-3.5 py-2.5 shadow-xl backdrop-blur sm:block lg:-left-8"
                style={{ animationDelay: "-2s" }}
                aria-hidden
              >
                <p className="text-[11px] text-ink-3">Liquidación a</p>
                <p className="text-sm font-semibold text-ink">12,3 días normales</p>
              </div>
              <div
                className="animate-float absolute right-0 bottom-28 hidden rounded-xl border border-bull/30 bg-panel/90 px-3.5 py-2.5 shadow-xl backdrop-blur sm:block lg:-right-4"
                style={{ animationDelay: "-4s" }}
                aria-hidden
              >
                <p className="text-[11px] text-ink-3">Relación riesgo/beneficio</p>
                <p className="text-sm font-semibold text-bull">1 : 2,33</p>
              </div>
            </div>
          </div>
        </section>

        <PriceMarquee coins={market} />

        {/* Cómo funciona, con fotos. */}
        <section className="mx-auto max-w-6xl space-y-10 px-4 py-20">
          <SectionTitle title="Tres pasos, cinco minutos al día" text="Sin instalar nada y sin conectar tu cuenta de Binance." />
          <ol className="grid gap-6 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li
                key={step.title}
                className="reveal group overflow-hidden rounded-xl border border-rule bg-panel transition-[border-color,translate] duration-300 hover:-translate-y-1 hover:border-rule-strong"
              >
                <div className="relative aspect-[16/10] overflow-hidden">
                  <Image
                    src={step.photo}
                    alt={step.alt}
                    fill
                    sizes="(min-width: 768px) 33vw, 100vw"
                    className="object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-linear-to-t from-panel via-panel/20 to-transparent" aria-hidden />
                  <span className="absolute bottom-3 left-4 flex size-9 items-center justify-center rounded-lg bg-gold text-sm font-bold text-gold-ink">
                    {i + 1}
                  </span>
                </div>
                <div className="space-y-2 p-5">
                  <h3 className="text-lg font-semibold text-ink">{step.title}</h3>
                  <p className="text-sm text-ink-2">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Lo que trae el panel, con vistas en miniatura. */}
        <section className="border-y border-rule bg-panel/40">
          <div className="mx-auto max-w-6xl space-y-10 px-4 py-20">
            <SectionTitle
              title="Todo para decidir, en una pantalla"
              text="El resumen del día, las noticias, la bolsa y tus operaciones, con el riesgo siempre a la vista."
              action={user ? <MoreLink href="/panel">Ver mi panel</MoreLink> : undefined}
            />
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <Panel className="reveal flex flex-col gap-4 p-5 lg:row-span-2">
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold text-ink">El ánimo del mercado</h3>
                  <p className="text-sm text-ink-2">Un resumen de lo que pasó, eventos a vigilar y el índice Fear &amp; Greed.</p>
                </div>
                <FearGreedGauge value={74} label="codicia" previousValue={70} className="my-auto py-4" />
                <ul className="space-y-2 text-sm text-ink-2">
                  <li className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-bull" aria-hidden />
                    Los ETF de bitcoin suman su mayor entrada semanal del año.
                  </li>
                  <li className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-bear" aria-hidden />
                    Se cae la negociación de una ley cripto en EE.UU.
                  </li>
                </ul>
              </Panel>

              <Panel className="reveal space-y-4 p-5">
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold text-ink">Long, Short o esperar</h3>
                  <p className="text-sm text-ink-2">Lo que dice el análisis técnico, el fundamental y los dos juntos.</p>
                </div>
                <table className="w-full text-xs">
                  <thead className="text-left text-ink-3">
                    <tr>
                      <th scope="col" className="pb-2 font-normal">Moneda</th>
                      <th scope="col" className="pb-2 font-normal">Técnico</th>
                      <th scope="col" className="pb-2 font-normal">Fundam.</th>
                      <th scope="col" className="pb-2 font-normal">Ambos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {VERDICTS.map((row) => (
                      <tr key={row.base} className="border-t border-rule">
                        <th scope="row" className="py-2 text-left font-semibold text-ink">
                          {row.base}
                        </th>
                        {row.verdicts.map((verdict, i) => (
                          <td key={i} className="py-2">
                            <VerdictBadge verdict={verdict} className="[&_svg]:hidden" />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>

              <Panel className="reveal space-y-3 p-5">
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold text-ink">Tu balance, al día</h3>
                  <p className="text-sm text-ink-2">Las posiciones se cierran solas en el stop, el objetivo o la liquidación.</p>
                </div>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-2xl font-semibold text-ink">10.482,30 US$</p>
                    <p className="text-xs font-medium text-bull">+482,30 US$ (+4,82%)</p>
                  </div>
                  <Sparkline values={EQUITY_SAMPLE} change={4.82} width={120} height={44} />
                </div>
              </Panel>

              <Panel className="reveal space-y-3 p-5 md:col-span-2">
                <div className="space-y-1">
                  <h3 className="text-lg font-semibold text-ink">Bolsa, oro y dólar</h3>
                  <p className="text-sm text-ink-2">
                    Cripto no se mueve sola: ves el S&amp;P 500, el Nasdaq, el oro y el dólar junto a las monedas que más suben y
                    bajan.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { name: "S&P 500", change: 0.51, values: [7677, 7690, 7684, 7702, 7711, 7725, 7743] },
                    { name: "Nasdaq", change: 0.48, values: [26940, 26990, 26970, 27010, 27035, 27050, 27068] },
                    { name: "Oro", change: -2.15, values: [4321, 4300, 4288, 4290, 4262, 4245, 4228] },
                    { name: "Dólar", change: 0.13, values: [100.96, 101.0, 100.98, 101.04, 101.02, 101.08, 101.1] },
                  ].map((m) => (
                    <div key={m.name} className="space-y-2 rounded-lg border border-rule bg-inset p-3">
                      <p className="flex items-baseline justify-between gap-2 text-xs font-medium text-ink-2">
                        {m.name}
                        <Change value={m.change} className="text-[11px]" />
                      </p>
                      <Sparkline values={m.values} change={m.change} width={96} height={28} />
                    </div>
                  ))}
                </div>
              </Panel>

              <Panel className="reveal grid gap-6 p-5 md:col-span-2 lg:col-span-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center">
                <div className="space-y-3">
                  <p className="flex items-center gap-2 text-xs font-medium text-gold">
                    <Flask className="size-4" />
                    Sin IA, con datos
                  </p>
                  <h3 className="text-lg font-semibold text-ink">Estrategias probadas con el pasado</h3>
                  <p className="text-sm text-ink-2">
                    Cinco estrategias clásicas con reglas fijas se prueban cada día con 4 años de velas de Binance, día por día y sin mirar el
                    futuro, con comisiones y funding. Sólo las que ganaron en la prueba y le ganan a entrar al azar ponen ideas, y cada idea muestra cuántas veces
                    acertó antes y qué tan larga fue su peor racha.
                  </p>
                </div>
                <div className="space-y-3 rounded-lg border border-rule bg-inset p-4">
                  <p className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-ink">Ruptura de 20 días</span>
                    <span className="text-ink-3">734 operaciones · 43% de acierto · +1,35% por operación</span>
                  </p>
                  {/* Cifras de la prueba del 29 de septiembre de 2026 (28 monedas, desde marzo de 2023). */}
                  <YearBars
                    years={[
                      { year: 2023, trades: 139, winRatePct: 39, avgPct: 0.01, totalPct: 0.7 },
                      { year: 2024, trades: 227, winRatePct: 41, avgPct: 1.41, totalPct: 320.6 },
                      { year: 2025, trades: 182, winRatePct: 46, avgPct: 1.84, totalPct: 334.7 },
                      { year: 2026, trades: 186, winRatePct: 47, avgPct: 1.8, totalPct: 335.4 },
                    ]}
                  />
                </div>
              </Panel>
            </div>
          </div>
        </section>

        {/* El semáforo de riesgo y la regla. */}
        <section className="mx-auto grid max-w-6xl items-start gap-10 px-4 py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-8">
            <SectionTitle
              title="Cada operación viene con su semáforo"
              text="El riesgo lo calcula el sistema con reglas fijas, no la IA: así es igual para todos y se puede comparar."
            />
            <ul className="space-y-3">
              {LEVELS.map((row) => (
                <li key={row.level} className="reveal rounded-lg border border-rule bg-panel p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <RiskMeter level={row.level} />
                    <span className="text-xs text-ink-3">{row.example}</span>
                  </div>
                  <p className="mt-2 text-sm text-ink-2">{row.text}</p>
                </li>
              ))}
            </ul>
          </div>
          <Panel className="reveal space-y-4 p-5 lg:mt-28">
            <div className="space-y-1">
              <h3 className="text-lg font-semibold text-ink">La regla de riesgo</h3>
              <p className="text-sm text-ink-2">
                Antes de entrar ves, en días normales de movimiento, qué tan cerca quedan el stop, el objetivo y la liquidación.
              </p>
            </div>
            <div className="rounded-lg border border-rule bg-inset px-4 pt-3 pb-2">
              <p className="text-xs font-medium text-ink-2">BTC long a 3x</p>
              <RiskRuler direction="long" entry={84000} stop={80598} target={90804} liquidationPrice={56225} atrPct={2.7} />
            </div>
            <p className="border-l-2 border-gold pl-3 text-sm text-ink-2">
              A 3x, BTC tendría que moverse más de 12 días normales en contra para liquidarte. A 20x, basta con uno.
            </p>
          </Panel>
        </section>

        {/* Ligas con amigos, con foto y ranking. */}
        <section className="border-t border-rule">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-20 lg:grid-cols-2">
            <div className="reveal relative">
              <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-rule">
                <Image
                  src={PHOTOS.friends}
                  alt="Un grupo de amigos mirando un teléfono en una azotea"
                  fill
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  className="object-cover"
                />
                <div className="absolute inset-0 bg-linear-to-t from-board/80 via-transparent to-transparent" aria-hidden />
              </div>
              <div className="animate-float absolute right-4 -bottom-8 w-56 rounded-xl border border-rule-strong bg-panel/95 p-3 shadow-2xl backdrop-blur sm:right-8">
                <p className="mb-2 text-xs font-semibold text-ink">Liga «Los del grupo»</p>
                <ol className="space-y-1.5">
                  {RANKING.map((row, i) => (
                    <li key={row.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2">
                        <span className={cn("w-3 text-right tabular-nums", i === 0 ? "text-gold" : "text-ink-3")}>{i + 1}</span>
                        <span className="text-ink-2">{row.name}</span>
                      </span>
                      <span className={cn("font-medium tabular-nums", row.result >= 0 ? "text-bull" : "text-bear")}>
                        {row.result > 0 ? "+" : ""}
                        {new Intl.NumberFormat("es", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(row.result)}%
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="space-y-6">
              <SectionTitle
                title="Arma una liga con tus amigos"
                text="Mismo capital para todos, las mismas ideas y un ranking que se actualiza solo. Gana quien opera mejor, no quien arriesga más: una liquidación te saca del juego rápido."
              />
              <ul className="reveal space-y-2 text-sm text-ink-2">
                {["Invitas con un código que compartes por WhatsApp", "Cada liga tiene su propio portafolio simulado", "El ranking cuenta el valor total, con las posiciones abiertas"].map(
                  (item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
                      {item}
                    </li>
                  ),
                )}
              </ul>
              <Link href={user ? "/panel/ligas" : "/registro"} className={cn(buttonStyles.primary, "h-12 px-6 text-base")}>
                {user ? "Ir a mis ligas" : "Crear cuenta y armar mi liga"}
              </Link>
            </div>
          </div>
        </section>

        {/* Preguntas frecuentes. */}
        <section className="border-t border-rule">
          <div className="mx-auto max-w-4xl space-y-8 px-4 py-20">
            <SectionTitle title="Preguntas frecuentes" />
            <div className="reveal divide-y divide-rule rounded-xl border border-rule bg-panel">
              {FAQ.map((item, i) => (
                <details key={item.q} className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-4 px-5 py-4 transition-colors duration-150 hover:bg-raised/50 [&::-webkit-details-marker]:hidden">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-raised text-sm font-semibold text-ink-2 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="flex-1 text-base font-medium text-ink">{item.q}</span>
                    <span className="text-xl text-ink-3 transition-transform duration-200 group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <p className="px-5 pb-5 pl-17 text-sm text-ink-2">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Cierre. */}
        <section className="mx-auto max-w-6xl px-4 pb-20">
          <div className="reveal relative overflow-hidden rounded-2xl border border-gold/30 bg-panel px-6 py-14 text-center">
            <div
              className="absolute inset-0 -z-0 bg-[radial-gradient(40rem_18rem_at_50%_0%,rgb(245_184_46/0.18),transparent)]"
              aria-hidden
            />
            <div className="relative space-y-5">
              <h2 className="text-3xl font-bold tracking-tight text-ink sm:text-[2.5rem]">Empieza con 10.000 US$ simulados</h2>
              <p className="mx-auto max-w-xl text-base text-ink-2">
                Sin tarjeta y sin dinero real. Equivócate aquí, aprende por qué, y llega preparado al día en que operes de verdad.
              </p>
              <Link href={cta.href} className={cn(buttonStyles.primary, "h-12 px-8 text-base")}>
                {cta.label}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 sm:flex-row sm:items-center sm:justify-between">
          <Disclaimer />
          <p className="text-xs text-ink-4">Datos: Binance, CoinGecko, Yahoo Finance y alternative.me · Fotos: Unsplash</p>
        </div>
      </footer>
    </div>
  );
}

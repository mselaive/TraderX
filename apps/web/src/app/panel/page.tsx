import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Panel, buttonStyles, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getEconomicCalendar } from "@/lib/calendar";
import { getAccount, getDecisions, getMarketOverview, getRequestTime } from "@/lib/data";
import { formatDateTime, formatSignedPct, formatSignedUsd } from "@/lib/format";
import { getTradeNotes } from "@/lib/journal";
import { getDailyResults, getMyPortfolioIds, getPortfolioOverview, syncPortfoliosSafely } from "@/lib/portfolio";
import { SectionNav } from "./section-nav";
import { BalanceSection } from "./sections/balance-section";
import { DecisionsSection } from "./sections/decisions-section";
import { MarketSection } from "./sections/market-section";
import { NewsSection } from "./sections/news-section";
import { SummarySection } from "./sections/summary-section";

export const metadata: Metadata = { title: "Briefing del día" };

function greeting(timeZone: string): string {
  const hour = Number(new Intl.DateTimeFormat("es", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date()));
  if (hour >= 5 && hour < 12) return "Buenos días";
  if (hour >= 12 && hour < 20) return "Buenas tardes";
  return "Buenas noches";
}

export default async function BriefingPage() {
  const user = await requireUser();
  const { displayName, prefs } = await getAccount(user.id);
  if (!prefs.onboarded_at) redirect("/panel/bienvenida");

  // Antes de mostrar el balance se revisan las posiciones: stop, objetivo y liquidación.
  await syncPortfoliosSafely(await getMyPortfolioIds(user.id));
  const [market, portfolio, calendar] = await Promise.all([getMarketOverview(), getPortfolioOverview(user.id), getEconomicCalendar()]);
  const [decisions, daily, notes] = await Promise.all([
    market ? getDecisions(market.snapshotId) : null,
    portfolio ? getDailyResults(portfolio.personal, prefs.timezone) : [],
    // El diario: por qué entraste y qué aprendiste de las operaciones que se ven en el balance.
    portfolio ? getTradeNotes([...portfolio.open, ...portfolio.closed].map((p) => p.order_id)) : new Map(),
  ]);

  // Cómo va hoy el portafolio personal (el último día de la serie diaria).
  const today = daily.at(-1) ?? null;
  const coins = market ? [...market.universe, ...market.assets] : [];
  const imagesBySymbol = new Map(coins.map((c) => [c.symbol, c.image]));
  const hour = `${String(prefs.briefing_hour).padStart(2, "0")}:00`;
  const name = displayName.split(" ")[0] || "trader";

  return (
    <div className="space-y-10">
      <div className="space-y-4">
        <div className="animate-fade-up space-y-1">
          <h1 className="text-2xl font-semibold text-ink sm:text-3xl">
            {greeting(prefs.timezone)}, {name}
          </h1>
          <p className="text-sm text-ink-2">
            {market
              ? `Tu briefing con datos del ${formatDateTime(market.takenAt, prefs.timezone)}.`
              : `El briefing se genera cada día a las ${hour}.`}
            {today && (
              <>
                {" "}
                Hoy tu portafolio va{" "}
                <span className={cn("font-medium tabular-nums", today.change > 0 ? "text-bull" : today.change < 0 ? "text-bear" : "text-ink-2")}>
                  {formatSignedUsd(today.change)} ({formatSignedPct(today.changePct)})
                </span>
                .
              </>
            )}
          </p>
        </div>
        <SectionNav />
      </div>

      {market ? (
        <>
          <SummarySection market={market} />
          <NewsSection headlines={market.headlines} coins={new Map(market.universe.map((c) => [c.baseAsset, c]))} />
          <MarketSection
            universe={market.universe}
            assets={market.assets}
            traditional={market.traditional}
            calendar={calendar}
            now={getRequestTime()}
            timeZone={prefs.timezone}
          />
        </>
      ) : (
        <Panel className="flex flex-col items-start gap-4 p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-ink">El primer briefing todavía no está listo</h2>
            <p className="max-w-prose text-sm text-ink-2">
              Cada día a las {hour} aparecerán aquí el resumen, las noticias y las ideas del día.
            </p>
          </div>
          <Link href="/panel/preferencias" className={buttonStyles.secondary}>
            Revisar mis preferencias
          </Link>
        </Panel>
      )}

      {portfolio && <BalanceSection portfolio={portfolio} daily={daily} notes={notes} images={imagesBySymbol} timeZone={prefs.timezone} />}

      {decisions && (
        <DecisionsSection
          analyses={decisions.analyses}
          byMode={decisions.byMode}
          preferred={prefs.mode}
          maxRisk={prefs.max_risk}
          maxLeverage={prefs.max_leverage}
          excluded={new Set(prefs.excluded_symbols)}
          images={imagesBySymbol}
        />
      )}
    </div>
  );
}

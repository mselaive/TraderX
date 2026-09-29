import { STRATEGIES, agendaLines, betaTo, correlatedPositions, locksFor, type CorrelatedPosition, type Direction, type RecentFunding, type SensitivityCell, type StrategyIdeaMeta } from "@tradex/core";
import { getMarkPrices, getRecentFunding } from "@tradex/portfolio";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { BacktestChart } from "@/components/backtest-chart";
import { CoinIcon } from "@/components/coin-icon";
import { EvidenceBadge } from "@/components/evidence-badge";
import { ChevronDown, ChevronLeft, ExternalLink, Flask } from "@/components/icons";
import { LevelsChart } from "@/components/levels-chart";
import { HeadlineCard, safeUrl } from "@/components/news";
import { Change, DirectionBadge, Panel, RiskMeter, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getEconomicCalendar } from "@/lib/calendar";
import { getAccount, getOperation, getRequestTime, type CoinQuote } from "@/lib/data";
import { formatDateTime, formatDrawdown, formatNumber, formatPct, formatPrice, formatSignedPct, formatUsd, timeAgo } from "@/lib/format";
import { distancePct, ideaEntry, riskAt } from "@/lib/idea-risk";
import { portfolioPair, shrinkingVerdict } from "@/lib/exit-plans";
import { HORIZON_LABEL, MODE_LABEL, RISK_LABEL } from "@/lib/labels";
import { getIdeaOutcome, type IdeaOutcomeView } from "@/lib/outcomes";
import { getPortfolioOverview, getProtectionStatus } from "@/lib/portfolio";
import { sensitivityVerdict } from "@/lib/sensitivity";
import { getDailyCandles, getDailyCloses, getStrategyReport, getStrategyRuns, parseStrategyMeta, type StrategyRunView } from "@/lib/strategies";
import { DailyPatterns } from "./daily-patterns";
import { OperationPlanner, type TradePortfolio } from "./operation-planner";

export const metadata: Metadata = { title: "Operación" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEVERAGES = [1, 2, 3, 5, 10, 20];
const BIAS_LABEL = { alcista: "Alcista", bajista: "Bajista", neutral: "Neutral" } as const;

/** Precio de marca de Binance ahora mismo (si no responde en 3 s, se usa el de la foto del mercado). */
async function livePrice(symbol: string): Promise<number | null> {
  try {
    const prices = await Promise.race([
      getMarkPrices([symbol]),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("tiempo")), 3000)),
    ]);
    return prices.get(symbol) ?? null;
  } catch {
    return null;
  }
}

/**
 * ¿La operación se mueve junto con lo que ya tienes abierto? Con los cierres diarios de los últimos
 * 90 días de cada moneda (Binance, guardados una hora). Si Binance no responde, no se muestra nada.
 */
async function correlationsFor(
  trade: { symbol: string; direction: Direction },
  open: ReadonlyArray<{ symbol: string; direction: Direction; portfolio_id: string }>,
): Promise<Array<CorrelatedPosition & { portfolioIds: string[] }>> {
  if (open.length === 0) return [];
  const symbols = [...new Set([trade.symbol, ...open.map((p) => p.symbol)])];
  const series = new Map(await Promise.all(symbols.map(async (s) => [s, await getDailyCloses(s, 91)] as const)));
  const closes = (symbol: string) => (series.get(symbol) ?? []).map((c) => ({ t: c.t, close: c.close }));
  // Una misma moneda en varios portafolios cuenta una vez por dirección.
  const unique = [...new Map(open.map((p) => [`${p.symbol}|${p.direction}`, p])).values()];
  const found = correlatedPositions(
    { ...trade, closes: closes(trade.symbol) },
    unique.map((p) => ({ symbol: p.symbol, direction: p.direction, closes: closes(p.symbol) })),
  );
  // En qué portafolios está cada una: el planificador muestra sólo las del portafolio elegido.
  return found.map((c) => ({
    ...c,
    portfolioIds: [...new Set(open.filter((p) => p.symbol === c.symbol && p.direction === c.direction).map((p) => p.portfolio_id))],
  }));
}

/**
 * Cómo se mueve la moneda: cuánto amplifica los movimientos de BTC (la beta de los últimos 90 días)
 * y cuántas cuentas de Binance están en long. Si casi todos apuestan lo mismo, sus stops y
 * liquidaciones pueden empujar el precio en contra.
 */
function CoinBehavior({
  base,
  beta,
  longShortRatio,
  direction,
}: {
  base: string;
  beta: { beta: number; correlation: number } | null;
  longShortRatio: number | null;
  direction: "long" | "short";
}) {
  const longPct = longShortRatio !== null && longShortRatio > 0 ? (longShortRatio / (1 + longShortRatio)) * 100 : null;
  const crowded = longPct !== null && (direction === "long" ? longPct >= 70 : longPct <= 30);
  const showBeta = beta !== null && base !== "BTC";
  if (!showBeta && longPct === null) return null;
  return (
    <Panel className="space-y-3 p-5">
      <h2 className="text-lg font-semibold text-ink">Cómo se mueve {base}</h2>
      {showBeta && (
        <p className="text-sm text-ink-2">
          Cuando BTC se mueve 1%, {base} se mueve en promedio{" "}
          <span className="font-semibold text-ink tabular-nums">{formatNumber(beta.beta, 1)}%</span> (en los últimos 90 días, con una correlación
          de {formatNumber(beta.correlation, 2, 2)}).
          {beta.correlation < 0.5
            ? " La correlación es baja: se mueve bastante por su cuenta, no sólo con el mercado."
            : beta.beta >= 1.3
              ? " Se mueve más que BTC: con el mismo apalancamiento, arriesgas más."
              : beta.beta <= 0.7
                ? " Se mueve menos que BTC."
                : ""}
        </p>
      )}
      {longPct !== null && (
        <p className="text-sm text-ink-2">
          De las cuentas de Binance con posiciones en {base}, <span className="font-semibold text-ink tabular-nums">{formatNumber(longPct, 0)}%</span>{" "}
          están en long.
          {crowded &&
            (direction === "long"
              ? " Casi todos apuestan a que sube: si baja, sus stops y liquidaciones pueden empujarlo más."
              : " Casi todos apuestan a que baja: si sube, sus stops y liquidaciones pueden empujarlo más.")}
        </p>
      )}
    </Panel>
  );
}

/** El funding de la última semana (si Binance no responde en 3 s, la pantalla sale sin él). */
async function liveFunding(symbol: string): Promise<RecentFunding | null> {
  try {
    return await Promise.race([getRecentFunding(symbol), new Promise<never>((_, reject) => setTimeout(() => reject(new Error("tiempo")), 3000))]);
  } catch {
    return null;
  }
}

/** Qué pasó con la idea desde que se publicó, según el precio real (lo evalúa el motor cada hora). */
function OutcomeNote({ outcome, timeZone }: { outcome: IdeaOutcomeView; timeZone: string }) {
  const when = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso)) : "";
  const result = outcome.resultPct === null ? "" : formatSignedPct(outcome.resultPct, 1);
  const tone = outcome.resultPct === null ? "text-ink-2" : outcome.resultPct > 0 ? "text-bull" : outcome.resultPct < 0 ? "text-bear" : "text-ink-2";
  let text: ReactNode;
  switch (outcome.status) {
    case "pendiente":
      text = "Desde que se publicó, el precio todavía no llega a la zona de entrada.";
      break;
    case "activa":
      text = (
        <>
          Desde que se publicó, el precio llegó a la zona ({formatPrice(outcome.entryPrice ?? 0)}, {when(outcome.enteredAt)}) y la idea va{" "}
          <span className={cn("font-semibold tabular-nums", tone)}>{result}</span>, sin apalancamiento.
        </>
      );
      break;
    case "objetivo":
    case "stop":
      text = (
        <>
          Esta idea tocó {outcome.status === "objetivo" ? "el objetivo" : "el stop"} el {when(outcome.closedAt)}:{" "}
          <span className={cn("font-semibold tabular-nums", tone)}>{result}</span> sin apalancamiento.
        </>
      );
      break;
    default:
      text =
        outcome.entryPrice === null ? (
          "El precio no llegó a la zona de entrada a tiempo: la idea venció sin entrar."
        ) : (
          <>
            Se cumplió su plazo el {when(outcome.closedAt)}: <span className={cn("font-semibold tabular-nums", tone)}>{result}</span> sin
            apalancamiento.
          </>
        );
  }
  return <p className="rounded-lg border border-rule bg-panel px-4 py-3 text-sm text-ink-2">{text}</p>;
}

function EvidenceNumbers({ title, stats, badge }: { title: string; stats: StrategyIdeaMeta["coin"]; badge?: ReactNode }) {
  const rows: Array<[string, string, "bull" | "bear" | null]> = [
    ["Operaciones", formatNumber(stats.trades, 0), null],
    ["Acierto", stats.winRatePct === null ? "—" : `${formatNumber(stats.winRatePct, 0)}%`, null],
    ["Promedio por operación", formatSignedPct(stats.avgPct, 1), stats.avgPct === null ? null : stats.avgPct >= 0 ? "bull" : "bear"],
    ["Factor de ganancia", stats.profitFactor === null ? "—" : formatNumber(stats.profitFactor, 2), null],
    ["Peor racha", `${stats.maxLossStreak} seguidas`, null],
  ];
  if (stats.totalPct !== undefined) rows.push(["Reinvirtiendo todo", formatSignedPct(stats.totalPct, 0), stats.totalPct >= 0 ? "bull" : "bear"]);
  if (stats.maxDrawdownPct !== undefined) rows.push(["Peor caída", formatDrawdown(stats.maxDrawdownPct, 0), null]);
  return (
    <div className="space-y-3 rounded-lg border border-rule bg-inset p-4">
      <p className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">
        {title}
        {badge}
      </p>
      <dl className="space-y-1.5 text-sm">
        {rows.map(([label, value, tone]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-3">{label}</dt>
            <dd className={cn("font-medium tabular-nums", tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : "text-ink")}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** "La prueba del pasado": de qué estrategia sale la idea (o cuál la respalda) y cómo le fue antes. */
function BacktestSection({
  meta,
  base,
  symbol,
  run,
  closes,
  entry,
  direction,
  sensitivity,
}: {
  meta: StrategyIdeaMeta;
  base: string;
  symbol: string;
  run: StrategyRunView | null;
  closes: Array<{ t: number; close: number }>;
  entry: number;
  direction: "long" | "short";
  /** La prueba de sensibilidad de la estrategia (si el reporte la trae). */
  sensitivity: SensitivityCell[] | null;
}) {
  const info = STRATEGIES[meta.id];
  const robustness = sensitivityVerdict(sensitivity ?? []);
  const years = Math.max(1, Math.round((meta.period.to - meta.period.from) / (365 * 86_400_000)));
  const win = meta.coin.trades >= 8 ? meta.coin.winRatePct : meta.pooled.winRatePct;
  return (
    <Panel className="space-y-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
          <Flask className="size-5 text-gold" />
          La prueba del pasado
        </h2>
        <EvidenceBadge level={meta.evidence} />
      </div>
      <p className="text-sm leading-relaxed text-ink-2">
        {meta.origin === "propia"
          ? `Esta idea la propone la estrategia ${info.name}: ${info.summary.charAt(0).toLowerCase()}${info.summary.slice(1)}`
          : `Esta idea sale del análisis, y la estrategia ${info.name} da la misma señal hoy.`}{" "}
        Se probó con {years} años de velas diarias, día por día y sin mirar el futuro, con comisiones y funding.
      </p>
      <p className="rounded-lg border-l-2 border-gold bg-inset px-4 py-3 text-sm text-ink-2">
        <span className="font-medium text-ink">La señal de hoy: </span>
        {meta.signalReason}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <EvidenceNumbers title={`En ${base}`} stats={meta.coin} badge={<EvidenceBadge level={meta.coinEvidence} />} />
        <EvidenceNumbers title={`En las ${meta.pooled.coins ?? "demás"} monedas`} stats={meta.pooled} />
      </div>
      {robustness && (
        <p className="text-sm text-ink-2">
          <span className="font-medium text-ink">¿Depende de números justos? </span>
          Con el stop y el objetivo un 25% más cerca o más lejos,{" "}
          <span className={cn("font-medium", robustness.tone === "bull" ? "text-bull" : robustness.tone === "bear" ? "text-bear" : "text-risk-3")}>
            gana en {robustness.winners} de {robustness.total} combinaciones
          </span>
          .
        </p>
      )}
      {run && closes.length > 1 ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">Sus operaciones en {base}</p>
          <div className="sm:hidden">
            <BacktestChart closes={closes} trades={run.trades} symbol={symbol} signal={{ direction, entry }} width={400} />
          </div>
          <div className="hidden sm:block">
            <BacktestChart closes={closes} trades={run.trades} symbol={symbol} signal={{ direction, entry }} />
          </div>
        </div>
      ) : (
        <p className="text-xs text-ink-3">El gráfico de las operaciones de la prueba se guarda por 14 días.</p>
      )}
      {win !== null && (
        <div className="space-y-1.5 border-l-2 border-gold pl-3">
          <p className="text-xs font-medium text-gold">Para aprender</p>
          <p className="text-sm text-ink-2">
            Que haya ganado en el pasado no asegura esta operación: con {formatNumber(win, 0)}% de acierto, {formatNumber(100 - win, 0)} de cada
            100 terminan en pérdida. La estrategia sirve si la sigues en muchas operaciones y respetas el stop.
          </p>
        </div>
      )}
      <Link
        href={`/panel/estrategias/${meta.id}?moneda=${base}#grafico`}
        className="inline-flex items-center gap-1 text-sm font-medium text-gold hover:text-gold-hover"
      >
        Cómo funciona {info.name}
        <ChevronDown className="size-4 -rotate-90" />
      </Link>
    </Panel>
  );
}

function List({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1.5 text-sm text-ink-2">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <span className="mt-2 size-1 shrink-0 rounded-full bg-ink-3" aria-hidden />
          {item}
        </li>
      ))}
    </ul>
  );
}

export default async function OperationPage({ params }: PageProps<"/panel/operaciones/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [{ prefs }, operation] = await Promise.all([getAccount(user.id), getOperation(id)]);
  if (!operation) notFound();

  const { idea, mode, coin, analysis } = operation;
  const meta = parseStrategyMeta(idea.strategy_meta);
  const overview = getPortfolioOverview(user.id);
  const [portfolio, live, protection, runs, closes, outcome, report, correlated, calendar, funding, beta, dailyCandles, latestReport] = await Promise.all([
    overview,
    livePrice(idea.symbol),
    getProtectionStatus(user.id, prefs.protections),
    meta ? getStrategyRuns(operation.snapshotId, { strategy: meta.id, symbol: idea.symbol }) : Promise.resolve([]),
    meta ? getDailyCloses(idea.symbol, 400) : Promise.resolve([]),
    getIdeaOutcome(idea.id),
    meta ? getStrategyReport(operation.snapshotId) : Promise.resolve(null),
    // ¿Se mueve junto con lo que ya tienes abierto? En paralelo con lo demás (si Binance no responde, nada).
    overview.then((p) => correlationsFor(idea, p?.open ?? [])).catch(() => []),
    getEconomicCalendar(),
    liveFunding(idea.symbol),
    // Cuánto amplifica a BTC (si Binance no responde, sale sin eso).
    Promise.all([getDailyCloses("BTCUSDT", 91), getDailyCloses(idea.symbol, 91)])
      .then(([btc, own]) => betaTo(btc, own))
      .catch(() => null),
    // Velas diarias para los patrones (con historia de sobra para el ATR y las banderas).
    getDailyCandles(idea.symbol, 150).catch(() => []),
    // Qué se sabe de cada patrón: de la prueba más reciente (la de la operación puede ser vieja).
    getStrategyReport().catch(() => null),
  ]);
  const patternVerdicts = new Map((latestReport?.patterns?.study.stats ?? []).map((s) => [s.id, s.verdict]));
  // Los datos de EE.UU. de las próximas 24 horas (la inflación, el empleo, la Fed): mueven todo el mercado.
  const agenda = agendaLines(calendar, getRequestTime(), prefs.timezone, 24);
  const strategySummary = meta ? report?.summaries.find((s) => s.strategy === meta.id) : undefined;
  const shrinkVerdict =
    meta?.origin === "propia" && strategySummary?.shrinkingTarget
      ? shrinkingVerdict(
          STRATEGIES[meta.id].name,
          strategySummary.stats,
          strategySummary.shrinkingTarget.stats,
          true,
          portfolioPair(strategySummary.portfolio, strategySummary.shrinkingTarget.portfolio),
        )
      : null;
  const partialVerdict =
    meta?.origin === "propia" && strategySummary?.partialTakeProfit
      ? shrinkingVerdict(
          STRATEGIES[meta.id].name,
          strategySummary.stats,
          strategySummary.partialTakeProfit.stats,
          true,
          portfolioPair(strategySummary.portfolio, strategySummary.partialTakeProfit.portfolio),
        )
      : null;
  // El riesgo abierto se muestra aparte, con el del portafolio elegido (cada uno es una cuenta aparte).
  const locks = locksFor(idea.symbol, protection.locks)
    .filter((l) => l.kind !== "riesgo_abierto")
    .map((l) => ({ title: l.title, detail: l.detail, until: l.until, untilText: l.untilText }));
  const base = idea.symbol.replace(/USDT$/, "");
  const price = live ?? coin?.lastPrice ?? ideaEntry(idea);
  const series = [...(coin?.spark24h?.length ? coin.spark24h : []), ...(live ? [live] : [])];
  const risk = riskAt(idea, mode, idea.leverage);
  const m = risk.metrics;
  const atr = Number(idea.atr_pct);
  const stopDist = m.stopDistancePct ?? distancePct(ideaEntry(idea), Number(idea.stop));
  const targetDist = distancePct(ideaEntry(idea), Number(idea.target_1));
  const comparison = [...new Set([...LEVERAGES, idea.leverage])]
    .sort((a, b) => a - b)
    .map((leverage) => ({ leverage, risk: riskAt(idea, mode, leverage) }));
  const at10 = riskAt(idea, mode, 10).metrics;

  const portfolios: TradePortfolio[] = portfolio
    ? [portfolio.personal, ...portfolio.leagues].map((p) => ({
        id: p.id,
        label: `${p.leagueName ? `Liga ${p.leagueName}` : "Personal"} · ${formatUsd(p.cash)} disponibles`,
        cash: p.cash,
        equity: p.equity,
      }))
    : [];
  const coins = new Map<string, CoinQuote>(coin ? [[base, coin as CoinQuote]] : []);

  return (
    <div className="space-y-8">
      <Link href="/panel/operaciones" className="inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ChevronLeft />
        Operaciones del día
      </Link>

      {!operation.isLatest && (
        <p className="rounded-lg border border-risk-3/30 bg-risk-3/10 px-4 py-3 text-sm text-ink-2">
          Esta operación es de un briefing anterior ({formatDateTime(operation.takenAt, prefs.timezone)}). Revisa las de hoy antes de
          agregarla.
        </p>
      )}
      {outcome && <OutcomeNote outcome={outcome} timeZone={prefs.timezone} />}

      {/* Encabezado: la moneda, la dirección y el precio de ahora. */}
      <header className="animate-fade-up flex flex-wrap items-end justify-between gap-6">
        <div className="flex items-center gap-4">
          <CoinIcon symbol={idea.symbol} image={coin?.image} size={52} />
          <div className="space-y-1.5">
            <p className="text-sm text-ink-3">
              {coin?.name ?? base} · modo {MODE_LABEL[mode].toLowerCase()} · {HORIZON_LABEL[idea.horizon].toLowerCase()}
            </p>
            <h1 className="flex flex-wrap items-center gap-3 text-3xl font-bold tracking-tight text-ink">
              {base}/USDT
              <DirectionBadge direction={idea.direction} className="px-2 py-1 text-sm" />
              <span className="text-xl font-semibold text-gold">{idea.leverage}x</span>
            </h1>
            <RiskMeter level={risk.level} score={risk.score} />
          </div>
        </div>
        <div className="text-right">
          <p className="text-xs text-ink-3">{live ? "Precio ahora (Binance)" : "Precio del briefing"}</p>
          <p className="text-3xl font-semibold text-ink">{formatPrice(price)}</p>
          {coin && <Change value={coin.change24hPct} className="text-sm font-medium" />}
          {coin && <span className="text-xs text-ink-3"> en 24 h</span>}
        </div>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-6">
          <Panel className="animate-fade-up space-y-4 p-5 [animation-delay:80ms]">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-ink">Dónde está el precio</h2>
              <p className="text-xs text-ink-3">Últimas 24 horas</p>
            </div>
            {series.length > 1 ? (
              <>
              <div className="sm:hidden">
                <LevelsChart
                  width={380}
                  showPct={false}
                  prices={series}
                  direction={idea.direction}
                  entryLow={Number(idea.entry_low)}
                  entryHigh={Number(idea.entry_high)}
                  stop={Number(idea.stop)}
                  target={Number(idea.target_1)}
                  liquidation={m.liquidationPrice}
                  caption={`${base} a ${formatPrice(price)}: el objetivo está a ${formatNumber(distancePct(price, Number(idea.target_1)), 1)}% y el stop a ${formatNumber(distancePct(price, Number(idea.stop)), 1)}%.`}
                />
              </div>
              <div className="hidden sm:block">
              <LevelsChart
                prices={series}
                direction={idea.direction}
                entryLow={Number(idea.entry_low)}
                entryHigh={Number(idea.entry_high)}
                stop={Number(idea.stop)}
                target={Number(idea.target_1)}
                liquidation={m.liquidationPrice}
                caption={`${base} a ${formatPrice(price)}: el objetivo está a ${formatNumber(distancePct(price, Number(idea.target_1)), 1)}% y el stop a ${formatNumber(distancePct(price, Number(idea.stop)), 1)}%.`}
              />
              </div>
              </>
            ) : (
              <p className="text-sm text-ink-3">El gráfico aparece con la próxima foto del mercado.</p>
            )}
          </Panel>

          <DailyPatterns
            base={base}
            candles={dailyCandles}
            direction={idea.direction}
            entry={ideaEntry(idea)}
            stop={Number(idea.stop)}
            target={Number(idea.target_1)}
            verdicts={patternVerdicts}
          />

          <CoinBehavior
            base={base}
            beta={beta}
            longShortRatio={coin?.derivatives?.longShortRatio ?? null}
            direction={idea.direction}
          />

          <Panel className="space-y-5 p-5">
            <h2 className="text-lg font-semibold text-ink">Por qué esta operación</h2>
            <p className="text-base leading-relaxed text-ink">{idea.thesis}</p>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-lg border border-rule bg-inset p-4">
                <p className="flex items-center justify-between text-sm font-semibold text-ink">
                  Análisis técnico
                  {analysis && (
                    <span className="text-xs font-normal text-ink-3">
                      {BIAS_LABEL[analysis.technical.bias]} · {analysis.technical.confidence}%
                    </span>
                  )}
                </p>
                <p className="text-sm text-ink-2">{idea.technical_reason}</p>
                {analysis && (
                  <>
                    <List items={analysis.technical.signals} />
                    {(analysis.technical.supports.length > 0 || analysis.technical.resistances.length > 0) && (
                      <p className="text-xs text-ink-3">
                        Soportes {analysis.technical.supports.map(formatPrice).join(" · ") || "—"} · Resistencias{" "}
                        {analysis.technical.resistances.map(formatPrice).join(" · ") || "—"}
                      </p>
                    )}
                  </>
                )}
              </div>
              <div className="space-y-3 rounded-lg border border-rule bg-inset p-4">
                <p className="flex items-center justify-between text-sm font-semibold text-ink">
                  Análisis fundamental
                  {analysis && (
                    <span className="text-xs font-normal text-ink-3">
                      {BIAS_LABEL[analysis.fundamental.bias]} · {analysis.fundamental.confidence}%
                    </span>
                  )}
                </p>
                <p className="text-sm text-ink-2">{idea.fundamental_reason}</p>
                {analysis && (
                  <>
                    <List items={analysis.fundamental.catalysts} />
                    {analysis.fundamental.risks.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-ink-3">Riesgos</p>
                        <List items={analysis.fundamental.risks} />
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
            <p className="rounded-lg border-l-2 border-risk-3 bg-inset px-4 py-3 text-sm text-ink-2">
              <span className="font-medium text-ink">Se descarta si: </span>
              {idea.invalidation}
            </p>
          </Panel>

          {meta ? (
            <BacktestSection
              meta={meta}
              base={base}
              symbol={idea.symbol}
              run={runs[0] ?? null}
              closes={closes}
              entry={ideaEntry(idea)}
              direction={idea.direction}
              sensitivity={strategySummary?.sensitivity ?? null}
            />
          ) : (
            <Panel className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div className="space-y-1">
                <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Flask className="size-4 text-ink-3" />
                  Sin prueba con el pasado
                </p>
                <p className="max-w-xl text-sm text-ink-2">
                  Esta idea sale del análisis y ninguna estrategia con reglas da la misma señal hoy: no hay datos de cómo le fue antes a una
                  operación así. Tómala con más cuidado.
                </p>
              </div>
              <Link href="/panel/estrategias" className="text-sm font-medium text-gold hover:text-gold-hover">
                Ver las estrategias
              </Link>
            </Panel>
          )}

          {(operation.headlines.length > 0 || operation.coinNews.length > 0) && (
            <section aria-labelledby="noticias-op" className="space-y-4">
              <h2 id="noticias-op" className="text-lg font-semibold text-ink">
                Noticias sobre {base}
              </h2>
              {operation.headlines.map((headline) => (
                <HeadlineCard key={headline.url || headline.title} headline={headline} coins={coins} />
              ))}
              {operation.coinNews.length > 0 && (
                <Panel className="divide-y divide-rule">
                  {operation.coinNews.slice(0, 5).map((news) => {
                    const href = safeUrl(news.url);
                    return (
                      <p key={news.url || news.title} className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
                        <span>
                          <span className="block text-ink">{news.title}</span>
                          <span className="text-xs text-ink-3">
                            {news.source} · {timeAgo(news.publishedAt)}
                          </span>
                        </span>
                        {href && (
                          <a href={href} target="_blank" rel="noopener noreferrer" className="shrink-0 text-gold hover:text-gold-hover" aria-label={`Leer en ${news.source}`}>
                            <ExternalLink />
                          </a>
                        )}
                      </p>
                    );
                  })}
                </Panel>
              )}
            </section>
          )}

          <Panel className="space-y-5 p-5">
            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-ink">Por qué {idea.leverage}x de apalancamiento</h2>
              <p className="text-sm leading-relaxed text-ink-2">
                {base} se mueve ±{formatPct(atr)} en un día normal. El stop está a {formatPct(stopDist)} de la entrada (
                {formatNumber(stopDist / atr, 1)} días normales) y el objetivo a {formatPct(targetDist)}. Con {idea.leverage}x, si el
                precio toca el stop pierdes {formatPct(stopDist * idea.leverage)} de lo que pusiste
                {m.liquidationDistancePct === null
                  ? ", y a 1x no hay liquidación."
                  : `, y la liquidación queda a ${formatPct(m.liquidationDistancePct)} (${formatNumber(m.cushionAtrs ?? 0, 1)} días normales): el stop llega mucho antes.`}{" "}
                A 10x perderías {formatPct(stopDist * 10)} en el stop
                {at10.cushionAtrs !== null && ` y la liquidación quedaría a sólo ${formatNumber(at10.cushionAtrs, 1)} días normales`}.
              </p>
            </div>
            {/* relative: el texto oculto de la tabla queda dentro del scroll y no ensancha la página. */}
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[30rem] text-sm">
                <thead className="text-left text-xs text-ink-3">
                  <tr className="border-b border-rule">
                    <th scope="col" className="py-2 pr-3 font-normal">Apalancamiento</th>
                    <th scope="col" className="px-3 py-2 text-right font-normal">Si toca el stop</th>
                    <th scope="col" className="px-3 py-2 text-right font-normal">Liquidación</th>
                    <th scope="col" className="py-2 pl-3 font-normal">Riesgo</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map(({ leverage, risk: r }) => {
                    const recommended = leverage === idea.leverage;
                    return (
                      <tr key={leverage} className={cn("border-b border-rule last:border-b-0", recommended && "bg-gold/8")}>
                        <th scope="row" className="py-2.5 pr-3 text-left font-medium text-ink">
                          {leverage}x{" "}
                          {recommended && <span className="text-xs font-medium text-gold">recomendado</span>}
                          {leverage === prefs.max_leverage && !recommended && <span className="text-xs text-ink-3">tu máximo</span>}
                        </th>
                        <td className="px-3 py-2.5 text-right text-bear tabular-nums">−{formatPct(stopDist * leverage)} del margen</td>
                        <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">
                          {r.metrics.liquidationDistancePct === null
                            ? "No se liquida"
                            : `${formatPct(r.metrics.liquidationDistancePct)} · ${formatNumber(r.metrics.cushionAtrs ?? 0, 1)} días`}
                        </td>
                        <td className="py-2.5 pl-3">
                          <RiskMeter level={r.level} />
                          <span className="sr-only">{RISK_LABEL[r.level]}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>

        <aside className="lg:sticky lg:top-20">
          <OperationPlanner
            idea={idea}
            mode={mode}
            price={price}
            maxRisk={prefs.max_risk}
            maxLeverage={prefs.max_leverage}
            portfolios={portfolios}
            plan={meta?.origin === "propia" ? meta.plan : null}
            strategyName={meta?.origin === "propia" ? STRATEGIES[meta.id].name : null}
            shrinkVerdict={shrinkVerdict}
            partialVerdict={partialVerdict}
            locks={locks}
            correlated={correlated}
            riskBudget={
              protection.settings.enabled && protection.settings.maxOpenRiskPct > 0
                ? {
                    maxPct: protection.settings.maxOpenRiskPct,
                    byPortfolio: Object.fromEntries(
                      protection.heats.filter((h) => h.equity > 0).map((h) => [h.portfolioId, { openRisk: h.openRisk, equity: h.equity }]),
                    ),
                  }
                : null
            }
            protectionMode={protection.settings.mode}
            agenda={agenda}
            funding={funding}
            timeZone={prefs.timezone}
            now={getRequestTime()}
          />
        </aside>
      </div>
    </div>
  );
}

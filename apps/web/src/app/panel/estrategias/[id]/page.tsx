import {
  DEFAULT_PROTECTIONS,
  STRATEGIES,
  isStrategyId,
  monthlyReturns,
  parseProtections,
  type BacktestTrade,
  type ExitRules,
  type OutcomeStats,
  type PortfolioProtections,
  type ShuffleResult,
  type SignificanceResult,
  type StrategyOutliers,
  type StrategySummary,
  type StrategyVariant,
} from "@tradex/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BacktestChart } from "@/components/backtest-chart";
import { CoinIcon } from "@/components/coin-icon";
import { EvidenceBadge } from "@/components/evidence-badge";
import { ChevronLeft } from "@/components/icons";
import { MonthlyHeatmap } from "@/components/monthly-heatmap";
import { ExitReasonBar, StrategyStatGrid } from "@/components/strategy-stats";
import { SensitivityGrid } from "@/components/sensitivity-grid";
import { DirectionBadge, Panel, PanelHeader, SectionHeading, cn } from "@/components/ui";
import { YearBars } from "@/components/year-bars";
import { requireUser } from "@/lib/auth";
import { getMarketOverview } from "@/lib/data";
import { portfolioPair, shrinkingVerdict } from "@/lib/exit-plans";
import { formatDrawdown, formatNumber, formatPrice, formatSignedPct, formatUsd } from "@/lib/format";
import { protectionsVerdict } from "@/lib/protections-effect";
import { outlierVerdict, shuffleVerdict, significanceVerdict, type Verdict } from "@/lib/significance";
import { getDailyCloses, getStrategyReport, getStrategyRuns } from "@/lib/strategies";
import { EquityChart } from "../../equity-chart";

export const metadata: Metadata = { title: "Estrategia" };

const dayFormat = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", year: "2-digit", timeZone: "UTC" });
const REASON = {
  stop: "Stop",
  stop_movil: "Stop movido",
  objetivo: "Objetivo",
  objetivo_movil: "Objetivo acercado",
  tiempo: "Plazo",
  liquidacion: "Liquidación",
} as const;

function days(n: number): string {
  return `${formatNumber(n, 1)} ${n === 1 ? "día normal" : "días normales"}`;
}

/** Las reglas de salida en palabras. */
function exitLines(exits: ExitRules): string[] {
  const lines = [`Stop inicial a ${days(exits.stopAtr)} (ATR) de la entrada: es lo máximo que arriesga cada operación (1R).`];
  lines.push(
    exits.target.kind === "atr"
      ? `Objetivo a ${days(exits.target.atr)}: gana ${formatNumber(exits.target.atr / exits.stopAtr, 1)} veces lo que arriesga.`
      : "Objetivo en la media de 20 días: la idea es que el precio vuelva a su promedio.",
  );
  if (exits.breakevenAtR !== null) {
    lines.push("Cuando gana lo mismo que arriesga (1R), el stop pasa a la entrada: desde ahí ya no puede perder.");
  }
  if (exits.trailing !== null) {
    lines.push(
      `Desde que gana ${formatNumber(exits.trailing.afterR, 1)}R, el stop sigue al mejor precio a ${days(exits.trailing.atr)}: deja correr las ganancias.`,
    );
  }
  lines.push(`Si pasan ${exits.maxBars} días sin tocar el stop ni el objetivo, se cierra al precio de ese día.`);
  return lines;
}

const monthYear = new Intl.DateTimeFormat("es", { month: "long", year: "numeric", timeZone: "UTC" });

/** "¿Cuánto habría ganado?": un portafolio simulado que sigue la estrategia en todas las monedas. */
function PortfolioPanel({ portfolio }: { portfolio: NonNullable<StrategySummary["portfolio"]> }) {
  const tone = (value: number | null) => (value === null ? "text-ink" : value > 0 ? "text-bull" : value < 0 ? "text-bear" : "text-ink");
  const btc = portfolio.btcHoldPct;
  const stats: Array<{ label: string; value: string; className?: string; hint?: string }> = [
    { label: "Por año", value: formatSignedPct(portfolio.cagrPct, 1), className: tone(portfolio.cagrPct), hint: "Rendimiento anual compuesto" },
    { label: "Peor caída", value: formatDrawdown(portfolio.maxDrawdownPct, 1), hint: "Lo más que bajó el portafolio desde un máximo" },
    {
      label: "Operaciones",
      value: formatNumber(portfolio.taken, 0),
      hint: `${formatNumber(portfolio.skipped, 0)} señales no cupieron porque ya había ${portfolio.maxOpen} abiertas`,
    },
    { label: "BTC comprado y mantenido", value: formatSignedPct(btc, 1), className: tone(btc), hint: "En el mismo período" },
  ];
  return (
    <Panel className="space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-ink">Si la hubieras seguido con {formatUsd(portfolio.startEquity)}</h2>
        <p className="text-sm text-ink-2">
          Un portafolio simulado que toma sus señales en todas las monedas, con hasta {portfolio.maxOpen} operaciones a la vez: cada una usa la
          misma parte del portafolio, se reinvierte lo ganado y no hay apalancamiento. De {monthYear.format(portfolio.from)} a{" "}
          {monthYear.format(portfolio.to)}.
        </p>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <p className="text-3xl font-semibold tracking-tight text-ink">{formatUsd(portfolio.endEquity)}</p>
        <p className={cn("text-sm font-medium tabular-nums", tone(portfolio.totalReturnPct))}>{formatSignedPct(portfolio.totalReturnPct, 1)} en total</p>
      </div>
      {portfolio.range && (
        <p className="text-xs text-ink-3">
          Es el resultado del medio de {portfolio.range.runs} sorteos: cuando llegan más señales que lugares, cuáles se toman cambia el
          resultado, que fue de <span className="tabular-nums">{formatSignedPct(portfolio.range.minReturnPct, 0)}</span> a{" "}
          <span className="tabular-nums">{formatSignedPct(portfolio.range.maxReturnPct, 0)}</span>.
        </p>
      )}
      {portfolio.curve.length > 1 && (
        <EquityChart
          points={portfolio.curve.map((p) => ({ t: new Date(p.t).toISOString(), equity: p.equity }))}
          initial={portfolio.startEquity}
          timeZone="UTC"
          variant="historia"
        />
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-rule pt-4 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="space-y-0.5">
            <dt className="text-xs text-ink-3" title={s.hint}>
              {s.label}
            </dt>
            <dd className={cn("text-sm font-semibold tabular-nums", s.className ?? "text-ink")}>{s.value}</dd>
          </div>
        ))}
      </dl>
      {portfolio.curve.length > 1 && (
        <div className="space-y-2 border-t border-rule pt-4">
          <h3 className="text-sm font-semibold text-ink">Mes a mes</h3>
          <MonthlyHeatmap months={monthlyReturns(portfolio.curve, portfolio.startEquity)} />
        </div>
      )}
      {btc !== null && (
        <p className="rounded-lg border-l-2 border-rule-strong bg-inset px-4 py-3 text-sm text-ink-2">
          {portfolio.totalReturnPct > btc
            ? `En este período le ganó a comprar BTC y mantenerlo (${formatSignedPct(btc, 1)}).`
            : `En este período, comprar BTC y mantenerlo ganó más (${formatSignedPct(btc, 1)}${
                portfolio.btcHoldDrawdownPct !== null ? `, con caídas de hasta ${formatDrawdown(portfolio.btcHoldDrawdownPct, 0)}` : ""
              }). En un mercado que sube, quedarse quieto es difícil de superar: las reglas sirven para operar con el riesgo medido.`}{" "}
          {portfolio.skipped > 0 && `${formatNumber(portfolio.skipped, 0)} señales no cupieron porque ya había ${portfolio.maxOpen} operaciones abiertas.`}
        </p>
      )}
      {portfolio.protections && <ProtectionsComparison portfolio={portfolio} braked={portfolio.protections} />}
    </Panel>
  );
}

/** El mismo portafolio respetando los frenos de seguridad que vienen por defecto (como `--enable-protections` de freqtrade). */
function ProtectionsComparison({ portfolio, braked }: { portfolio: NonNullable<StrategySummary["portfolio"]>; braked: PortfolioProtections }) {
  const verdict = protectionsVerdict(portfolio, braked);
  // Los frenos con que se probó (los reportes viejos no los guardaban: eran los de por defecto).
  const brakes = braked.settings ? parseProtections(braked.settings) : DEFAULT_PROTECTIONS;
  const rows: Array<{ label: string; base: string; braked: string; better: boolean | null }> = [
    {
      label: "Resultado total",
      base: formatSignedPct(portfolio.totalReturnPct, 1),
      braked: formatSignedPct(braked.totalReturnPct, 1),
      better: braked.totalReturnPct === portfolio.totalReturnPct ? null : braked.totalReturnPct > portfolio.totalReturnPct,
    },
    {
      label: "Peor caída",
      base: formatDrawdown(portfolio.maxDrawdownPct, 1),
      braked: formatDrawdown(braked.maxDrawdownPct, 1),
      better: braked.maxDrawdownPct === portfolio.maxDrawdownPct ? null : braked.maxDrawdownPct < portfolio.maxDrawdownPct,
    },
    { label: "Operaciones", base: formatNumber(portfolio.taken, 0), braked: formatNumber(braked.taken, 0), better: null },
  ];
  return (
    <div className="space-y-3 border-t border-rule pt-4">
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-ink">¿Y con los frenos de seguridad?</h3>
        <p className="text-sm text-ink-2">
          El mismo portafolio respetando los frenos que vienen por defecto: una pausa de {brakes.pauseHours} horas después de{" "}
          {brakes.stopStreak} stops en {brakes.stopWindowHours} horas o de una caída de {brakes.maxDrawdownPct} % en {brakes.drawdownWindowDays}{" "}
          días, {brakes.cooldownHours} horas sin volver a una moneda recién cerrada y una pausa para la moneda que viene perdiendo.{" "}
          {braked.blocked > 0 &&
            `${formatNumber(braked.blocked, 0)} ${braked.blocked === 1 ? "señal llegó" : "señales llegaron"} con una pausa activa y no se ${braked.blocked === 1 ? "tomó" : "tomaron"}.`}
        </p>
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-3">
            <tr className="border-b border-rule">
              <th scope="col" className="py-2 pr-3 font-normal">
                <span className="sr-only">Cifra</span>
              </th>
              <th scope="col" className="px-3 py-2 text-right font-normal">
                Sin frenos
              </th>
              <th scope="col" className="py-2 pl-3 text-right font-normal">
                Con frenos
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-rule last:border-b-0">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-ink-3">
                  {row.label}
                </th>
                <td className="px-3 py-2 text-right whitespace-nowrap text-ink-2 tabular-nums">{row.base}</td>
                <td
                  className={cn(
                    "py-2 pl-3 text-right font-medium whitespace-nowrap tabular-nums",
                    row.better === null ? "text-ink" : row.better ? "text-bull" : "text-bear",
                  )}
                >
                  {row.braked}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p
        className={cn(
          "rounded-lg border-l-2 bg-inset px-4 py-3 text-sm text-ink-2",
          verdict.tone === "bull" ? "border-bull" : verdict.tone === "bear" ? "border-bear" : "border-rule-strong",
        )}
      >
        {verdict.text}
      </p>
      <p className="text-xs text-ink-3">
        Los frenos son para no operar con rabia después de una mala racha, no una forma de ganar más. Los tuyos se ajustan en{" "}
        <Link href="/panel/preferencias#frenos" className="text-ink-2 underline underline-offset-2 hover:text-ink">
          Preferencias
        </Link>
        .
      </p>
    </div>
  );
}

function VerdictNote({ verdict }: { verdict: Verdict }) {
  return (
    <p
      className={cn(
        "rounded-lg border-l-2 bg-inset px-4 py-3 text-sm text-ink-2",
        verdict.tone === "bull" ? "border-bull" : verdict.tone === "bear" ? "border-bear" : "border-rule-strong",
      )}
    >
      {verdict.text}
    </p>
  );
}

/**
 * ¿Suerte o señal? y qué aguantar: las dos pruebas de robustez de Jesse (entrar al azar con las
 * mismas salidas, y las mismas operaciones en otro orden).
 */
function LuckPanel({
  significance,
  shuffle,
  outliers,
  trades,
}: {
  significance: SignificanceResult;
  shuffle?: ShuffleResult;
  outliers?: StrategyOutliers;
  trades: number;
}) {
  const tone = (value: number) => (value > 0 ? "text-bull" : value < 0 ? "text-bear" : "text-ink");
  const random = significance.randomAvgPct;
  return (
    <Panel className="space-y-5 p-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-ink">¿Suerte o señal?</h2>
        <p className="text-sm text-ink-2">
          La misma estrategia, con sus mismas salidas, pero entrando en días al azar: {formatNumber(significance.runs, 0)} sorteos de unas{" "}
          {formatNumber(significance.randomTrades, 0)} operaciones cada uno (la estrategia hizo {formatNumber(trades, 0)}), con la misma proporción
          de long y short. Si no le gana con claridad al azar, lo que gana viene de las salidas o de que el mercado subió, no de la señal.
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        <div className="space-y-0.5">
          <dt className="text-xs text-ink-3">La estrategia, por operación</dt>
          <dd className={cn("text-sm font-semibold tabular-nums", tone(significance.strategyAvgPct))}>{formatSignedPct(significance.strategyAvgPct)}</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-xs text-ink-3">Al azar, por operación</dt>
          <dd className={cn("text-sm font-semibold tabular-nums", tone(random.p50))}>
            {formatSignedPct(random.p50)}
            <span className="ml-1 text-xs font-normal text-ink-3">
              ({formatSignedPct(random.p5)} a {formatSignedPct(random.p95)})
            </span>
          </dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-xs text-ink-3">Le gana al azar</dt>
          <dd className="text-sm font-semibold text-ink tabular-nums">
            {formatNumber(significance.beatsRuns, 0)} de {formatNumber(significance.runs, 0)} sorteos
          </dd>
        </div>
      </dl>
      <VerdictNote verdict={significanceVerdict(significance)} />
      {outliers && (
        <div className="space-y-3 border-t border-rule pt-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-ink">¿Depende de una sola moneda?</h3>
            <p className="text-sm text-ink-2">
              Las monedas que se prueban son las más líquidas de hoy y cambian de un día a otro: una moneda con una sola operación grande puede
              mover todo el resultado.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <div className="space-y-0.5">
              <dt className="text-xs text-ink-3">
                Sin {outliers.bestCoin} ({formatNumber(outliers.bestCoinTrades, 0)} {outliers.bestCoinTrades === 1 ? "operación" : "operaciones"})
              </dt>
              <dd className="text-sm font-semibold text-ink tabular-nums">
                {outliers.withoutBestCoinAvgPct === null ? "—" : formatSignedPct(outliers.withoutBestCoinAvgPct)} por operación
              </dd>
            </div>
            <div className="space-y-0.5">
              <dt className="text-xs text-ink-3">Sin su mejor operación ({formatSignedPct(outliers.bestTradePct, 1)})</dt>
              <dd className="text-sm font-semibold text-ink tabular-nums">
                {outliers.withoutBestTradeAvgPct === null ? "—" : formatSignedPct(outliers.withoutBestTradeAvgPct)} por operación
              </dd>
            </div>
          </dl>
          <VerdictNote verdict={outlierVerdict(significance.strategyAvgPct, outliers)} />
        </div>
      )}
      {shuffle && (
        <div className="space-y-3 border-t border-rule pt-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-ink">Qué aguantar</h3>
            <p className="text-sm text-ink-2">
              Las mismas {formatNumber(trades, 0)} operaciones barajadas en {formatNumber(shuffle.runs, 0)} órdenes distintos, con{" "}
              {formatNumber(shuffle.stakeFraction * 100, 0)}% del portafolio en cada una: es lo que conviene estar dispuesto a aguantar antes de
              abandonar la estrategia.
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <div className="space-y-0.5">
              <dt className="text-xs text-ink-3">Peor racha, todas las monedas en orden</dt>
              <dd className="text-sm font-semibold text-ink tabular-nums">
                {formatNumber(shuffle.lossStreak.actual, 0)} seguidas
                <span className="ml-1 text-xs font-normal text-ink-3">
                  {shuffle.lossStreak.actual > shuffle.lossStreak.p95
                    ? "(peor que casi cualquier orden al azar)"
                    : `(hasta ${formatNumber(shuffle.lossStreak.p95, 0)} con otro orden)`}
                </span>
              </dd>
            </div>
            <div className="space-y-0.5">
              <dt className="text-xs text-ink-3">Peor caída</dt>
              <dd className="text-sm font-semibold text-ink tabular-nums">
                {formatDrawdown(shuffle.drawdownPct.actual, 1)}
                <span className="ml-1 text-xs font-normal text-ink-3">
                  {shuffle.drawdownPct.actual > shuffle.drawdownPct.p95
                    ? "(peor que casi cualquier orden al azar)"
                    : `(hasta ${formatDrawdown(shuffle.drawdownPct.p95, 1)} con otro orden)`}
                </span>
              </dd>
            </div>
          </dl>
          <VerdictNote verdict={shuffleVerdict(shuffle)} />
        </div>
      )}
      <p className="text-xs text-ink-3">Son las pruebas de robustez de Jesse, otro bot de trading de código abierto.</p>
    </Panel>
  );
}

/**
 * La misma prueba con un cambio (el objetivo que se acerca con el tiempo, la toma parcial, sólo a
 * favor de BTC), comparada con la estrategia como está.
 */
function VariantPanel({
  name,
  title,
  description,
  base,
  variant,
  explainWins = true,
}: {
  name: string;
  title: string;
  description: string;
  base: { stats: OutcomeStats; lastYear: OutcomeStats; portfolio?: { totalReturnPct: number; maxDrawdownPct: number } };
  variant: StrategyVariant;
  /** Si acierta más pero gana menos, explicarlo con las salidas (no aplica a un filtro de señales). */
  explainWins?: boolean;
}) {
  const verdict = shrinkingVerdict(name, base.stats, variant.stats, explainWins, portfolioPair(base.portfolio, variant.portfolio));
  // Mejor o peor que como está (un empate no se pinta de ningún color).
  const compare = (value: number | null, reference: number | null, higherIsBetter = true) =>
    value === null || reference === null || value === reference ? null : higherIsBetter ? value > reference : value < reference;
  const winRate = (stats: OutcomeStats) => (stats.winRatePct === null ? "—" : `${formatNumber(stats.winRatePct, 0)}%`);
  const rows: Array<{ label: string; base: string; variant: string; better: boolean | null }> = [
    { label: "Operaciones", base: formatNumber(base.stats.trades, 0), variant: formatNumber(variant.stats.trades, 0), better: null },
    {
      label: "Promedio por operación",
      base: formatSignedPct(base.stats.avg),
      variant: formatSignedPct(variant.stats.avg),
      better: compare(variant.stats.avg, base.stats.avg),
    },
    { label: "Acierto", base: winRate(base.stats), variant: winRate(variant.stats), better: null },
    {
      label: "Factor de ganancia",
      base: base.stats.profitFactor === null ? "—" : formatNumber(base.stats.profitFactor, 2, 2),
      variant: variant.stats.profitFactor === null ? "—" : formatNumber(variant.stats.profitFactor, 2, 2),
      better: null,
    },
    {
      label: "Peor racha",
      base: `${base.stats.maxLossStreak} seguidas`,
      variant: `${variant.stats.maxLossStreak} seguidas`,
      better: null,
    },
    {
      label: "Último año, por operación",
      base: formatSignedPct(base.lastYear.avg),
      variant: formatSignedPct(variant.lastYear.avg),
      better: compare(variant.lastYear.avg, base.lastYear.avg),
    },
  ];
  // El mismo portafolio de 10.000 US$: con un filtro hay menos operaciones, y lo que importa es el total y la caída.
  if (base.portfolio && variant.portfolio) {
    rows.push(
      {
        label: "Portafolio de 10.000 US$",
        base: formatSignedPct(base.portfolio.totalReturnPct, 0),
        variant: formatSignedPct(variant.portfolio.totalReturnPct, 0),
        better: compare(variant.portfolio.totalReturnPct, base.portfolio.totalReturnPct),
      },
      {
        label: "Peor caída del portafolio",
        base: formatDrawdown(base.portfolio.maxDrawdownPct, 0),
        variant: formatDrawdown(variant.portfolio.maxDrawdownPct, 0),
        better: compare(variant.portfolio.maxDrawdownPct, base.portfolio.maxDrawdownPct, false),
      },
    );
  }
  return (
    <Panel className="space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <p className="text-sm text-ink-2">{description}</p>
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-ink-3">
            <tr className="border-b border-rule">
              <th scope="col" className="py-2 pr-3 font-normal">
                <span className="sr-only">Cifra</span>
              </th>
              <th scope="col" className="px-3 py-2 text-right font-normal">
                Como está
              </th>
              <th scope="col" className="py-2 pl-3 text-right font-normal">
                Con la opción
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-rule last:border-b-0">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-ink-3">
                  {row.label}
                </th>
                <td className="px-3 py-2 text-right whitespace-nowrap text-ink-2 tabular-nums">{row.base}</td>
                <td
                  className={cn(
                    "py-2 pl-3 text-right font-medium whitespace-nowrap tabular-nums",
                    row.better === null ? "text-ink" : row.better ? "text-bull" : "text-bear",
                  )}
                >
                  {row.variant}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p
        className={cn(
          "rounded-lg border-l-2 bg-inset px-4 py-3 text-sm text-ink-2",
          verdict.tone === "bull" ? "border-bull" : verdict.tone === "bear" ? "border-bear" : "border-rule-strong",
        )}
      >
        {verdict.text}
      </p>
    </Panel>
  );
}

function TradeRow({ trade }: { trade: BacktestTrade }) {
  return (
    <tr className="border-b border-rule last:border-b-0">
      <td className="py-2 pr-3 whitespace-nowrap text-ink-2">{dayFormat.format(trade.entryTime)}</td>
      <td className="px-3 py-2">
        <DirectionBadge direction={trade.direction} />
      </td>
      <td className="px-3 py-2 text-right whitespace-nowrap text-ink-2 tabular-nums">
        {formatPrice(trade.entryPrice)} → {formatPrice(trade.exitPrice)}
      </td>
      <td className="px-3 py-2 text-ink-3">
        {REASON[trade.reason]} · {trade.bars} {trade.bars === 1 ? "día" : "días"}
      </td>
      <td className={cn("py-2 pl-3 text-right font-medium tabular-nums", trade.returnPct > 0 ? "text-bull" : "text-bear")}>
        {formatSignedPct(trade.returnPct, 1)}
      </td>
    </tr>
  );
}

export default async function StrategyPage({ params, searchParams }: PageProps<"/panel/estrategias/[id]">) {
  await requireUser();
  const { id } = await params;
  if (!isStrategyId(id)) notFound();
  const info = STRATEGIES[id];
  const query = await searchParams;
  const requested = typeof query.moneda === "string" ? query.moneda.toUpperCase() : null;

  const [report, market] = await Promise.all([getStrategyReport(), getMarketOverview()]);
  const summary = report?.summaries.find((s) => s.strategy === id) ?? null;
  const runs = report ? await getStrategyRuns(report.snapshotId, { strategy: id }) : [];
  const signals = report?.signals.filter((s) => s.strategy === id) ?? [];
  const images = new Map((market?.universe ?? []).map((c) => [c.symbol, c.image]));

  const sortedRuns = [...runs].sort((a, b) => b.stats.trades - a.stats.trades);
  const selected =
    sortedRuns.find((r) => r.baseAsset === requested) ??
    sortedRuns.find((r) => signals.some((s) => s.accepted && s.symbol === r.symbol)) ??
    sortedRuns.find((r) => signals.some((s) => s.symbol === r.symbol)) ??
    sortedRuns.find((r) => r.symbol === "BTCUSDT") ??
    sortedRuns[0] ??
    null;
  const closes = selected ? await getDailyCloses(selected.symbol, 540) : [];
  const selectedSignal = selected ? signals.find((s) => s.symbol === selected.symbol) : undefined;

  return (
    <div className="space-y-8">
      <Link href="/panel/estrategias" className="inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ChevronLeft />
        Estrategias
      </Link>

      <header className="animate-fade-up space-y-2">
        <p className="text-sm text-ink-3">{info.style}</p>
        <h1 className="flex flex-wrap items-center gap-3 text-3xl font-bold tracking-tight text-ink">
          {info.name}
          {summary && <EvidenceBadge level={summary.evidence} className="text-sm" />}
        </h1>
        <p className="max-w-2xl text-base text-ink-2">{info.summary}</p>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Panel className="space-y-4 p-5">
            <h2 className="text-lg font-semibold text-ink">Las reglas</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {(["long", "short"] as const).map((direction) => (
                <div key={direction} className="space-y-2 rounded-lg border border-rule bg-inset p-4">
                  <DirectionBadge direction={direction} />
                  <ol className="space-y-1.5 text-sm text-ink-2">
                    {info[direction].map((rule, i) => (
                      <li key={rule} className="flex gap-2">
                        <span className="text-ink-3 tabular-nums">{i + 1}.</span>
                        {rule}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold text-ink">Cómo sale</p>
              <ul className="space-y-1.5 text-sm text-ink-2">
                {exitLines(info.exits).map((line) => (
                  <li key={line} className="flex gap-2">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-ink-3" aria-hidden />
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          </Panel>

          {summary ? (
            <Panel className="space-y-5 p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-lg font-semibold text-ink">Resultado en las {summary.coins} monedas</h2>
                <p className="text-xs text-ink-3">Con comisiones y funding, sin apalancamiento</p>
              </div>
              <StrategyStatGrid stats={summary.stats} />
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-rule pt-4 text-sm sm:grid-cols-3">
                <div className="space-y-0.5">
                  <dt className="text-xs text-ink-3" title="Cuántas veces lo arriesgado gana en promedio cada operación">
                    Esperanza en R
                  </dt>
                  <dd className="font-semibold text-ink tabular-nums">
                    {summary.stats.expectancyR === null ? "—" : `${formatNumber(summary.stats.expectancyR, 2)} R`}
                  </dd>
                </div>
                <div className="space-y-0.5">
                  <dt className="text-xs text-ink-3" title="Duración promedio de una operación">
                    Duración promedio
                  </dt>
                  <dd className="font-semibold text-ink tabular-nums">
                    {summary.stats.avgBars === null ? "—" : `${formatNumber(summary.stats.avgBars, 1)} días`}
                  </dd>
                </div>
                <div className="space-y-0.5">
                  <dt className="text-xs text-ink-3" title="Comprar y mantener las mismas monedas en el mismo período">
                    Comprar y mantener
                  </dt>
                  <dd className="font-semibold text-ink tabular-nums">{formatSignedPct(summary.buyHoldMedianPct, 0)} la moneda típica</dd>
                </div>
              </dl>
              <div className="space-y-2">
                <p className="text-xs font-medium text-ink-2">Cómo terminaron las operaciones</p>
                <ExitReasonBar byReason={summary.stats.byReason} byReasonTotal={summary.stats.byReasonTotal} />
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium text-ink-2">Promedio por operación en cada año</p>
                <YearBars years={summary.years} />
              </div>
            </Panel>
          ) : (
            <Panel className="p-5 text-sm text-ink-2">Esta estrategia todavía no tiene una prueba guardada. Aparece con el próximo briefing.</Panel>
          )}

          {summary?.portfolio && <PortfolioPanel portfolio={summary.portfolio} />}

          {summary?.sensitivity && summary.sensitivity.length > 0 && (
            <Panel className="space-y-4 p-5">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-ink">¿Gana sólo con estos números?</h2>
                <p className="text-sm text-ink-2">
                  La misma prueba con el stop y el objetivo un 25% más cerca o más lejos. Una estrategia que sólo gana con sus números
                  exactos probablemente quedó ajustada al pasado, y eso suele fallar en el futuro.
                </p>
              </div>
              <SensitivityGrid cells={summary.sensitivity} exits={info.exits} />
            </Panel>
          )}

          {summary?.significance && (
            <LuckPanel significance={summary.significance} shuffle={summary.shuffle} outliers={summary.outliers} trades={summary.stats.trades} />
          )}

          {summary?.shrinkingTarget && (
            <VariantPanel
              name={info.name}
              title="¿Y si pide menos ganancia con el tiempo?"
              description={`La misma prueba con el objetivo que se acerca: desde el día ${formatNumber(Math.round(info.exits.maxBars / 3), 0)} alcanza con la mitad del camino al objetivo y desde el día ${formatNumber(Math.round((2 * info.exits.maxBars) / 3), 0)}, con salir sin pérdida. Puedes elegirlo al abrir una operación, en «Cerrar si pasa mucho tiempo».`}
              base={{ stats: summary.stats, lastYear: summary.lastYear, portfolio: summary.portfolio }}
              variant={summary.shrinkingTarget}
            />
          )}

          {summary?.partialTakeProfit && (
            <VariantPanel
              name={info.name}
              title="¿Y si toma la mitad al ganar lo que arriesga?"
              description="La misma prueba cerrando la mitad de la posición al ganar lo mismo que arriesga (1R) y dejando el resto, con el stop en la entrada, hasta sus salidas normales (las salidas por etapas de Hummingbot o Superalgos). Puedes elegirlo al abrir una operación."
              base={{ stats: summary.stats, lastYear: summary.lastYear, portfolio: summary.portfolio }}
              variant={summary.partialTakeProfit}
            />
          )}

          {summary?.btcFilter && (
            <VariantPanel
              name={info.name}
              title="¿Y si sólo opera a favor de BTC?"
              description="La misma prueba tomando sólo las señales que van con el mercado: longs cuando BTC está sobre su media de 200 días y shorts cuando está bajo ella. En cripto, cuando BTC cae casi todo cae con él (es la idea de los «informative pairs» de freqtrade)."
              base={{ stats: summary.stats, lastYear: summary.lastYear, portfolio: summary.portfolio }}
              variant={summary.btcFilter}
              explainWins={false}
            />
          )}

          {sortedRuns.length > 0 && (
            <section aria-labelledby="por-moneda" className="space-y-4">
              <SectionHeading
                id="por-moneda"
                title="En cada moneda"
                description="Reinvirtiendo todo en cada operación, sin apalancamiento. Elige una moneda para ver sus operaciones en el gráfico."
              />
              <Panel className="relative overflow-x-auto">
                <table className="w-full min-w-[40rem] text-sm">
                  <thead className="text-left text-xs text-ink-3">
                    <tr className="border-b border-rule">
                      <th scope="col" className="px-4 py-2 font-normal">Moneda</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">Ops</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">Acierto</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">Prom./op.</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">Total</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">Peor caída</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">Comprar y mantener</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRuns.map((run) => {
                      const active = run.symbol === selected?.symbol;
                      return (
                        <tr key={run.symbol} className={cn("border-b border-rule last:border-b-0", active && "bg-gold/8")}>
                          <th scope="row" className="px-4 py-2.5 text-left font-medium">
                            <Link
                              href={`/panel/estrategias/${id}?moneda=${run.baseAsset}#grafico`}
                              scroll={false}
                              aria-current={active ? "true" : undefined}
                              className="flex items-center gap-2 text-ink hover:text-gold"
                            >
                              <CoinIcon symbol={run.symbol} image={images.get(run.symbol) ?? null} size={20} />
                              {run.baseAsset}
                              {signals.some((s) => s.symbol === run.symbol) && <span className="text-xs font-medium text-gold">señal hoy</span>}
                            </Link>
                          </th>
                          <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">{run.stats.trades}</td>
                          <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">
                            {run.stats.winRatePct === null ? "—" : `${formatNumber(run.stats.winRatePct, 0)}%`}
                          </td>
                          <td className={cn("px-3 py-2.5 text-right tabular-nums", (run.stats.avg ?? 0) >= 0 ? "text-bull" : "text-bear")}>
                            {formatSignedPct(run.stats.avg, 1)}
                          </td>
                          <td className={cn("px-3 py-2.5 text-right tabular-nums", run.compounded.totalReturnPct >= 0 ? "text-bull" : "text-bear")}>
                            {formatSignedPct(run.compounded.totalReturnPct, 0)}
                          </td>
                          <td className="px-3 py-2.5 text-right text-ink-2 tabular-nums">{formatDrawdown(run.compounded.maxDrawdownPct, 0)}</td>
                          <td className={cn("px-3 py-2.5 text-right tabular-nums", run.buyHoldPct >= 0 ? "text-bull" : "text-bear")}>
                            {formatSignedPct(run.buyHoldPct, 0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Panel>
            </section>
          )}

          {selected && (
            <Panel id="grafico" className="scroll-mt-32 space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-semibold text-ink">
                  <CoinIcon symbol={selected.symbol} image={images.get(selected.symbol) ?? null} size={24} />
                  Cómo habría operado en {selected.baseAsset}
                </h2>
                <EvidenceBadge level={selected.evidence} />
              </div>
              {closes.length > 1 ? (
                <>
                  <div className="sm:hidden">
                    <BacktestChart closes={closes} trades={selected.trades} symbol={selected.symbol} signal={selectedSignal} width={400} />
                  </div>
                  <div className="hidden sm:block">
                    <BacktestChart closes={closes} trades={selected.trades} symbol={selected.symbol} signal={selectedSignal} />
                  </div>
                </>
              ) : (
                <p className="text-sm text-ink-3">Binance no respondió: el gráfico aparece al recargar.</p>
              )}
              <StrategyStatGrid stats={selected.stats} />
              {selected.trades.length > 0 && (
                <details className="group">
                  <summary className="cursor-pointer text-sm font-medium text-ink-2 hover:text-ink">
                    Últimas {Math.min(12, selected.trades.length)} operaciones
                  </summary>
                  <div className="relative mt-3 overflow-x-auto">
                    <table className="w-full min-w-[32rem] text-sm">
                      <tbody>
                        {selected.trades
                          .slice(-12)
                          .reverse()
                          .map((trade) => (
                            <TradeRow key={`${trade.entryTime}-${trade.direction}`} trade={trade} />
                          ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </Panel>
          )}
        </div>

        <aside className="space-y-4 lg:sticky lg:top-20">
          <Panel className="space-y-3 p-5 text-sm">
            <div className="space-y-1">
              <p className="font-semibold text-ink">Cuándo funciona</p>
              <p className="text-ink-2">{info.worksWhen}</p>
            </div>
            <div className="space-y-1">
              <p className="font-semibold text-ink">Cuándo falla</p>
              <p className="text-ink-2">{info.failsWhen}</p>
            </div>
            <div className="space-y-1.5 border-l-2 border-gold pl-3">
              <p className="text-xs font-medium text-gold">Para aprender</p>
              <p className="text-ink-2">{info.lesson}</p>
            </div>
          </Panel>
          <Panel className="overflow-hidden">
            <PanelHeader title="Señales de hoy" />
            {signals.length === 0 ? (
              <p className="p-4 text-sm text-ink-3">Hoy no da señal en ninguna moneda.</p>
            ) : (
              <ul>
                {signals.map((s) => (
                  <li key={s.symbol} className="space-y-1 border-b border-rule px-4 py-3 text-sm last:border-b-0">
                    <p className="flex items-center gap-2">
                      <span className="font-semibold text-ink">{s.baseAsset}</span>
                      <DirectionBadge direction={s.direction} />
                      <span className={cn("ml-auto text-xs font-medium", s.accepted ? "text-bull" : "text-ink-3")}>
                        {s.accepted ? "Idea del día" : "Descartada"}
                      </span>
                    </p>
                    {!s.accepted && <p className="text-xs text-ink-3">{s.rejection}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </aside>
      </div>
    </div>
  );
}

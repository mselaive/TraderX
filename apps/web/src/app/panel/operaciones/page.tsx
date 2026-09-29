import { ANALYSIS_MODES, STRATEGIES, isWithinTolerance, type AnalysisMode, type ExcursionSummary, type OutcomeStatus } from "@tradex/core";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CoinIcon } from "@/components/coin-icon";
import { EvidenceBadge } from "@/components/evidence-badge";
import { ChevronDown, Shield } from "@/components/icons";
import { Sparkline } from "@/components/sparkline";
import { Change, DirectionBadge, PageHeader, Panel, RiskMeter, SectionHeading, buttonStyles, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccount, getDecisions, getMarketOverview, type AnalyzedCoin, type CoinQuote, type IdeaRow } from "@/lib/data";
import { formatDrawdown, formatNumber, formatPrice, formatSignedPct, formatSignedUsd, formatUsd } from "@/lib/format";
import { distancePct, ideaEntry } from "@/lib/idea-risk";
import { MODE_DESCRIPTION, MODE_LABEL, closeReasonLabel } from "@/lib/labels";
import {
  getLimitOrders,
  getMyPortfolioIds,
  getPersonalPortfolioId,
  getProtectionStatus,
  getTodayOperations,
  getTraderStats,
  syncPortfoliosSafely,
  type PositionRow,
  type TraderStats,
} from "@/lib/portfolio";
import { getTradeNotes, type TradeNote } from "@/lib/journal";
import { getOutcomesFor } from "@/lib/outcomes";
import { parseStrategyMeta } from "@/lib/strategies";
import { ClosePositionButton } from "../close-position";
import { JournalNote } from "../journal-note";
import { LimitOrderRow, PositionExtras } from "../order-rows";
import { getMarkPrices } from "@tradex/portfolio";
import { getPriceAlerts } from "@/lib/alerts";
import { PriceAlerts } from "../price-alerts";

export const metadata: Metadata = { title: "Operaciones" };

const BIAS_SHORT = { alcista: "alcista", bajista: "bajista", neutral: "neutral" } as const;

function modeHref(mode: AnalysisMode, preferred: AnalysisMode): string {
  return mode === preferred ? "/panel/operaciones" : `/panel/operaciones?modo=${mode}`;
}

function TodayOperation({ position, coin, note, timeZone }: { position: PositionRow; coin?: CoinQuote; note: TradeNote | null; timeZone: string }) {
  const base = position.symbol.replace(/USDT$/, "");
  const open = position.status === "abierta";
  // Abierta con toma parcial: lo abierto más la mitad ya tomada (cerrada, el resultado ya la incluye).
  const pnl = open ? Number(position.unrealized_pnl) + (position.partial_taken_at ? Number(position.partial_pnl ?? 0) : 0) : Number(position.realized_pnl ?? 0);
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3 last:border-b-0">
      <span className="space-y-1">
        <span className="flex items-center gap-2.5">
          <CoinIcon symbol={position.symbol} image={coin?.image} size={24} />
          <span className="font-semibold text-ink">{base}</span>
          <DirectionBadge direction={position.direction} />
          <span className="text-xs text-ink-2 tabular-nums">{position.leverage}x</span>
        </span>
        <PositionExtras position={position} timeZone={timeZone} className="pl-8" />
      </span>
      <span className="flex items-center gap-4">
        <span className="text-right text-xs text-ink-3">
          {open ? "Abierta" : closeReasonLabel(position.close_reason)}
          <span className={cn("block text-sm font-medium tabular-nums", pnl > 0 ? "text-bull" : pnl < 0 ? "text-bear" : "text-ink-2")}>
            {formatSignedUsd(pnl)}
          </span>
        </span>
        {open && <ClosePositionButton positionId={position.id} label={`${base} ${position.direction}`} />}
      </span>
      <JournalNote positionId={position.id} note={note} closed={!open} className="basis-full pl-8" />
    </li>
  );
}

/** De dónde sale la idea: una estrategia probada (con su evidencia) o el análisis. */
function IdeaSource({ idea }: { idea: IdeaRow }) {
  const meta = parseStrategyMeta(idea.strategy_meta);
  if (!meta) return <span className="text-xs text-ink-3">Del análisis · sin prueba con el pasado</span>;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
      <span>
        {meta.origin === "propia" ? "Estrategia" : "Respaldada por"} <span className="font-medium text-ink">{STRATEGIES[meta.id].name}</span>
      </span>
      <EvidenceBadge level={meta.evidence} />
    </span>
  );
}

/** Cómo va la idea desde que se publicó (lo evalúa el motor cada hora con el precio real). */
function OutcomeLine({ outcome }: { outcome?: { status: OutcomeStatus; resultPct: number | null } }) {
  if (!outcome) return null;
  const value = outcome.resultPct;
  const tone = value === null ? "text-ink-2" : value > 0 ? "text-bull" : value < 0 ? "text-bear" : "text-ink-2";
  const result = <span className={cn("font-medium tabular-nums", tone)}>{formatSignedPct(value, 1)}</span>;
  const text =
    outcome.status === "pendiente" ? (
      "Todavía no llega a la zona de entrada"
    ) : outcome.status === "activa" ? (
      <>Entró y va {result}</>
    ) : outcome.status === "objetivo" ? (
      <>Tocó el objetivo: {result}</>
    ) : outcome.status === "stop" ? (
      <>Tocó el stop: {result}</>
    ) : value === null ? (
      "Venció sin llegar a la entrada"
    ) : (
      <>Cerró por plazo: {result}</>
    );
  return <p className="text-xs text-ink-3">Desde que se publicó: {text}</p>;
}

function OperationCard({
  idea,
  coin,
  bias,
  newsCount,
  added,
  overLimit,
  outcome,
}: {
  idea: IdeaRow;
  coin?: CoinQuote & Partial<AnalyzedCoin>;
  bias: { technical: string; fundamental: string } | null;
  newsCount: number;
  added: boolean;
  overLimit: boolean;
  outcome?: { status: OutcomeStatus; resultPct: number | null };
}) {
  const base = idea.symbol.replace(/USDT$/, "");
  const entry = ideaEntry(idea);
  const target = Number(idea.target_1);
  const stop = Number(idea.stop);
  const rr = distancePct(entry, target) / distancePct(entry, stop);
  const meta = parseStrategyMeta(idea.strategy_meta);
  return (
    <article className="reveal group flex flex-col gap-4 rounded-xl border border-rule bg-panel p-5 transition-[border-color,translate] duration-200 hover:-translate-y-0.5 hover:border-rule-strong">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <CoinIcon symbol={idea.symbol} image={coin?.image} size={36} />
          <div className="space-y-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className="text-lg font-bold text-ink">{base}</span>
              <DirectionBadge direction={idea.direction} />
              <span className="text-sm font-semibold text-gold tabular-nums">{idea.leverage}x</span>
            </p>
            <RiskMeter level={idea.risk_level} score={idea.risk_score} />
          </div>
        </div>
        {coin && (
          <div className="flex flex-col items-end gap-1">
            <Sparkline values={coin.spark24h?.length ? coin.spark24h : coin.closes30} change={coin.change24hPct} width={80} height={26} />
            <span className="text-xs text-ink-3 tabular-nums">
              {formatPrice(coin.lastPrice)} <Change value={coin.change24hPct} />
            </span>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <IdeaSource idea={idea} />
        <OutcomeLine outcome={outcome} />
      </div>
      <p className="line-clamp-3 text-sm text-ink-2">{idea.thesis}</p>

      <dl className="grid grid-cols-3 gap-3 rounded-lg bg-inset p-3 text-xs">
        <div className="space-y-0.5">
          <dt className="text-ink-3">Entrada</dt>
          <dd className="font-medium text-ink tabular-nums">{formatPrice(entry)}</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-ink-3">Objetivo</dt>
          <dd className="font-medium text-bull tabular-nums">+{formatNumber(distancePct(entry, target), 1)}%</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-ink-3">Stop</dt>
          <dd className="font-medium text-bear tabular-nums">−{formatNumber(distancePct(entry, stop), 1)}%</dd>
        </div>
      </dl>

      <ul className="flex flex-wrap gap-1.5 text-xs" aria-label="En qué se basa">
        {meta && meta.pooled.winRatePct !== null && (
          <li className="rounded-md bg-raised px-2 py-1 text-ink-2">
            Acertó {formatNumber(meta.pooled.winRatePct, 0)}% de {formatNumber(meta.pooled.trades, 0)} en la prueba
          </li>
        )}
        {bias && !meta && (
          <>
            <li className="rounded-md bg-raised px-2 py-1 text-ink-2">Técnico {bias.technical}</li>
            <li className="rounded-md bg-raised px-2 py-1 text-ink-2">Fundamental {bias.fundamental}</li>
          </>
        )}
        {newsCount > 0 && (
          <li className="rounded-md bg-raised px-2 py-1 text-ink-2">
            {newsCount} {newsCount === 1 ? "noticia" : "noticias"}
          </li>
        )}
        <li className="rounded-md bg-raised px-2 py-1 text-ink-2">Riesgo/beneficio 1 : {formatNumber(rr, 2)}</li>
      </ul>

      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
        <span className="text-xs">
          {added ? (
            <span className="font-medium text-bull">✓ En tus operaciones de hoy</span>
          ) : overLimit ? (
            <span className="font-medium text-risk-4">Sobre tu límite de riesgo</span>
          ) : (
            <span className="text-ink-3">Dentro de tu límite</span>
          )}
        </span>
        <Link href={`/panel/operaciones/${idea.id}`} className={cn(buttonStyles.primary, "h-9 px-4")}>
          Ver la operación
          <ChevronDown className="size-4 -rotate-90" />
        </Link>
      </div>
    </article>
  );
}

/** Verde o rojo según el valor ya redondeado como se muestra (un "0,0%" no se pinta). */
function toneOf(value: number | null, decimals: number): "bull" | "bear" | undefined {
  const rounded = Number((value ?? 0).toFixed(decimals));
  return rounded > 0 ? "bull" : rounded < 0 ? "bear" : undefined;
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: "bull" | "bear"; hint?: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-ink-3" title={hint}>
        {label}
      </dt>
      <dd className={cn("text-lg font-semibold tabular-nums", tone === "bull" ? "text-bull" : tone === "bear" ? "text-bear" : "text-ink")}>{value}</dd>
    </div>
  );
}

function TraderHistory({ stats }: { stats: TraderStats }) {
  const { money, pct } = stats;
  const total = money.total;
  return (
    <Panel className="space-y-5 p-5">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
        <Stat label="Operaciones cerradas" value={formatNumber(money.trades, 0)} />
        <Stat label="Acierto" value={money.winRatePct === null ? "—" : `${formatNumber(money.winRatePct, 0)}%`} hint="De tus operaciones cerradas, cuántas ganaron" />
        <Stat label="Resultado total" value={formatSignedUsd(total)} tone={toneOf(total, 2)} />
        <Stat
          label="Factor de ganancia"
          value={money.profitFactor === null ? "—" : formatNumber(money.profitFactor, 2)}
          hint="Lo que sumaron tus ganadoras dividido por lo que sumaron tus perdedoras. Sobre 1 vas ganando"
        />
        <Stat label="Promedio por operación" value={formatSignedPct(pct.avg, 1)} tone={toneOf(pct.avg, 1)} hint="En % del margen que pusiste" />
        <Stat label="Peor racha" value={`${money.maxLossStreak} ${money.maxLossStreak === 1 ? "pérdida" : "pérdidas"}`} />
        <Stat label="Peor caída del portafolio" value={formatDrawdown(stats.maxDrawdownPct, 1)} hint="La mayor baja desde un máximo de tu portafolio personal" />
        <Stat
          label="Comisiones pagadas"
          value={formatUsd(stats.fees)}
          hint={`Además, el funding sumó ${formatSignedUsd(stats.funding)} (se cobra o se paga cada 8 horas mientras la posición está abierta)`}
        />
      </dl>
      {stats.bySource.length > 0 && (
        <div className="space-y-2 border-t border-rule pt-4">
          <p className="text-xs font-medium text-ink-2">Cómo te fue según de dónde salió la idea</p>
          <ul className="space-y-1.5 text-sm">
            {stats.bySource.map((source) => (
              <li key={source.key} className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-ink-2">{source.label}</span>
                <span className="text-xs text-ink-3 tabular-nums">
                  {source.stats.trades} {source.stats.trades === 1 ? "operación" : "operaciones"} ·{" "}
                  {source.stats.winRatePct === null ? "—" : `${formatNumber(source.stats.winRatePct, 0)}% de acierto`} ·{" "}
                  <span className={cn("font-medium", source.stats.total > 0 ? "text-bull" : source.stats.total < 0 ? "text-bear" : "text-ink-2")}>
                    {formatSignedUsd(source.stats.total)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {stats.bySymbol.length > 1 && (
        <div className="space-y-2 border-t border-rule pt-4">
          <p className="text-xs font-medium text-ink-2">Cómo te fue en cada moneda</p>
          <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {stats.bySymbol.slice(0, 10).map((coin) => (
              <li key={coin.symbol} className="flex items-baseline justify-between gap-2">
                <span className="text-ink-2">{coin.symbol.replace(/USDT$/, "")}</span>
                <span className="text-xs text-ink-3 tabular-nums">
                  {coin.stats.trades} · {coin.stats.winRatePct === null ? "—" : `${formatNumber(coin.stats.winRatePct, 0)}%`} ·{" "}
                  <span className={cn("font-medium", coin.stats.total > 0 ? "text-bull" : coin.stats.total < 0 ? "text-bear" : "text-ink-2")}>
                    {formatSignedUsd(coin.stats.total)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          {stats.bySymbol.length > 10 && <p className="text-xs text-ink-3">Y {stats.bySymbol.length - 10} monedas más.</p>}
        </div>
      )}
      {stats.excursions && stats.excursions.trades >= 3 && <Excursions summary={stats.excursions} />}
    </Panel>
  );
}

/** "+1,2R", "−0,6R" o "0R" (el signo, del número ya redondeado). */
function inR(value: number): string {
  const rounded = Number(value.toFixed(1));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${formatNumber(Math.abs(rounded), 1)}R`;
}

/**
 * Cuánto llegaron a ganar y a perder tus operaciones antes de cerrarse (el MFE y el MAE de diarios
 * de trading como Tradervue): si cierras muy pronto, o si las perdedoras iban ganando antes.
 */
function Excursions({ summary }: { summary: ExcursionSummary }) {
  return (
    <div className="space-y-2 border-t border-rule pt-4">
      <p className="text-xs font-medium text-ink-2">Cuánto llegaron a ganar y a perder antes de cerrarse (MFE y MAE)</p>
      <p className="text-sm text-ink-2">
        En tus últimas {summary.trades} operaciones, llegaron a ganar en promedio{" "}
        <span className="font-medium text-bull tabular-nums">{inR(summary.avgMfeR)}</span> y a perder{" "}
        <span className="font-medium text-bear tabular-nums">{inR(summary.avgMaeR)}</span> antes de cerrar en{" "}
        <span className="font-medium text-ink tabular-nums">{inR(summary.avgResultR)}</span>. R es lo que arriesgabas hasta el stop.
      </p>
      {summary.losersReached1R > 0 && (
        <p className="text-sm text-ink-2">
          {summary.losersReached1R} de tus {summary.losers} {summary.losers === 1 ? "operación perdedora llegó" : "operaciones perdedoras llegaron"} a ganar 1R o
          más antes de darse vuelta: con «Stop a la entrada al ganar 1R» habrían cerrado sin pérdida.
        </p>
      )}
      {summary.winnersCapturePct !== null && (
        <p className="text-sm text-ink-2">
          Tus ganadoras se llevaron el {formatNumber(Math.max(0, summary.winnersCapturePct), 0)}% de lo que llegaron a ganar
          {summary.winnersCapturePct < 50 ? ": podrías estar cerrando muy pronto (o el stop móvil devuelve mucho)." : "."}
        </p>
      )}
    </div>
  );
}

export default async function OperationsPage({ searchParams }: PageProps<"/panel/operaciones">) {
  const user = await requireUser();
  const { prefs } = await getAccount(user.id);
  if (!prefs.onboarded_at) redirect("/panel/bienvenida");
  const params = await searchParams;
  const requested = typeof params.modo === "string" ? params.modo : undefined;
  const mode: AnalysisMode = ANALYSIS_MODES.includes(requested as AnalysisMode) ? (requested as AnalysisMode) : prefs.mode;

  const portfolioIds = await getMyPortfolioIds(user.id);
  await syncPortfoliosSafely(portfolioIds);
  const [market, today, limitOrders, protection, personal, alerts] = await Promise.all([
    getMarketOverview(),
    getTodayOperations(user.id, prefs.timezone),
    getLimitOrders(user.id, prefs.timezone),
    getProtectionStatus(user.id, prefs.protections),
    getPersonalPortfolioId(user.id),
    getPriceAlerts(user.id),
  ]);
  // El precio de ahora de cada alerta activa (si Binance no responde, se muestran sin él).
  const alertMarks = alerts.active.length
    ? await getMarkPrices(alerts.active.map((a) => a.symbol)).catch(() => new Map<string, number>())
    : new Map<string, number>();
  const [decisions, stats, notes] = await Promise.all([
    market ? getDecisions(market.snapshotId) : Promise.resolve(null),
    getTraderStats(portfolioIds, personal),
    getTradeNotes(today.map((p) => p.order_id)),
  ]);
  const outcomes = await getOutcomesFor((decisions?.byMode[mode].ideas ?? []).map((i) => i.id));

  const coins = new Map<string, CoinQuote & Partial<AnalyzedCoin>>();
  for (const c of market?.universe ?? []) coins.set(c.symbol, c);
  for (const a of market?.assets ?? []) coins.set(a.symbol, { ...coins.get(a.symbol), ...a });
  const excluded = new Set(prefs.excluded_symbols);
  const ideas = (decisions?.byMode[mode].ideas ?? []).filter((i) => !excluded.has(i.symbol));
  const analyses = new Map((decisions?.analyses ?? []).map((a) => [a.symbol, a]));
  const addedIdeas = new Set([...today.map((p) => p.idea_id), ...limitOrders.filter((o) => o.status === "pendiente").map((o) => o.idea_id)].filter(Boolean));
  const newsFor = (base: string) => {
    const highlighted = market?.headlines.filter((h) => h.symbols.includes(base)).length ?? 0;
    const asset = market?.assets.find((a) => a.baseAsset === base) as (AnalyzedCoin & { news?: unknown[] }) | undefined;
    return highlighted + (asset?.news?.length ?? 0);
  };
  const untilFormat = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: prefs.timezone });

  return (
    <div className="space-y-10">
      <PageHeader
        title="Operaciones del día"
        description="Las ideas de hoy de las estrategias probadas y del análisis de noticias. Ábrelas para ver el porqué, el riesgo y cómo hacerlas en Binance."
        action={
          <nav aria-label="Modo de análisis" className="inline-flex rounded border border-rule bg-panel p-0.5">
            {ANALYSIS_MODES.map((m) => (
              <Link
                key={m}
                href={modeHref(m, prefs.mode)}
                scroll={false}
                aria-current={m === mode ? "page" : undefined}
                className={cn(
                  "flex h-8 items-center rounded-sm px-3 text-sm font-medium transition-colors duration-150",
                  m === mode ? "bg-raised text-gold" : "text-ink-2 hover:text-ink",
                )}
              >
                {MODE_LABEL[m]}
              </Link>
            ))}
          </nav>
        }
      />

      <section aria-labelledby="mis-operaciones" className="space-y-4">
        <SectionHeading
          id="mis-operaciones"
          title="Mis operaciones de hoy"
          description="Se cierran solas si el precio toca el stop, el objetivo o la liquidación, o si se cumple su plazo. Las órdenes límite y stop esperan su precio."
          action={
            <Link href="/panel#balance" className="text-sm font-medium text-gold hover:text-gold-hover">
              Ver mi balance
            </Link>
          }
        />
        {protection.locks.length > 0 && (
          <Panel className={cn("space-y-2 p-4", protection.settings.mode === "bloquear" ? "border-bear/40" : "border-risk-3/40")}>
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Shield className={cn("size-4", protection.settings.mode === "bloquear" ? "text-bear" : "text-risk-3")} />
              Frenos de seguridad activos
            </p>
            <ul className="space-y-1 text-sm text-ink-2">
              {protection.locks.map((lock) => (
                <li key={`${lock.kind}-${lock.symbol}`}>
                  <span className="font-medium text-ink">{lock.title}</span>{" "}
                  {lock.until === null ? (lock.untilText ?? "mientras siga activo") : `hasta el ${untilFormat.format(lock.until)}`}. {lock.detail}
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-3">
              {protection.settings.mode === "bloquear" ? "Mientras duren, no puedes abrir operaciones afectadas." : "Sólo te avisan: puedes operar igual."}{" "}
              <Link href="/panel/preferencias#frenos" className="text-gold hover:text-gold-hover">
                Cambiar los frenos
              </Link>
            </p>
          </Panel>
        )}
        {today.length === 0 && limitOrders.length === 0 ? (
          <Panel className="p-5 text-sm text-ink-2">
            Todavía no agregas ninguna. Abre una idea de abajo y presiona «Agregar a mis operaciones del día».
          </Panel>
        ) : (
          <Panel className="overflow-hidden">
            <ul>
              {limitOrders.map((order) => (
                <LimitOrderRow key={order.id} order={order} image={coins.get(order.symbol)?.image ?? null} timeZone={prefs.timezone} />
              ))}
              {today.map((position) => (
                <TodayOperation
                  key={position.id}
                  position={position}
                  coin={coins.get(position.symbol)}
                  note={position.order_id ? (notes.get(position.order_id) ?? null) : null}
                  timeZone={prefs.timezone}
                />
              ))}
            </ul>
          </Panel>
        )}
      </section>

      <section aria-labelledby="alertas" className="space-y-4">
        <SectionHeading
          id="alertas"
          title="Alertas de precio"
          description="Te aviso cuando una moneda llegue al precio que elijas, aunque no tengas una operación en ella."
        />
        <Panel className="p-5">
          <PriceAlerts
            active={alerts.active.map((a) => ({ ...a, current: alertMarks.get(a.symbol) ?? null, when: null }))}
            recent={alerts.recent.map((a) => ({ ...a, current: null, when: a.triggeredAt ? untilFormat.format(new Date(a.triggeredAt)) : null }))}
            coins={[...new Set((market?.universe ?? []).map((c) => c.symbol.replace(/USDT$/, "")))]}
            telegramConnected={prefs.telegram_chat_id !== null}
          />
        </Panel>
      </section>

      <section aria-labelledby="ideas-hoy" className="space-y-4">
        <SectionHeading
          id="ideas-hoy"
          title={`Ideas de hoy · ${MODE_LABEL[mode]}`}
          description={decisions?.byMode[mode].marketNote || MODE_DESCRIPTION[mode]}
          action={
            <Link href="/panel/estrategias" className="text-sm font-medium text-gold hover:text-gold-hover">
              Ver las estrategias
            </Link>
          }
        />
        {ideas.length === 0 ? (
          <Panel className="p-5 text-sm text-ink-2">No hay ideas en modo {MODE_LABEL[mode].toLowerCase()} hoy. Prueba otro modo.</Panel>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {ideas.map((idea) => {
              const base = idea.symbol.replace(/USDT$/, "");
              const analysis = analyses.get(idea.symbol);
              return (
                <OperationCard
                  key={idea.id}
                  idea={idea}
                  coin={coins.get(idea.symbol)}
                  bias={
                    analysis
                      ? {
                          technical: `${BIAS_SHORT[analysis.technical.bias]} ${analysis.technical.confidence}%`,
                          fundamental: `${BIAS_SHORT[analysis.fundamental.bias]} ${analysis.fundamental.confidence}%`,
                        }
                      : null
                  }
                  newsCount={newsFor(base)}
                  added={addedIdeas.has(idea.id)}
                  overLimit={!isWithinTolerance(idea.risk_level, prefs.max_risk)}
                  outcome={outcomes.get(idea.id)}
                />
              );
            })}
          </div>
        )}
      </section>

      {stats && stats.money.trades > 0 && (
        <section aria-labelledby="historial" className="space-y-4">
          <SectionHeading
            id="historial"
            title="Tu historial como trader"
            description="Las mismas cifras con que se evalúa una estrategia, pero con tus operaciones cerradas (de todos tus portafolios)."
          />
          <TraderHistory stats={stats} />
        </section>
      )}
    </div>
  );
}


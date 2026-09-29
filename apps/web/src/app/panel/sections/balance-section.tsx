import type { DayResult, Direction } from "@tradex/core";
import Link from "next/link";
import { CoinIcon } from "@/components/coin-icon";
import { DailyBars } from "@/components/daily-bars";
import { DirectionBadge, Panel, PanelHeader, SectionHeading, StatTile, buttonStyles, cn } from "@/components/ui";
import { formatNumber, formatPct, formatPrice, formatSignedUsd, formatUsd } from "@/lib/format";
import type { TradeNote } from "@/lib/journal";
import { closeReasonLabel } from "@/lib/labels";
import type { PortfolioOverview, PositionRow } from "@/lib/portfolio";
import { ClosePositionButton } from "../close-position";
import { EquityChart } from "../equity-chart";
import { JournalNote } from "../journal-note";
import { LimitOrderRow, PositionExtras } from "../order-rows";

function pctOf(part: number, whole: number): number {
  return whole === 0 ? 0 : (part / whole) * 100;
}

/** Porcentaje con signo; con 2 decimales si es chico, para no mostrar "-0%". */
function pctText(value: number): string {
  const rounded = Math.abs(value) < 0.005 ? 0 : value;
  return formatPct(rounded, Math.abs(rounded) < 1 ? 2 : 1, true);
}

/** Distancia hasta la liquidación desde el último precio, en % (positivo = todavía lejos). */
function liquidationDistance(position: PositionRow): number | null {
  const liq = position.liquidation_price === null ? null : Number(position.liquidation_price);
  const price = Number(position.last_price ?? position.entry_price);
  if (liq === null || price <= 0) return null;
  return ((position.direction === "long" ? price - liq : liq - price) / price) * 100;
}

function Money({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("tabular-nums", value > 0 ? "text-bull" : value < 0 ? "text-bear" : "text-ink-2", className)}>
      {formatSignedUsd(value)}
    </span>
  );
}

function PositionItem({
  position,
  image,
  portfolioLabel,
  note,
  timeZone,
}: {
  position: PositionRow;
  image: string | null;
  portfolioLabel: string | null;
  note: TradeNote | null;
  timeZone: string;
}) {
  const base = position.symbol.replace(/USDT$/, "");
  // Con toma parcial, el resultado suma la mitad ya tomada, en % de lo que se puso (como en Telegram).
  const partialPnl = position.partial_taken_at ? Number(position.partial_pnl ?? 0) : 0;
  const pnl = Number(position.unrealized_pnl) + partialPnl;
  const margin = Number(position.margin) + Number(position.margin_released ?? 0);
  const distance = liquidationDistance(position);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b border-rule px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto]">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <CoinIcon symbol={position.symbol} image={image} size={24} />
        <span className="text-sm font-semibold text-ink">{base}</span>
        <DirectionBadge direction={position.direction as Direction} />
        <span className="text-xs text-ink-2 tabular-nums">{position.leverage}x</span>
        {portfolioLabel && <span className="rounded-sm bg-raised px-1.5 py-0.5 text-xs text-ink-3">{portfolioLabel}</span>}
      </div>
      <div className="text-right md:col-start-5 md:row-start-1">
        <ClosePositionButton positionId={position.id} label={`${base} ${position.direction}`} />
      </div>
      <dl className="col-span-2 grid grid-cols-3 gap-3 text-xs md:col-span-1 md:contents">
        <div className="space-y-0.5">
          <dt className="text-ink-3">Margen</dt>
          <dd className="text-sm text-ink tabular-nums">{formatUsd(margin)}</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-ink-3">Entrada → ahora</dt>
          <dd className="text-sm text-ink tabular-nums">
            {formatPrice(Number(position.entry_price))} → {formatPrice(Number(position.last_price ?? position.entry_price))}
          </dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-ink-3">Resultado</dt>
          <dd className="text-sm font-medium">
            <Money value={pnl} /> <span className="text-xs text-ink-3 tabular-nums">({pctText(pctOf(pnl, margin))})</span>
          </dd>
        </div>
      </dl>
      <p className="col-span-2 text-xs text-ink-3 md:col-span-5 md:row-start-2">
        {position.stop !== null && <>Stop {formatPrice(Number(position.stop))} · </>}
        {position.target !== null && <>Objetivo {formatPrice(Number(position.target))} · </>}
        {distance === null ? (
          "Sin liquidación"
        ) : (
          <span className={cn(distance < 5 && "font-medium text-risk-4")}>
            Liquidación en {formatPrice(Number(position.liquidation_price))} ({formatNumber(distance, 1)}% de distancia)
          </span>
        )}
      </p>
      <PositionExtras position={position} timeZone={timeZone} className="col-span-2 md:col-span-5 md:row-start-3" />
      <JournalNote positionId={position.id} note={note} closed={false} className="col-span-2 md:col-span-5 md:row-start-4" />
    </li>
  );
}

export function BalanceSection({
  portfolio,
  daily,
  notes,
  images,
  timeZone,
}: {
  portfolio: PortfolioOverview;
  /** Resultado de cada uno de los últimos días (el mismo de /semana en Telegram). */
  daily: DayResult[];
  /** El diario de cada operación, por la orden que la abrió. */
  notes: Map<string, TradeNote>;
  images: Map<string, string | null>;
  timeZone: string;
}) {
  const { personal, leagues, open, closed, pending, history } = portfolio;
  const change = personal.equity - personal.initial;
  const labels = new Map(leagues.map((l) => [l.id, l.leagueName ? `Liga ${l.leagueName}` : "Liga"]));

  return (
    <section id="balance" aria-labelledby="balance-titulo" className="scroll-mt-32 space-y-4">
      <SectionHeading
        id="balance-titulo"
        title="Tu balance"
        description={`Tu portafolio personal con dinero simulado. Empezaste con ${formatUsd(personal.initial)}.`}
      />

      <Panel className="reveal grid gap-6 p-5 sm:p-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="space-y-5">
          <div className="space-y-1">
            <p className="text-xs text-ink-3">Valor total</p>
            <p className="text-4xl font-semibold tracking-tight text-ink sm:text-5xl">{formatUsd(personal.equity)}</p>
            <p className="text-sm">
              <Money value={change} className="font-medium" />{" "}
              <span className="text-ink-3">
                ({pctText(pctOf(change, personal.initial))}) desde el inicio
              </span>
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 border-t border-rule pt-4">
            <StatTile label="Disponible" value={formatUsd(personal.cash)} />
            <StatTile label="En posiciones" value={formatUsd(personal.marginUsed)} />
            <StatTile label="Resultado abierto" value={<Money value={personal.unrealizedPnl} />} />
            <StatTile label="Posiciones abiertas" value={open.filter((p) => p.portfolio_id === personal.id).length} />
          </div>
          {leagues.length > 0 && (
            <div className="space-y-2 border-t border-rule pt-4">
              <p className="text-xs font-medium text-ink-2">En tus ligas</p>
              <ul className="space-y-1.5 text-sm">
                {leagues.map((league) => (
                  <li key={league.id}>
                    <Link
                      href={`/panel/ligas/${league.leagueId}`}
                      className="flex items-baseline justify-between gap-3 rounded px-1 py-0.5 hover:bg-raised"
                    >
                      <span className="truncate text-ink-2">{league.leagueName}</span>
                      <span className="shrink-0 text-ink tabular-nums">
                        {formatUsd(league.equity)}{" "}
                        <Money value={league.equity - league.initial} className="text-xs" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-3">
          <p className="text-sm font-semibold text-ink">Cómo se movió tu portafolio</p>
          <EquityChart points={history} initial={personal.initial} timeZone={timeZone} />
          <DailyBars days={daily} className="border-t border-rule pt-4" />
        </div>
      </Panel>

      <Panel className="reveal overflow-hidden">
        <PanelHeader
          title="Posiciones abiertas"
          description="Se revisan solas: si el precio toca el stop, el objetivo o la liquidación, se cierran a ese precio."
        />
        {open.length === 0 ? (
          <div className="flex flex-col items-start gap-3 p-5">
            <p className="text-sm text-ink-2">
              No tienes posiciones abiertas. Elige una idea en Decisiones, ábrela con dinero simulado y mira cómo le va.
            </p>
            <Link href="#decisiones" className={buttonStyles.secondary}>
              Ver las decisiones de hoy
            </Link>
          </div>
        ) : (
          <ul>
            {open.map((position) => (
              <PositionItem
                key={position.id}
                position={position}
                image={images.get(position.symbol) ?? null}
                portfolioLabel={labels.get(position.portfolio_id) ?? null}
                note={position.order_id ? (notes.get(position.order_id) ?? null) : null}
                timeZone={timeZone}
              />
            ))}
          </ul>
        )}
        {pending.some((o) => o.order_type !== "mercado") && (
          <ul className="border-t border-rule">
            {pending
              .filter((o) => o.order_type !== "mercado")
              .map((order) => (
                <LimitOrderRow key={order.id} order={order} image={images.get(order.symbol) ?? null} timeZone={timeZone} />
              ))}
          </ul>
        )}
        {pending.some((o) => o.order_type === "mercado") && (
          <p className="border-t border-rule px-4 py-3 text-xs text-ink-3">
            {pending.filter((o) => o.order_type === "mercado").length === 1
              ? "1 orden espera"
              : `${pending.filter((o) => o.order_type === "mercado").length} órdenes esperan`}{" "}
            el precio de Binance para ejecutarse.
          </p>
        )}
      </Panel>

      {closed.length > 0 && (
        <Panel className="reveal overflow-hidden">
          <PanelHeader title="Cerradas hace poco" />
          <ul>
            {closed.map((position) => {
              const pnl = Number(position.realized_pnl ?? 0);
              return (
                <li
                  key={position.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-rule px-4 py-2.5 text-sm last:border-b-0"
                >
                  <span className="flex items-center gap-2">
                    <CoinIcon symbol={position.symbol} image={images.get(position.symbol)} size={20} />
                    <span className="font-semibold text-ink">{position.symbol.replace(/USDT$/, "")}</span>
                    <DirectionBadge direction={position.direction as Direction} />
                    <span className="text-xs text-ink-3">
                      {closeReasonLabel(position.close_reason)}
                    </span>
                  </span>
                  <span className="text-right">
                    <Money value={pnl} className="font-medium" />
                    <span className="block text-xs text-ink-3 tabular-nums">Comisiones {formatUsd(Number(position.fees))}</span>
                  </span>
                  <JournalNote
                    positionId={position.id}
                    note={position.order_id ? (notes.get(position.order_id) ?? null) : null}
                    closed
                    className="basis-full"
                  />
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </section>
  );
}

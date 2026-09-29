import { partialPrice, partialUsable, type Direction } from "@tradex/core";
import { parseExitPlan } from "@tradex/portfolio";
import type { ReactNode } from "react";
import { CoinIcon } from "@/components/coin-icon";
import { Clock, StopUp, Target } from "@/components/icons";
import { DirectionBadge, cn } from "@/components/ui";
import { nextTargetStep } from "@/lib/exit-plans";
import { formatPrice, formatSignedUsd } from "@/lib/format";
import { ORDER_STATUS_LABEL } from "@/lib/labels";
import type { OrderRow, PositionRow } from "@/lib/portfolio";
import { CancelOrderButton } from "./cancel-order";

const timeFormat = (timeZone: string) => new Intl.DateTimeFormat("es", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone });

/** Una orden límite o stop: esperando su precio (con Cancelar), vencida o cancelada. */
export function LimitOrderRow({ order, image, timeZone }: { order: OrderRow; image: string | null; timeZone: string }) {
  const base = order.symbol.replace(/USDT$/, "");
  const waiting = order.status === "pendiente";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3 last:border-b-0">
      <span className="flex items-center gap-2.5">
        <CoinIcon symbol={order.symbol} image={image} size={24} />
        <span className="font-semibold text-ink">{base}</span>
        <DirectionBadge direction={order.direction as Direction} />
        <span className="text-xs text-ink-2 tabular-nums">{order.leverage}x</span>
      </span>
      <span className="flex items-center gap-4">
        <span className="text-right text-xs text-ink-3">
          <span className={cn("flex items-center justify-end gap-1 font-medium", waiting ? "text-gold" : "text-ink-2")}>
            <Clock className="size-3.5" />
            {waiting
              ? order.order_type === "stop"
                ? `Si ${order.direction === "long" ? "sube" : "baja"} a ${formatPrice(Number(order.limit_price))}`
                : `Límite en ${formatPrice(Number(order.limit_price))}`
              : ORDER_STATUS_LABEL[order.status]}
          </span>
          {waiting && order.expires_at && <span className="block">Vence el {timeFormat(timeZone).format(new Date(order.expires_at))}</span>}
          {!waiting && order.reject_reason && <span className="block max-w-56">{order.reject_reason}</span>}
          {!waiting && order.status === "cancelada" && !order.reject_reason && <span className="block">La cancelaste antes de que llegara el precio</span>}
        </span>
        {waiting && <CancelOrderButton orderId={order.id} label={`${base} ${order.direction}`} />}
      </span>
    </li>
  );
}

/** Lo que pasó después de abrir: stop movido, objetivo acercado, funding cobrado y cierre por plazo. */
export function PositionExtras({ position, timeZone, className }: { position: PositionRow; timeZone: string; className?: string }) {
  const stop = position.stop === null ? null : Number(position.stop);
  const initial = position.initial_stop === null ? null : Number(position.initial_stop);
  const moved = stop !== null && initial !== null && stop !== initial;
  const target = position.target === null ? null : Number(position.target);
  const initialTarget = position.initial_target === null ? target : Number(position.initial_target);
  const targetMoved = target !== null && initialTarget !== null && target !== initialTarget;
  const funding = Number(position.funding ?? 0);
  const open = position.status === "abierta";
  const plan = parseExitPlan(position.exit_plan);
  const steps = open ? plan?.targetSteps : null;
  const upcoming =
    steps && target !== null && initialTarget !== null
      ? nextTargetStep(
          {
            direction: position.direction as Direction,
            entryPrice: Number(position.entry_price),
            target,
            initialTarget,
            openedAt: new Date(position.opened_at).getTime(),
          },
          steps,
        )
      : null;
  const items: Array<{ key: string; node: ReactNode }> = [];
  if (moved && open) {
    const atEntry = Math.abs(stop - Number(position.entry_price)) / Number(position.entry_price) < 0.002;
    items.push({
      key: "stop",
      node: (
        <span className="inline-flex items-center gap-1 text-ink-2">
          <StopUp className="size-3.5 text-gold" />
          {atEntry ? "Stop en la entrada: ya no pierde" : `Stop movido a ${formatPrice(stop)}`}
        </span>
      ),
    });
  }
  if (targetMoved && open) {
    items.push({
      key: "objetivo",
      node: (
        <span className="inline-flex items-center gap-1 text-ink-2">
          <Target className="size-3.5 text-bull" />
          Objetivo acercado a {formatPrice(target)}
        </span>
      ),
    });
  }
  // Toma parcial: la que falta (en una abierta) o la que ya se tomó (el resultado ya la incluye).
  if (position.partial_taken_at) {
    const partialPnl = Number(position.partial_pnl ?? 0);
    items.push({
      key: "parcial",
      node: (
        <span className="inline-flex items-center gap-1 text-ink-2">
          <Target className="size-3.5 text-bull" />
          Tomó la mitad en {formatPrice(Number(position.partial_price))}:{" "}
          <span className={cn("tabular-nums", partialPnl >= 0 ? "text-bull" : "text-bear")}>{formatSignedUsd(partialPnl)}</span>
        </span>
      ),
    });
  } else if (open && plan?.partial) {
    // El precio sale de la entrada real (si es a 1R) y deja de servir si el objetivo se acercó más allá.
    const entry = Number(position.entry_price);
    const direction = position.direction as Direction;
    const price = partialPrice(plan.partial, direction, entry, initial);
    if (price !== null && partialUsable(direction, entry, target, price)) {
      items.push({
        key: "parcial",
        node: <span className="text-ink-3">Toma la mitad en {formatPrice(price)} y el resto sigue con el stop en la entrada</span>,
      });
    }
  }
  if (upcoming) {
    items.push({
      key: "escalon",
      node: (
        <span className="text-ink-3">
          El {timeFormat(timeZone).format(new Date(upcoming.at))} el objetivo se acerca a {formatPrice(upcoming.target)}
        </span>
      ),
    });
  }
  if (funding !== 0) {
    items.push({
      key: "funding",
      node: (
        <span className="text-ink-3">
          Funding <span className={cn("tabular-nums", funding > 0 ? "text-bull" : "text-bear")}>{formatSignedUsd(funding)}</span>
        </span>
      ),
    });
  }
  if (open && position.max_hold_until) {
    items.push({ key: "plazo", node: <span className="text-ink-3">Cierra por plazo el {timeFormat(timeZone).format(new Date(position.max_hold_until))}</span> });
  }
  if (items.length === 0) return null;
  return (
    <span className={cn("flex flex-wrap gap-x-3 gap-y-1 text-xs", className)}>
      {items.map((item) => (
        <span key={item.key}>{item.node}</span>
      ))}
    </span>
  );
}

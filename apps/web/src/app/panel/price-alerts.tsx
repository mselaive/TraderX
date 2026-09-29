"use client";

import { useActionState, useId } from "react";
import { Bell, TrendDown, TrendUp } from "@/components/icons";
import { SubmitButton } from "@/components/submit-button";
import { Input, cn } from "@/components/ui";
import { createPriceAlert, deletePriceAlert } from "@/lib/actions/alerts";
import { initialFormState } from "@/lib/actions/form-state";
import { formatPrice, formatSignedPct } from "@/lib/format";

export interface AlertItem {
  id: string;
  base: string;
  direction: "sube" | "baja";
  price: number;
  note: string | null;
  /** Precio de ahora (null si Binance no respondió). */
  current: number | null;
  /** Cuándo se cumplió, ya en la hora del jugador. */
  when: string | null;
}

function DeleteAlert({ id, label }: { id: string; label: string }) {
  const [state, action] = useActionState(deletePriceAlert, initialFormState);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="alertId" value={id} />
      <SubmitButton variant="ghost" pendingText="Borrando…" className="h-8 px-3 text-xs" aria-label={`Borrar la alerta de ${label}`}>
        Borrar
      </SubmitButton>
      {state.status === "error" && (
        <p role="alert" className="text-right text-xs text-bear">
          {state.message}
        </p>
      )}
    </form>
  );
}

/** Alertas de precio: crear una, ver las activas (con cuánto falta) y las que se cumplieron. */
export function PriceAlerts({
  active,
  recent,
  coins,
  telegramConnected,
}: {
  active: AlertItem[];
  recent: AlertItem[];
  coins: string[];
  telegramConnected: boolean;
}) {
  const [state, action] = useActionState(createPriceAlert, initialFormState);
  const listId = useId();
  const values = (state.values ?? {}) as Record<string, string>;

  return (
    <div className="space-y-4">
      <form action={action} className="grid gap-3 sm:grid-cols-[7rem_9rem_1fr_auto] sm:items-end">
        <label className="space-y-1 text-xs text-ink-3">
          <span>Moneda</span>
          <Input name="coin" list={listId} placeholder="SOL" defaultValue={values.coin} autoCapitalize="characters" autoComplete="off" required />
        </label>
        <datalist id={listId}>
          {coins.map((coin) => (
            <option key={coin} value={coin} />
          ))}
        </datalist>
        <label className="space-y-1 text-xs text-ink-3">
          <span>Precio</span>
          <Input name="price" inputMode="decimal" placeholder="125" defaultValue={values.price} autoComplete="off" required />
        </label>
        <label className="space-y-1 text-xs text-ink-3">
          <span>Nota (opcional)</span>
          <Input name="note" maxLength={140} placeholder="Por ejemplo: comprar si llega" defaultValue={values.note} autoComplete="off" />
        </label>
        <SubmitButton pendingText="Guardando…" className="h-10">
          <Bell className="size-4" />
          Crear alerta
        </SubmitButton>
      </form>
      {state.message && (
        <p role={state.status === "error" ? "alert" : "status"} className={cn("text-sm", state.status === "error" ? "text-bear" : "text-bull")}>
          {state.message}
        </p>
      )}

      {active.length === 0 ? (
        <p className="text-sm text-ink-3">No tienes alertas activas.</p>
      ) : (
        <ul className="divide-y divide-rule rounded-lg border border-rule">
          {active.map((alert) => (
            <li key={alert.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <div className="min-w-0 space-y-0.5">
                <p className="flex items-center gap-2 text-sm font-medium text-ink">
                  {alert.direction === "sube" ? <TrendUp className="size-4 text-bull" /> : <TrendDown className="size-4 text-bear" />}
                  <span>
                    {alert.base} {alert.direction === "sube" ? "sube a" : "baja a"} <span className="tabular-nums">{formatPrice(alert.price)}</span>
                  </span>
                </p>
                <p className="truncate text-xs text-ink-3">
                  {alert.current !== null && (
                    <span className="tabular-nums">
                      Ahora {formatPrice(alert.current)} · falta {formatSignedPct(((alert.price - alert.current) / alert.current) * 100, 1)}
                    </span>
                  )}
                  {alert.current !== null && alert.note && " · "}
                  {alert.note}
                </p>
              </div>
              <DeleteAlert id={alert.id} label={alert.base} />
            </li>
          ))}
        </ul>
      )}

      {recent.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-ink-3">Se cumplieron hace poco</p>
          <ul className="space-y-1 text-sm text-ink-2">
            {recent.map((alert) => (
              <li key={alert.id}>
                ✅ {alert.base} llegó a <span className="tabular-nums">{formatPrice(alert.price)}</span>
                {alert.when && <span className="text-ink-3"> · {alert.when}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-ink-3">
        {telegramConnected
          ? "Te aviso por Telegram apenas el precio llegue (se revisa cada minuto). También puedes crearlas allá con /alerta SOL 125."
          : "Conecta Telegram en Preferencias para recibir el aviso en el celular; si no, las cumplidas aparecen acá."}
      </p>
    </div>
  );
}

/**
 * Un botón para que avise cuando el precio llegue a la zona de entrada de una idea (el borde más
 * cercano). Si el precio ya está en la zona, no hace falta.
 */
export function ZoneAlertButton({ base, price, zoneLow, zoneHigh }: { base: string; price: number; zoneLow: number; zoneHigh: number }) {
  const [state, action] = useActionState(createPriceAlert, initialFormState);
  if (price >= zoneLow && price <= zoneHigh) return null;
  const target = price > zoneHigh ? zoneHigh : zoneLow;
  // Hacia dónde tiene que ir el precio para llegar a la zona (si al enviar ya llegó, no se crea).
  const direction = price > zoneHigh ? "baja" : "sube";
  if (state.status === "success") {
    return (
      <p role="status" className="text-xs text-bull">
        🔔 {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="coin" value={base} />
      <input type="hidden" name="price" value={String(target)} />
      <input type="hidden" name="note" value="Llegó a la zona de entrada de la idea" />
      <input type="hidden" name="direction" value={direction} />
      <SubmitButton variant="ghost" pendingText="Guardando…" className="h-8 px-3 text-xs">
        <Bell className="size-3.5" />
        Avisarme cuando llegue a {formatPrice(target)}
      </SubmitButton>
      {state.status === "error" && <span className="text-xs text-bear">{state.message}</span>}
    </form>
  );
}

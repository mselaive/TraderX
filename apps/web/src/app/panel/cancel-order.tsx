"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { cancelSimulatedOrder } from "@/lib/actions/trading";
import { initialFormState } from "@/lib/actions/form-state";

/** Cancela una orden límite que todavía espera su precio. */
export function CancelOrderButton({ orderId, label }: { orderId: string; label: string }) {
  const [state, action] = useActionState(cancelSimulatedOrder, initialFormState);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="orderId" value={orderId} />
      <SubmitButton variant="ghost" pendingText="Cancelando…" className="h-8 px-3 text-xs" aria-label={`Cancelar la orden de ${label}`}>
        Cancelar
      </SubmitButton>
      {state.status === "error" && (
        <p role="alert" className="text-right text-xs text-bear">
          {state.message}
        </p>
      )}
    </form>
  );
}

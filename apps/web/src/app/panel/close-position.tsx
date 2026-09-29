"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { closeSimulatedPosition } from "@/lib/actions/trading";
import { initialFormState } from "@/lib/actions/form-state";

/** Cierra la posición al precio de marca actual. */
export function ClosePositionButton({ positionId, label }: { positionId: string; label: string }) {
  const [state, action] = useActionState(closeSimulatedPosition, initialFormState);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name="positionId" value={positionId} />
      <SubmitButton variant="secondary" pendingText="Cerrando…" className="h-8 px-3 text-xs" aria-label={`Cerrar ${label}`}>
        Cerrar
      </SubmitButton>
      {state.status === "error" && (
        <p role="alert" className="text-right text-xs text-bear">
          {state.message}
        </p>
      )}
    </form>
  );
}

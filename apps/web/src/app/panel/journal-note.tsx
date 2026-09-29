"use client";

import { useActionState, useId, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Textarea, cn } from "@/components/ui";
import { saveLesson } from "@/lib/actions/journal";
import { initialFormState, type FormState } from "@/lib/actions/form-state";
import type { TradeNote } from "@/lib/journal";

/**
 * El diario de una operación: por qué entraste y, cuando se cierra, qué aprendiste (con un
 * formulario corto si todavía no lo anotas). Sólo lo ves tú.
 */
export function JournalNote({ positionId, note, closed, className }: { positionId: string; note: TradeNote | null; closed: boolean; className?: string }) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  // Guardado: se cierra el formulario (la página ya trae la nota nueva).
  const [state, action] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await saveLesson(previous, formData);
    if (result.status === "success") setEditing(false);
    return result;
  }, initialFormState);
  if (!note?.reason && !closed) return null;

  return (
    <div className={cn("space-y-1 text-xs", className)}>
      {note?.reason && (
        <p className="text-ink-2">
          <span className="text-ink-3">Por qué entraste: </span>
          {note.reason}
        </p>
      )}
      {closed &&
        (note?.lesson && !editing ? (
          <p className="text-ink-2">
            <span className="text-ink-3">Qué aprendiste: </span>
            {note.lesson}{" "}
            <button type="button" onClick={() => setEditing(true)} className="font-medium text-gold hover:text-gold-hover">
              Cambiar
            </button>
          </p>
        ) : editing ? (
          <form action={action} className="space-y-1.5 pt-1">
            <input type="hidden" name="positionId" value={positionId} />
            <label htmlFor={`${id}-lesson`} className="block text-ink-3">
              ¿Qué aprendiste de esta operación?
            </label>
            <Textarea
              id={`${id}-lesson`}
              name="lesson"
              maxLength={280}
              rows={2}
              defaultValue={note?.lesson ?? ""}
              placeholder="Por ejemplo: entré tarde, después de que ya había subido mucho."
            />
            <div className="flex items-center gap-2">
              <SubmitButton variant="secondary" pendingText="Guardando…" className="h-8 px-3 text-xs">
                Guardar en mi diario
              </SubmitButton>
              <button type="button" onClick={() => setEditing(false)} className="text-ink-3 hover:text-ink">
                Cancelar
              </button>
              {state.status === "error" && (
                <span role="alert" className="text-bear">
                  {state.message}
                </span>
              )}
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="font-medium text-gold hover:text-gold-hover">
            Anotar qué aprendiste
          </button>
        ))}
    </div>
  );
}

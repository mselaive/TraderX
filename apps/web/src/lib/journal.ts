import "server-only";
import { createClient } from "@/lib/supabase/server";

// El diario de trading (ver la migración diario): por qué entraste y qué aprendiste de cada
// operación. Sólo se leen las notas propias.

export interface TradeNote {
  /** Por qué entraste (lo escribiste al abrir). */
  reason: string | null;
  /** Qué aprendiste (lo escribes al cerrar). */
  lesson: string | null;
}

/** Las notas de estas operaciones, por la orden que las abrió. Si no se pueden leer, la página sale sin ellas. */
export async function getTradeNotes(orderIds: ReadonlyArray<string | null>): Promise<Map<string, TradeNote>> {
  const ids = [...new Set(orderIds.filter((id): id is string => Boolean(id)))];
  if (ids.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.from("trade_notes").select("order_id, reason, lesson").in("order_id", ids);
  if (error) return new Map();
  return new Map(data.map((note) => [note.order_id, { reason: note.reason, lesson: note.lesson }]));
}

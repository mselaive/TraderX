"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./form-state";

// El diario de trading: lo que aprendiste de una operación, en tus palabras. Sólo lo ve su dueño
// (la regla de seguridad del diario) y se une a la operación por la orden que la abrió.

const lessonSchema = z.object({
  positionId: z.uuid("Operación no válida."),
  lesson: z.string().trim().min(1, "Escribe qué aprendiste.").max(280, "Hasta 280 letras."),
});

/** Guarda (o cambia) lo que aprendiste de una operación. */
export async function saveLesson(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const raw = { positionId: String(formData.get("positionId") ?? ""), lesson: String(formData.get("lesson") ?? "") };
  const parsed = lessonSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa lo que escribiste.", values: raw };
  const supabase = await createClient();
  const { data: position } = await supabase.from("positions").select("order_id").eq("id", parsed.data.positionId).maybeSingle();
  if (!position?.order_id) return { status: "error", message: "No encontramos esa operación.", values: raw };
  // Si ya anotaste por qué entraste, se completa esa nota; si no, se crea. Una operación ajena (de
  // un compañero de liga) no se puede anotar: la regla de seguridad lo rechaza.
  const updated = await supabase
    .from("trade_notes")
    .update({ lesson: parsed.data.lesson, updated_at: new Date().toISOString() })
    .eq("order_id", position.order_id)
    .select("order_id");
  if (updated.error) return { status: "error", message: "No pudimos guardar tu nota.", values: raw };
  if (updated.data.length === 0) {
    const { error } = await supabase.from("trade_notes").insert({ order_id: position.order_id, lesson: parsed.data.lesson });
    if (error) return { status: "error", message: "No pudimos guardar tu nota.", values: raw };
  }
  revalidatePath("/panel", "layout");
  return { status: "success", message: "Guardado en tu diario." };
}

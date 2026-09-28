"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./form-state";

const STARTING_CAPITALS = ["1000", "10000", "100000"] as const;

export async function createLeague(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const values = { name: String(formData.get("name") ?? "").trim(), capital: String(formData.get("capital") ?? "10000") };
  const parsed = z
    .object({
      name: z.string().min(2, "Usa al menos 2 caracteres.").max(60, "Máximo 60 caracteres."),
      capital: z.enum(STARTING_CAPITALS, "Elige un capital inicial."),
    })
    .safeParse(values);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    return { status: "error", fieldErrors: { [String(issue.path[0])]: issue.message }, values };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leagues")
    .insert({ name: parsed.data.name, owner_id: user.id, starting_capital: Number(parsed.data.capital) })
    .select("id")
    .single();
  if (error) return { status: "error", message: "No pudimos crear la liga. Intenta de nuevo.", values };

  revalidatePath("/panel/ligas");
  redirect(`/panel/ligas/${data.id}`);
}

export async function joinLeague(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const code = String(formData.get("code") ?? "").trim();
  if (code.length < 6) return { status: "error", fieldErrors: { code: "Escribe el código que te compartieron." }, values: { code } };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_league", { p_code: code });
  if (error || !data) {
    return { status: "error", fieldErrors: { code: "El código no es válido. Revisa que esté bien escrito." }, values: { code } };
  }

  revalidatePath("/panel/ligas");
  redirect(`/panel/ligas/${data}`);
}

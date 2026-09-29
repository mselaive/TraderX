import "server-only";
import type { AlertDirection } from "@tradex/core";
import { createClient } from "@/lib/supabase/server";

export interface PriceAlertView {
  id: string;
  symbol: string;
  base: string;
  direction: AlertDirection;
  price: number;
  note: string | null;
  createdAt: string;
  triggeredAt: string | null;
  triggeredPrice: number | null;
}

/** Las alertas de precio del jugador: las activas y las que se cumplieron en la última semana. */
export async function getPriceAlerts(userId: string): Promise<{ active: PriceAlertView[]; recent: PriceAlertView[] }> {
  const supabase = await createClient();
  const columns = "id, symbol, direction, price, note, created_at, triggered_at, triggered_price";
  // Por separado: las cumplidas se acumulan y no deben esconder las activas (como mucho 20).
  const [active, recent] = await Promise.all([
    supabase.from("price_alerts").select(columns).eq("user_id", userId).is("triggered_at", null).order("created_at", { ascending: false }),
    supabase
      .from("price_alerts")
      .select(columns)
      .eq("user_id", userId)
      .gte("triggered_at", new Date(Date.now() - 7 * 86_400_000).toISOString())
      .order("triggered_at", { ascending: false })
      .limit(5),
  ]);
  const error = active.error ?? recent.error;
  if (error) throw new Error(`No se pudieron leer tus alertas: ${error.message}`);
  const toView = (rows: typeof active.data): PriceAlertView[] => (rows ?? []).map((a) => ({
    id: a.id,
    symbol: a.symbol,
    base: a.symbol.replace(/USDT$/, ""),
    direction: a.direction === "baja" ? "baja" : "sube",
    price: Number(a.price),
    note: a.note,
    createdAt: a.created_at,
    triggeredAt: a.triggered_at,
    triggeredPrice: a.triggered_price === null ? null : Number(a.triggered_price),
  }));
  return { active: toView(active.data), recent: toView(recent.data) };
}

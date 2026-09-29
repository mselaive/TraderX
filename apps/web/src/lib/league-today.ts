import "server-only";
import { startOfToday } from "@/lib/portfolio";
import { createClient } from "@/lib/supabase/server";

// Cuánto va cada jugador de una liga hoy: el valor de su portafolio al empezar el día (la última
// foto del balance antes de la medianoche de quien mira). Lo mismo que /liga en Telegram.

/** Valor de cada portafolio de la liga al empezar el día, por jugador. Sin foto anterior, no aparece. */
export async function getLeagueDayStart(leagueId: string, timeZone: string): Promise<Map<string, number>> {
  const supabase = await createClient();
  const { data: portfolios } = await supabase.from("portfolios").select("id, user_id, created_at").eq("league_id", leagueId);
  const midnight = startOfToday(timeZone);
  const result = new Map<string, number>();
  await Promise.all(
    (portfolios ?? [])
      .filter((p) => new Date(p.created_at) < midnight)
      .map(async (p) => {
        const { data } = await supabase
          .from("portfolio_snapshots")
          .select("equity")
          .eq("portfolio_id", p.id)
          .lte("taken_at", midnight.toISOString())
          .order("taken_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) result.set(p.user_id, Number(data.equity));
      }),
  );
  return result;
}

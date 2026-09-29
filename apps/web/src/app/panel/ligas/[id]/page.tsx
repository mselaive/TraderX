import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "@/components/icons";
import { Change, PageHeader, Panel, PanelHeader, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getAccount, getLeague } from "@/lib/data";
import { formatDrawdown, formatNumber, formatUsd } from "@/lib/format";
import { getLeagueDayStart } from "@/lib/league-today";
import { getLeagueStats } from "@/lib/portfolio";
import { CopyCode } from "./copy-code";

export const metadata: Metadata = { title: "Liga" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Order = "saldo" | "riesgo";

/**
 * Resultado dividido por la peor caída (como el índice de Calmar): premia ganar sin grandes
 * bajones. La caída mínima cuenta como 2 % para que no gane quien casi no operó.
 */
function riskAdjusted(resultPct: number, maxDrawdownPct: number): number {
  return resultPct / Math.max(2, maxDrawdownPct);
}

export default async function LeaguePage({ params, searchParams }: PageProps<"/panel/ligas/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const query = await searchParams;
  const order: Order = query.orden === "riesgo" ? "riesgo" : "saldo";
  const { prefs } = await getAccount(user.id);
  const [data, stats, dayStart] = await Promise.all([getLeague(id), getLeagueStats(id), getLeagueDayStart(id, prefs.timezone)]);
  if (!data) notFound();
  const { league, standings } = data;
  const capital = Number(league.starting_capital);

  const rows = standings.map((row) => {
    const balance = Number(row.balance);
    const result = ((balance - capital) / capital) * 100;
    const s = stats.get(row.user_id);
    // Sin foto del balance antes de hoy (entró hoy a la liga), el día parte del capital inicial.
    const start = dayStart.get(row.user_id) ?? capital;
    const today = start > 0 ? ((balance - start) / start) * 100 : 0;
    return { ...row, balance, result, today, stats: s, score: riskAdjusted(result, s?.maxDrawdownPct ?? 0) };
  });
  if (order === "riesgo") rows.sort((a, b) => b.score - a.score || b.balance - a.balance);

  return (
    <div className="space-y-6">
      <Link href="/panel/ligas" className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
        <ChevronLeft className="size-4" />
        Ligas
      </Link>

      <PageHeader
        title={league.name}
        description={`Cada jugador parte con ${formatUsd(capital)} simulados.`}
        action={
          <div className="space-y-1.5">
            <p className="text-xs text-ink-3">Código para invitar a tus amigos</p>
            <CopyCode code={league.invite_code} />
          </div>
        }
      />

      <Panel className="overflow-hidden">
        <PanelHeader
          title="Ranking"
          description={
            order === "saldo"
              ? "Ordenado por saldo simulado."
              : "Ordenado por riesgo ajustado: el resultado dividido por la peor caída. Gana quien sube sin grandes bajones."
          }
          action={
            <nav aria-label="Orden del ranking" className="inline-flex shrink-0 rounded border border-rule bg-inset p-0.5">
              {(["saldo", "riesgo"] as const).map((o) => (
                <Link
                  key={o}
                  href={o === "saldo" ? `/panel/ligas/${id}` : `/panel/ligas/${id}?orden=riesgo`}
                  scroll={false}
                  aria-current={o === order ? "page" : undefined}
                  className={cn(
                    "flex h-7 items-center rounded-sm px-2.5 text-xs font-medium transition-colors duration-150",
                    o === order ? "bg-raised text-gold" : "text-ink-2 hover:text-ink",
                  )}
                >
                  {o === "saldo" ? "Por saldo" : "Riesgo ajustado"}
                </Link>
              ))}
            </nav>
          }
        />
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead className="border-b border-rule text-left text-xs text-ink-3">
              <tr>
                <th scope="col" className="w-12 px-4 py-2 font-normal">#</th>
                <th scope="col" className="px-4 py-2 font-normal">Jugador</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Saldo</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Resultado</th>
                <th scope="col" className="px-4 py-2 text-right font-normal" title="Cuánto cambió su saldo desde la medianoche">
                  Hoy
                </th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Operaciones</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Acierto</th>
                <th scope="col" className="px-4 py-2 text-right font-normal" title="La mayor baja desde un máximo del portafolio de la liga">
                  Peor caída
                </th>
                {order === "riesgo" && (
                  <th scope="col" className="px-4 py-2 text-right font-normal">
                    Riesgo ajustado
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => {
                const isMe = row.user_id === user.id;
                return (
                  <tr key={row.user_id} className={cn("border-b border-rule last:border-b-0", isMe && "bg-gold/5")}>
                    <td className={cn("px-4 py-3 font-semibold tabular-nums", i === 0 ? "text-gold" : "text-ink-3")}>{i + 1}</td>
                    <td className="px-4 py-3 font-medium text-ink">
                      {row.display_name}
                      {isMe && <span className="ml-2 text-xs font-normal text-ink-3">tú</span>}
                    </td>
                    <td className="px-4 py-3 text-right text-ink tabular-nums">{formatUsd(row.balance)}</td>
                    <td className="px-4 py-3 text-right">
                      <Change value={row.result} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Change value={row.today} />
                    </td>
                    <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{row.stats?.trades ?? 0}</td>
                    <td className="px-4 py-3 text-right text-ink-2 tabular-nums">
                      {row.stats?.winRatePct == null ? "—" : `${formatNumber(row.stats.winRatePct, 0)}%`}
                    </td>
                    <td className="px-4 py-3 text-right text-ink-2 tabular-nums">
                      {row.stats ? formatDrawdown(row.stats.maxDrawdownPct, 1) : "—"}
                    </td>
                    {order === "riesgo" && <td className="px-4 py-3 text-right text-ink tabular-nums">{formatNumber(row.score, 2)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
      <p className="text-xs text-ink-3">
        El saldo premia al que más ganó, aunque haya arriesgado de más. El riesgo ajustado premia al que ganó con menos sustos: es la forma en
        que se comparan los fondos de inversión.
      </p>
    </div>
  );
}

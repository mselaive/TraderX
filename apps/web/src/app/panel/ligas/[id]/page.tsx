import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "@/components/icons";
import { Change, PageHeader, Panel, PanelHeader, cn } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getLeague } from "@/lib/data";
import { formatUsd } from "@/lib/format";
import { CopyCode } from "./copy-code";

export const metadata: Metadata = { title: "Liga" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function LeaguePage({ params }: PageProps<"/panel/ligas/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const data = await getLeague(id);
  if (!data) notFound();
  const { league, standings } = data;
  const capital = Number(league.starting_capital);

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
        <PanelHeader title="Ranking" description="Ordenado por saldo simulado. Se mueve cuando empiecen a tomar ideas." />
        <table className="w-full text-sm">
          <thead className="border-b border-rule text-left text-xs text-ink-3">
            <tr>
              <th scope="col" className="w-12 px-4 py-2 font-normal">#</th>
              <th scope="col" className="px-4 py-2 font-normal">Jugador</th>
              <th scope="col" className="px-4 py-2 text-right font-normal">Saldo</th>
              <th scope="col" className="px-4 py-2 text-right font-normal">Resultado</th>
            </tr>
          </thead>
          <tbody>
            {standings.map((row, i) => {
              const balance = Number(row.balance);
              const result = ((balance - capital) / capital) * 100;
              const isMe = row.user_id === user.id;
              return (
                <tr key={row.user_id} className={cn("border-b border-rule last:border-b-0", isMe && "bg-gold/5")}>
                  <td className={cn("px-4 py-3 font-semibold tabular-nums", i === 0 ? "text-gold" : "text-ink-3")}>{i + 1}</td>
                  <td className="px-4 py-3 font-medium text-ink">
                    {row.display_name}
                    {isMe && <span className="ml-2 text-xs font-normal text-ink-3">tú</span>}
                  </td>
                  <td className="px-4 py-3 text-right text-ink tabular-nums">{formatUsd(balance)}</td>
                  <td className="px-4 py-3 text-right">
                    <Change value={result} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

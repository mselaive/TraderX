import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Panel, PanelHeader, buttonStyles } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getMyLeagues } from "@/lib/data";
import { formatUsd } from "@/lib/format";
import { CreateLeagueForm, JoinLeagueForm } from "./league-forms";

export const metadata: Metadata = { title: "Ligas" };

export default async function LeaguesPage() {
  const user = await requireUser();
  const leagues = await getMyLeagues();

  return (
    <div className="space-y-6">
      <PageHeader title="Ligas" description="Compite con tus amigos con el mismo capital simulado y compara resultados." />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel className="overflow-hidden">
          <PanelHeader title="Mis ligas" />
          {leagues.length === 0 ? (
            <div className="flex flex-col items-start gap-3 p-6">
              <p className="text-sm text-ink-2">Todavía no estás en ninguna liga.</p>
              <a href="#crear-liga" className={buttonStyles.secondary}>
                Crear mi primera liga
              </a>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-rule text-left text-xs text-ink-3">
                <tr>
                  <th scope="col" className="px-4 py-2 font-normal">Liga</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Miembros</th>
                  <th scope="col" className="hidden px-4 py-2 text-right font-normal sm:table-cell">Capital inicial</th>
                </tr>
              </thead>
              <tbody>
                {leagues.map((league) => (
                  <tr key={league.id} className="border-b border-rule transition-colors duration-150 last:border-b-0 hover:bg-raised/50">
                    <td className="px-4 py-3">
                      <Link href={`/panel/ligas/${league.id}`} className="font-medium text-ink hover:text-gold">
                        {league.name}
                      </Link>
                      {league.owner_id === user.id && <span className="ml-2 text-xs text-ink-3">la creaste tú</span>}
                    </td>
                    <td className="px-4 py-3 text-right text-ink-2 tabular-nums">{league.memberCount}</td>
                    <td className="hidden px-4 py-3 text-right text-ink-2 tabular-nums sm:table-cell">
                      {formatUsd(Number(league.starting_capital))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <div className="space-y-6">
          <CreateLeagueForm />
          <JoinLeagueForm />
        </div>
      </div>
    </div>
  );
}

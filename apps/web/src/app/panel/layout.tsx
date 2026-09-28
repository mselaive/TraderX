import type { ReactNode } from "react";
import { Disclaimer, Logo, buttonStyles } from "@/components/ui";
import { signOut } from "@/lib/actions/auth";
import { requireUser } from "@/lib/auth";
import { getAccount } from "@/lib/data";
import { MarketTicker } from "./market-ticker";
import { PanelNav } from "./nav";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const { displayName, prefs } = await getAccount(user.id);
  const name = displayName || user.email;

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-10 border-b border-rule bg-board">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 px-4 sm:h-14 sm:flex-nowrap">
          <div className="flex h-14 items-center">
            <Logo href="/panel" />
          </div>
          {/* En celular el menú baja a una segunda fila. */}
          <div className="order-3 -mx-1 h-11 w-full sm:order-2 sm:mx-0 sm:h-full sm:w-auto">
            <PanelNav />
          </div>
          <div className="order-2 ml-auto flex items-center gap-2 sm:order-3">
            <span className="hidden max-w-40 truncate text-sm text-ink-2 md:inline" title={name}>
              {name}
            </span>
            <form action={signOut}>
              <button type="submit" className={buttonStyles.ghost}>
                Salir
              </button>
            </form>
          </div>
        </div>
      </header>
      <MarketTicker timeZone={prefs.timezone} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
      <footer className="border-t border-rule">
        <div className="mx-auto max-w-6xl px-4 py-6">
          <Disclaimer />
        </div>
      </footer>
    </div>
  );
}

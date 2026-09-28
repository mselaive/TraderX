import Link from "next/link";
import { Logo, buttonStyles } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <Logo />
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold text-ink">No encontramos esta página</h1>
        <p className="text-sm text-ink-2">Puede que el enlace esté mal escrito o que ya no exista.</p>
      </div>
      <Link href="/" className={buttonStyles.secondary}>
        Volver al inicio
      </Link>
    </main>
  );
}

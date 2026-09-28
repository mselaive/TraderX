import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";
import { config } from "../config";

/** Aplica, en orden, los archivos de supabase/migrations que todavía no se aplicaron. */
export async function migrate(log: (message: string) => void = console.log): Promise<void> {
  if (!config.databaseUrl) {
    throw new Error("Falta DATABASE_URL en el archivo .env (ver docs/cuentas.md, paso de Supabase).");
  }
  const sql = postgres(config.databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await sql`create schema if not exists tradex_private`;
    await sql`
      create table if not exists tradex_private.migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )`;
    const applied = new Set((await sql<{ name: string }[]>`select name from tradex_private.migrations`).map((r) => r.name));
    const files = (await readdir(config.migrationsDir)).filter((f) => f.endsWith(".sql")).sort();
    let count = 0;
    for (const file of files) {
      if (applied.has(file)) continue;
      const text = await readFile(path.join(config.migrationsDir, file), "utf8");
      await sql.begin(async (tx) => {
        await tx.unsafe(text);
        await tx`insert into tradex_private.migrations (name) values (${file})`;
      });
      log(`Aplicada: ${file}`);
      count++;
    }
    log(count === 0 ? "La base de datos ya estaba al día." : `Listo: ${count} migración(es) aplicada(s).`);
  } finally {
    await sql.end();
  }
}

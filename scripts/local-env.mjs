// Escribe en .env las claves del Supabase local (Docker). Uso: npm run db:env
// Crea .env a partir de .env.example si todavía no existe. Nunca muestra las claves.
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

if (!existsSync(".env")) copyFileSync(".env.example", ".env");

const raw = execSync("npx --yes supabase@2.118.0 status -o json", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const status = JSON.parse(raw.slice(raw.indexOf("{")));
const values = {
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
  DATABASE_URL: status.DB_URL,
};

let env = readFileSync(".env", "utf8");
for (const [key, value] of Object.entries(values)) {
  if (!value) throw new Error(`Supabase local no devolvió ${key}. ¿Está corriendo? Prueba con: npm run db:start`);
  const line = `${key}=${value}`;
  env = new RegExp(`^${key}=.*$`, "m").test(env) ? env.replace(new RegExp(`^${key}=.*$`, "m"), line) : `${env.trimEnd()}\n${line}\n`;
}
writeFileSync(".env", env);
console.log(`Listo: .env apunta a Supabase local (${Object.keys(values).join(", ")}).`);

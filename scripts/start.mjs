// Prende Tradex completo con un solo comando: Docker (si hace falta), Supabase, la web y el bot
// de Telegram, con la salida de cada uno marcada con su nombre. Ctrl+C apaga la web y el bot.
//
//   npm start             todo
//   npm start -- --sin-bot   sin el bot de Telegram (por ejemplo, si ya corre en otra parte)

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const isWindows = process.platform === "win32";
const withBot = !process.argv.includes("--sin-bot");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function dockerReady() {
  return spawnSync("docker", ["info"], { stdio: "ignore", shell: isWindows }).status === 0;
}

async function ensureDocker() {
  if (dockerReady()) return;
  console.log("Docker no está corriendo. Intento abrir Docker Desktop…");
  const windowsApp = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
  if (isWindows && existsSync(windowsApp)) spawn(windowsApp, [], { detached: true, stdio: "ignore" }).unref();
  else if (process.platform === "darwin") spawn("open", ["-a", "Docker"], { detached: true, stdio: "ignore" }).unref();
  for (let i = 0; i < 60; i++) {
    await sleep(3000);
    if (dockerReady()) {
      console.log("Docker listo.");
      return;
    }
  }
  throw new Error("Docker no respondió. Abre Docker Desktop, espera a que diga que está corriendo y vuelve a intentar.");
}

/** Corre un comando y marca cada línea de su salida con el nombre, en color. */
function run(name, color, command, args) {
  const child = spawn(command, args, { shell: isWindows, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, FORCE_COLOR: "1" } });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m `;
  const pipe = (stream, out) => {
    let buffer = "";
    stream.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) out.write(`${prefix}${line}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.name = name;
  return child;
}

/** Apaga un proceso y todos sus hijos (en Windows, npm deja procesos colgando si no). */
function stop(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (isWindows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else child.kill("SIGTERM");
}

async function main() {
  await ensureDocker();

  console.log("Prendiendo Supabase, la base de datos (la primera vez puede tardar unos minutos)…");
  const db = spawnSync("npx", ["supabase@2.118.0", "start"], { stdio: ["ignore", "pipe", "pipe"], shell: isWindows, encoding: "utf8" });
  if (db.status !== 0) {
    process.stderr.write(`${db.stdout ?? ""}${db.stderr ?? ""}`);
    throw new Error("Supabase no pudo prender. Revisa que Docker esté corriendo y vuelve a intentar.");
  }
  console.log("Supabase listo.");

  const children = [run("web", 36, "npm", ["run", "dev"])];
  if (withBot) children.push(run("bot", 35, "npm", ["run", "telegram"]));

  console.log("");
  console.log("  Tradex está prendiendo:");
  console.log("    Web ............................ http://localhost:3000");
  console.log("    Tablas y usuarios (Supabase) ... http://127.0.0.1:54323");
  console.log("    Correos de prueba .............. http://127.0.0.1:54324");
  console.log(withBot ? "    Bot de Telegram ................ prendido (una sola copia a la vez)" : "    Bot de Telegram ................ apagado (--sin-bot)");
  console.log("  Ctrl+C para apagar la web y el bot. La base sigue prendida: npm run db:stop la apaga.");
  console.log("");

  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    console.log("\nApagando la web y el bot…");
    for (const child of children) stop(child);
    setTimeout(() => process.exit(0), 500);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  for (const child of children) {
    child.on("exit", (code) => {
      if (closing) return;
      console.log(`[${child.name}] se detuvo${code ? ` (código ${code})` : ""}.`);
      // Sin la web no tiene sentido seguir; el bot puede reiniciarse aparte con npm run telegram.
      if (child.name === "web") shutdown();
    });
  }
}

main().catch((error) => {
  console.error(`\n${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

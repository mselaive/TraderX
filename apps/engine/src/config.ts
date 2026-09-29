import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(here, "../../..");

// Un solo archivo .env en la raíz del proyecto para el motor y la web.
const envFile = path.join(ROOT_DIR, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function str(name: string, fallback = ""): string {
  const value = process.env[name]?.trim();
  return value ? value : fallback;
}

function positiveInt(name: string, fallback: number): number {
  const value = Number.parseInt(str(name), 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

function effort(name: string, fallback: (typeof EFFORTS)[number]): (typeof EFFORTS)[number] {
  const value = str(name);
  return (EFFORTS as readonly string[]).includes(value) ? (value as (typeof EFFORTS)[number]) : fallback;
}

export const config = {
  anthropicApiKey: str("ANTHROPIC_API_KEY"),
  modelScan: str("TRADEX_MODEL_SCAN", "claude-sonnet-5"),
  modelIdeas: str("TRADEX_MODEL_IDEAS", "claude-opus-5-5"),
  /** Esfuerzo de la IA al crear ideas. En Opus 5.5, "medium" rinde más que "high" en Opus 5. */
  effortIdeas: effort("TRADEX_EFFORT_IDEAS", "medium"),
  supabaseUrl: str("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseSecretKey: str("SUPABASE_SECRET_KEY"),
  databaseUrl: str("DATABASE_URL"),
  binanceBase: str("BINANCE_FAPI_BASE", "https://fapi.binance.com"),
  coingeckoApiKey: str("COINGECKO_API_KEY"),
  universeSize: positiveInt("TRADEX_UNIVERSE_SIZE", 30),
  analyzeCount: positiveInt("TRADEX_ANALYZE_COUNT", 15),
  maxIdeaLeverage: positiveInt("TRADEX_MAX_IDEA_LEVERAGE", 10),
  telegramToken: str("TELEGRAM_BOT_TOKEN"),
  /** Dirección de la web, para los enlaces de los mensajes de Telegram. */
  siteUrl: str("NEXT_PUBLIC_SITE_URL", "http://localhost:3000").replace(/\/$/, ""),
  reportsDir: path.join(ROOT_DIR, "apps", "engine", "reports"),
  /** Historial de velas y funding guardado en disco (para no descargarlo entero cada día). */
  dataDir: path.join(ROOT_DIR, "apps", "engine", "data"),
  migrationsDir: path.join(ROOT_DIR, "supabase", "migrations"),
};

export function hasAnthropic(): boolean {
  return config.anthropicApiKey.length > 0;
}

export function hasSupabase(): boolean {
  return config.supabaseUrl.length > 0 && config.supabaseSecretKey.length > 0;
}

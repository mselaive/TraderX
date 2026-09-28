import path from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// Un solo archivo .env en la raíz del proyecto para la web y el motor. Next.js ya cargó
// los .env de apps/web antes de leer esta configuración, así que hay que forzar la recarga.
const rootDir = path.resolve(process.cwd(), "../..");
loadEnvConfig(rootDir, process.env.NODE_ENV !== "production", undefined, true);

const nextConfig: NextConfig = {
  // La lógica compartida (riesgo, apalancamiento) se usa tal cual desde packages/core.
  transpilePackages: ["@tradex/core"],
  turbopack: { root: rootDir },
  outputFileTracingRoot: rootDir,
};

export default nextConfig;

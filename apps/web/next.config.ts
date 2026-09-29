import path from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// Un solo archivo .env en la raíz del proyecto para la web y el motor. Next.js ya cargó
// los .env de apps/web antes de leer esta configuración, así que hay que forzar la recarga.
const rootDir = path.resolve(process.cwd(), "../..");
loadEnvConfig(rootDir, process.env.NODE_ENV !== "production", undefined, true);

const nextConfig: NextConfig = {
  // TRADEX_DIST_DIR permite compilar en otra carpeta sin tocar la del servidor de desarrollo.
  distDir: process.env.TRADEX_DIST_DIR || ".next",
  // La lógica compartida (riesgo, apalancamiento, portafolio) se usa tal cual desde packages/.
  transpilePackages: ["@tradex/core", "@tradex/portfolio"],
  turbopack: { root: rootDir },
  outputFileTracingRoot: rootDir,
  images: {
    remotePatterns: [
      // Fotos de la portada (Unsplash, licencia libre).
      { protocol: "https", hostname: "images.unsplash.com" },
      // Portadas de las noticias (se achican aquí: los feeds traen imágenes de 1920 px).
      { protocol: "https", hostname: "cdn.sanity.io" },
      { protocol: "https", hostname: "s3-images.ctmedia.io" },
      { protocol: "https", hostname: "cdn.decrypt.co" },
      { protocol: "https", hostname: "www.tbstat.com" },
    ],
  },
};

export default nextConfig;

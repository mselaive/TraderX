import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

// IBM Plex Sans: técnica y precisa, con cifras tabulares para precios alineados.
const plex = IBM_Plex_Sans({
  variable: "--font-plex",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "Tradex", template: "%s · Tradex" },
  description:
    "Practica trading cripto con tus amigos: ideas diarias con IA, clasificadas por riesgo y con dinero simulado.",
};

export const viewport: Viewport = {
  themeColor: "#0b0e11",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${plex.variable} h-full`}>
      <body className="flex min-h-full flex-col font-sans text-sm">{children}</body>
    </html>
  );
}

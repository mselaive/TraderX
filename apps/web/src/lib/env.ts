// Next.js reemplaza estas variables al compilar, por eso se leen una por una.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Falta ${name} en el archivo .env de la raíz del proyecto (ver docs/cuentas.md).`);
  }
  return value;
}

export const env = {
  supabaseUrl: required("NEXT_PUBLIC_SUPABASE_URL", supabaseUrl),
  supabaseKey: required("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", supabaseKey),
  siteUrl: (siteUrl ?? "http://localhost:3000").replace(/\/$/, ""),
};

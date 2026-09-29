import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * Cliente con la clave secreta: salta las reglas de seguridad (RLS).
 * Sólo se usa para mover el dinero simulado, después de verificar al usuario.
 */
export function createAdminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Falta SUPABASE_SECRET_KEY en el archivo .env de la raíz del proyecto (ver docs/cuentas.md).");
  return createClient(env.supabaseUrl, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}

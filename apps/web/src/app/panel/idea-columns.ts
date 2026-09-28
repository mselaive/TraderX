// Columnas de la tabla de ideas, compartidas por la cabecera (servidor) y las filas (cliente).
// Vive fuera de idea-row.tsx: desde un módulo "use client" el servidor sólo recibe referencias.
export const IDEA_COLUMNS =
  "sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.7fr)_minmax(0,1.1fr)_3.5rem_minmax(0,1.4fr)_1rem]";

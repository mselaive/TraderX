import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Pruebas de la lógica pura de la web (textos, cálculos y veredictos). Las pantallas se revisan
// en el navegador.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["test/**/*.test.ts"] },
});

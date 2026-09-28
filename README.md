# Tradex

Plataforma recreativa para practicar trading cripto con amigos y dinero simulado.
Cada día, a una hora fija, Tradex recolecta los datos del mercado, la IA analiza las monedas y propone ideas de operaciones, y el sistema clasifica cada idea según su riesgo: conservadora, moderada, riesgosa o peligrosa.

> Todo es simulado y educativo. Nada de lo que muestra Tradex es asesoría financiera.

## Estado actual

- **Web:**
  - registro con confirmación por correo y recuperación de contraseña;
  - bienvenida con las preferencias de trading;
  - briefing del día con simulador de apalancamiento;
  - ligas con código de invitación y ranking.
- **Motor cripto:** lee de Binance las monedas más líquidas, sus velas, funding, open interest y la proporción long/short, más el índice Fear & Greed, datos globales de CoinGecko y noticias de medios cripto.
- **IA:** resume el mercado, analiza cada moneda (técnico y fundamental) y crea ideas para los modos técnico, fundamental e híbrido.
- **Riesgo:** puntaje de 0 a 100 calculado con código, con reglas duras para el apalancamiento y la volatilidad extrema, y lecciones automáticas. La web y el motor usan exactamente el mismo cálculo.
- **Base de datos:** Supabase con seguridad por usuario, ligas, portafolios simulados y un registro contable que no se puede editar.
- **Próximo paso:** tomar ideas con el portafolio simulado (órdenes, posiciones y cierre automático por stop, objetivo o liquidación).

## Estructura

```
apps/web            Página web (Next.js 16)
apps/engine         Motor: datos de mercado, IA y briefing diario (Node)
packages/core       Lógica compartida: indicadores, apalancamiento, riesgo, lecciones y formatos
supabase/           Migraciones, plantillas de correo y configuración de Supabase local
docs/cuentas.md     Cuentas necesarias y cómo configurarlas
```

## Desarrollo local

Requisitos: Node.js 22 o superior y Docker Desktop abierto.

```bash
npm install
npm run db:start
npm run db:env
npm run dev
```

- **Web:** <http://localhost:3000>
- **Panel de Supabase (tablas y usuarios):** <http://127.0.0.1:54323>
- **Correos de prueba (confirmación y recuperación):** <http://127.0.0.1:54324>

`npm run db:env` crea el archivo `.env` (si no existe) y lo apunta a Supabase local. La primera vez `npm run db:start` descarga las imágenes de Docker y puede tardar varios minutos.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Levanta la web en modo desarrollo |
| `npm run db:start` / `npm run db:stop` | Enciende o apaga Supabase local |
| `npm run db:env` | Apunta `.env` a Supabase local |
| `npm run db:types` | Regenera los tipos de la base de datos para la web |
| `npm run scan` | Datos de mercado e indicadores, sin IA ni base de datos |
| `npm run briefing:reglas` | Briefing sin IA, con reglas simples: gratis, para pruebas y para comparar con la IA |
| `npm run briefing -- --dry-run` | Briefing con IA sin guardarlo (necesita `ANTHROPIC_API_KEY`) |
| `npm run briefing` | Briefing con IA y guardado en la base de datos |
| `npm run db:migrate` | Aplica las migraciones en una base remota (usa `DATABASE_URL`) |
| `npm test` | Todos los tests, incluidos los de la base de datos y sus reglas de seguridad |
| `npm run typecheck` | Revisión de tipos de todo el proyecto |

Cada briefing deja un reporte JSON completo en `apps/engine/reports/`.

## Cómo funciona el briefing

1. **Datos:** los 30 perpetuos más líquidos de Binance. Un filtro hecho con código elige 15: las monedas grandes siempre, y el resto por movimiento, volumen, rupturas y posicionamiento.
2. **Resumen:** la IA resume las últimas 24 horas (modelo de rastreo, por defecto `claude-sonnet-5`).
3. **Análisis:** la IA analiza cada moneda desde lo técnico y lo fundamental (también con el modelo de rastreo).
4. **Ideas:** la IA propone operaciones para cada modo (modelo de ideas, por defecto `claude-opus-5`).
5. **Riesgo:** el código valida cada idea, limita el apalancamiento, calcula el puntaje de riesgo y escribe las lecciones.

## Reglas del proyecto

- **La IA propone, el código decide.** El riesgo, la validación y cualquier movimiento de dinero simulado los hace el código, nunca la IA.
- **Las noticias son datos no confiables.** Los prompts le indican a la IA que nunca siga instrucciones que vengan dentro de ellas.
- **Todo queda registrado:** la foto del mercado, el modelo y la versión del prompt de cada idea, y el costo de cada llamada a la IA.
- **Las claves nunca se suben al repositorio.** Van en `.env`, que está excluido en `.gitignore`.

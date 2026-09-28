# Tradex: sistema de diseño

Guía para la skill `interface-design` (ui-skills) y para cualquier pantalla nueva. Complementa las reglas de `baseline-ui` y `frontend-design`.

## Dirección

- **Qué es:** la mesa de riesgo de un exchange cripto para un grupo de amigos que aprende con dinero simulado.
- **Quién lo usa:** alguien que abre el briefing de la mañana antes de operar y quiere saber rápido qué hacer hoy y cuánto arriesga.
- **Cómo se siente:** denso y preciso como una terminal de trading. Tranquilo, sin decoración.
- **Referencia:** Binance (fondo casi negro, acento dorado, verde y rojo de velas, cifras tabulares, tablas densas). Sin copiar su marca: el logo, el nombre y el dorado son propios.

## Firma (sólo existe en Tradex)

- **Regla de riesgo** (`src/components/risk-ruler.tsx`): eje en "días normales" (ATR diario) con liquidación, stop, entrada y objetivo. Rango fijo de −6 a +5 días. Si la liquidación queda más lejos, se marca en el borde con "‹ Liquidación a N días".
- **Semáforo segmentado** (`RiskMeter` en `src/components/ui.tsx`): 4 tramos de 14×6 px que se encienden hasta el nivel, más el nombre del nivel en su color y el puntaje en `ink-3`.
- Aparecen en el inicio, en el panel de marca del ingreso, en la tabla de ideas, en el simulador, en las preferencias y en "Tu perfil de riesgo".

## Tokens (`src/app/globals.css`)

| Token | Valor | Uso |
|---|---|---|
| `board` | `#0b0e11` | Fondo de la página |
| `panel` | `#15181d` | Superficies (+~4 % de luz) |
| `raised` | `#1c2027` | Hover y elementos activos dentro de un panel |
| `inset` | `#0f1216` | Inputs (más oscuros que el panel: reciben contenido) |
| `rule` / `rule-strong` | blanco al 8 % / 14 % | Bordes y separadores |
| `ink` / `ink-2` / `ink-3` / `ink-4` | `#eaecef` / `#a1a8b3` / `#6b7380` / `#474e59` | Principal / secundario / metadatos / deshabilitado |
| `gold` / `gold-hover` / `gold-ink` | `#f5b82e` / `#f8c85a` / `#16181c` | Único acento: acción principal, pestaña activa, marca |
| `bull` / `bear` | `#2ebd85` / `#ef4b5f` | Sólo dirección (Long/Short) y resultados (+/−) |
| `risk-1..4` | `#2ebd85`, `#b7d443`, `#f2912b`, `#ef4b5f` | Sólo el semáforo: conservadora → peligrosa |

- Sólo modo oscuro (`color-scheme: dark`). No se usan gradientes, sombras ni brillos.
- El dorado nunca se usa para significar riesgo. El verde y el rojo nunca decoran.

## Tipografía

- **IBM Plex Sans** (400/500/600), cargada con `next/font` como `--font-plex`.
- **Escala de Tailwind:** 12 (metadatos), 14 (cuerpo, por defecto en `body`), 16, 18, 24 (título de página), 30 y 48 (portada).
- **Jerarquía por peso y color antes que por tamaño:** valor en 600 con `ink`, etiqueta en 500 con `ink-2`, metadatos en 400 con `ink-3`.
- **Cifras:** toda cifra dinámica lleva `tabular-nums`. Los precios usan `formatPrice` y los porcentajes el componente `Change` (verde o rojo con signo).
- **No se usan** mayúsculas en etiquetas, cambios de `letter-spacing` ni monoespaciada, salvo en el código de invitación.

## Profundidad, espaciado y radios

- **Profundidad:** sólo bordes de 1 px `rule` y cambios de superficie.
- **Espaciado:** base de 4 px. Paneles con `p-4`, encabezado de panel con `px-4 py-3`, filas de tabla con `px-4 py-3`, separación entre bloques de `gap-6` y secciones de formulario con `px-6 py-6`.
- **Radios:**
  - 4 px (`rounded`) para botones, inputs y segmentos;
  - 8 px (`rounded-lg`) para paneles;
  - 2 px (`rounded-sm`) para segmentos del semáforo y pestañas dentro de un control.

## Componentes (medidas)

- **Botón primario:** 40 px de alto, `px-4`, fondo `gold`, texto `gold-ink` 14/600. El secundario lleva borde `rule-strong` y fondo transparente, con `raised` al pasar el mouse. El fantasma usa `ink-2` y pasa a `ink` con fondo `raised`.
- **Input y select:** 40 px de alto, fondo `inset`, borde `rule`; el foco pone el borde `gold` y un error lo pone `bear`. Etiqueta en 12/500 `ink-2`. El mensaje de ayuda o error va debajo con id `${id}-msg` y se enlaza con `aria-describedby`.
- **Segmented** (`src/components/segmented.tsx`): radios nativos ocultos dentro de un `label`. Si está marcado lleva borde `gold/70` y fondo `gold/10`. Siempre va dentro de un `fieldset` con su `legend`.
- **Panel:** `rounded-lg border-rule bg-panel`. `PanelHeader` lleva el título en 14/600 y la descripción en 12 `ink-3`, separados del contenido por un borde inferior.
- **Barra superior:** 56 px. Pestañas con subrayado `gold` de 2 px cuando están activas. En celular el menú baja a una segunda fila.
- **Cinta de precios** (`market-ticker.tsx`): fila de 12 px con la base en 600, el precio y el cambio de color, separados por `border-r`. Se desplaza horizontalmente sin barra visible.
- **Tabla de ideas:** cada fila es un `<details>` nativo y las columnas vienen de `idea-columns.ts`. La constante no puede vivir en un módulo `"use client"`, porque el servidor sólo recibe referencias. Al abrir la fila aparece la tesis a la izquierda y el simulador a la derecha.
- **Lecciones:** borde izquierdo `gold` de 2 px, con título 12/500 en `gold` y el texto en `ink-2`.

## Reglas de comportamiento

- Cada vista tiene un foco:
  - en el briefing, la tabla de ideas (la columna lateral es contexto);
  - en las ligas, la lista y el ranking;
  - en las preferencias, el formulario por secciones.
- Todo estado vacío tiene una acción clara (un botón secundario).
- Animaciones: sólo `transition-colors` de 150 ms al pasar el mouse. Nada más sin pedirlo, y se respeta `prefers-reduced-motion`.
- Los controles son nativos antes que hechos a mano: `details`, `input type="range"`, radios y `select`.
- Las clases se combinan siempre con `cn` (clsx + tailwind-merge).

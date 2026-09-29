# Tradex: sistema de diseño

Guía para la skill `interface-design` (ui-skills) y para cualquier pantalla nueva. Complementa las reglas de `baseline-ui` y `frontend-design`.

## Dirección

- **Qué es:** la mesa de riesgo de un exchange cripto para un grupo de amigos que aprende con dinero simulado.
- **Quién lo usa:** alguien que abre el briefing de la mañana antes de operar y quiere saber rápido qué hacer hoy y cuánto arriesga.
- **Cómo se siente:** denso y preciso como una terminal de trading. En el panel, tranquilo y sin decoración; en la portada, más visual (fotos, movimiento, un brillo dorado).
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

- Sólo modo oscuro (`color-scheme: dark`).
- **Gradientes, sombras y brillos:** sólo en la portada (velo oscuro sobre las fotos, brillo dorado radial detrás del teléfono y del cierre) y en el velo de 14 % bajo la línea del balance. El panel no los usa.
- El dorado nunca se usa para significar riesgo. El verde y el rojo nunca decoran: sólo dirección (Long/Short), resultados y mini gráficas (verde si terminó arriba, rojo si abajo). Siempre van con el signo o la palabra, nunca solos.
- Texto sobre botones verdes o rojos: `gold-ink` (oscuro), no blanco, por contraste.

## Tipografía

- **IBM Plex Sans** (400/500/600), cargada con `next/font` como `--font-plex`.
- **Escala de Tailwind:** 12 (metadatos), 14 (cuerpo, por defecto en `body`), 16, 18, 24 (título de página), 30 y 48 (portada).
- **Jerarquía por peso y color antes que por tamaño:** valor en 600 con `ink`, etiqueta en 500 con `ink-2`, metadatos en 400 con `ink-3`.
- **Cifras:** las cifras en columnas llevan `tabular-nums`; las cifras grandes sueltas (valor total del balance, contadores de la portada) usan cifras proporcionales. Los precios usan `formatPrice`, los montos `formatUsd`, `formatSignedUsd` o `formatUsdCompact` ("2,85 billones US$") y los porcentajes el componente `Change` (verde o rojo con signo). Todos agrupan miles siempre (7.743, no 7743).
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
- **DirectionBadge / VerdictBadge** (`ui.tsx`): píldora `rounded-sm` con fondo `bull/15` o `bear/15`, flecha y la palabra (Long, Short). "Esperar" usa fondo `raised`, ícono de pausa y `ink-2`. En tablas angostas la flecha se oculta en celular.
- **CoinIcon** (`coin-icon.tsx`): logo de CoinGecko redondo (la foto del mercado trae la URL) o las iniciales sobre `raised` si no hay. Siempre decorativo: el ticker va al lado.
- **Sparkline** (`sparkline.tsx`): 88×28 por defecto, línea de 2 px, velo del 10 %, y se dibuja sola al aparecer. **El color lo decide el número que va al lado** (prop `change`) y la serie cubre ese mismo periodo: `spark24h` junto al cambio de 24 h, `intraday` junto a la variación del día de la bolsa. Nunca una línea verde junto a un porcentaje rojo.
- **LevelsChart** (`levels-chart.tsx`): precio reciente contra los niveles de una operación (banda dorada de entrada, objetivo verde, stop rojo, liquidación si cabe), con rótulos a la derecha y la distancia al precio actual. En celular se dibuja más angosto (`width={380}`) para que el texto se lea. El bot de Telegram usa el mismo diseño en PNG (`apps/engine/src/telegram/chart.ts`).
- **HeadlineCard / ArticleRow** (`news.tsx`): noticia destacada con foto, sentimiento, impacto, tema, qué pasó y «Por qué importa»; y noticia del feed en una fila con foto chica y las monedas que menciona.
- **FearGreedGauge** (`fear-greed-gauge.tsx`): semicírculo con 5 tramos (rojo → naranjo → gris → lima → verde) separados por 2 px, y una marca blanca con anillo del color del panel que gira hasta el valor.
- **EquityChart** (`panel/equity-chart.tsx`): una serie dorada, velo degradado, línea de referencia en el capital inicial, eje Y a la derecha, cruz y tooltip al pasar el mouse o con las flechas del teclado, y la tabla de datos en un `<details>`.
- **StatTile / SectionHeading** (`ui.tsx`): etiqueta 12 `ink-3` arriba y valor 18/600; título de sección 20/600 con descripción `ink-2`.
- **EvidenceBadge** (`evidence-badge.tsx`): qué tan probada está una estrategia. Matraz + palabra: «Probada» en verde (ganó con margen), «Probada por poco» neutra, «Perdió en la prueba» en rojo y «Sin datos suficientes» en `ink-2`. Es un resultado, por eso usa verde y rojo sólo en los extremos y siempre con la palabra. La descripción larga va en el `title`.
- **BacktestChart** (`backtest-chart.tsx`): cómo habría operado una estrategia en una moneda. Precio diario en `ink-3` (1,5 px) y cada operación como un segmento de la entrada a la salida: verde si ganó, rojo si perdió; triángulo hacia arriba (Long) o hacia abajo (Short) en la entrada y un punto en la salida. La señal de hoy va en dorado con el rótulo «Hoy». Cada operación trae su `<title>` (fechas, resultado y motivo). En celular se dibuja con `width={400}`.
- **YearBars** (`year-bars.tsx`): promedio por operación de cada año en barras que crecen desde el cero (derecha verde, izquierda roja), con el valor con signo y la cantidad de operaciones. Sirve para ver si algo sólo funcionó en una época.
- **StrategyStatGrid / ExitReasonBar** (`strategy-stats.tsx`): las cifras de una prueba (operaciones, acierto, promedio, factor de ganancia, peor racha, ganancia y pérdida media), cada una con su explicación en el `title`; y una barra repartida por cómo terminaron las operaciones (objetivo, stop movido, plazo, stop, liquidación).
- **LimitOrderRow / PositionExtras** (`panel/order-rows.tsx`): una orden límite con reloj dorado, su precio, cuándo vence y «Cancelar» (o «Vencida» / «Cancelada» con el motivo); y bajo una posición, lo que pasó después: stop movido (ícono de flecha hacia arriba en dorado), funding con signo y cuándo cierra por plazo.
- **Frenos de seguridad**: en el planificador, un recuadro con escudo: `risk-3` si sólo avisan y `bear` si bloquean (con el botón desactivado). En Preferencias, cada regla se escribe como una frase con los números editables dentro (inputs de 32 px).

## Portada e ingreso

- **Títulos de sección al estilo exchange:** 32–40 px, peso 700, sin rótulos dorados encima, con un enlace «Ver más ›» a la derecha si aplica.
- **Portada:** precios reales arriba del título (sin cápsulas ni puntos que parpadean), teléfono realista (`_landing/phone-mockup.tsx`: marco de titanio, isla, barra de estado, menú inferior, notificación que entra en ciclo) y preguntas frecuentes en `<details>`.
- **Ingreso y registro:** en escritorio, panel de marca con foto, beneficios y precios; formulario en una tarjeta con campos de 48 px con ícono, botón para ver la contraseña y, al registrarse, medidor de seguridad.

## Panel del día (orden fijo)

1. **Resumen:** qué pasó en 24 horas (puntos numerados en dorado), eventos a vigilar, quién escribió el análisis y el medidor Fear & Greed con el mercado total.
2. **Noticias importantes:** tarjetas con borde izquierdo del color del sentimiento, por qué importa y las monedas afectadas.
3. **Movimientos del mercado:** bolsa de EE.UU., oro y dólar; las que más suben y bajan; y dónde entra el dinero apalancado (open interest).
4. **Tu balance:** valor total grande, variación desde el inicio, gráfico del balance, posiciones abiertas (con Cerrar) y cerradas.
5. **Decisiones:** tabla "Qué dice cada análisis" (Técnico, Fundamental, Ambos → Long, Short o Esperar) y las ideas para operar con el formulario de dinero simulado.

Un menú de atajos (`section-nav.tsx`) queda fijo bajo la barra superior en pantallas grandes. El modo "híbrido" se muestra como **Ambos**.

Las ideas completas viven en **Operaciones** (`/panel/operaciones`): tarjetas por idea (con su origen: la estrategia y su evidencia, o «Del análisis · sin prueba con el pasado») y una pantalla por operación con el gráfico de niveles, el porqué, «La prueba del pasado», las noticias, la tabla «Por qué Nx de apalancamiento», el planificador (cómo entrar: a mercado o límite; apalancamiento; monto; cómo manejarla después: stop a la entrada, stop móvil y plazo; y el botón «Agregar a mis operaciones del día») y los pasos para hacerla en Binance, que cambian con el tipo de orden y el plan. Abajo de las ideas va «Tu historial como trader».

**Estrategias** (`/panel/estrategias`): las señales de hoy (usadas primero, después las descartadas con su motivo), una tarjeta por estrategia con su evidencia, cifras y barras por año, la metodología y las monedas filtradas. Cada estrategia tiene su pantalla con las reglas, cómo sale, el resultado completo, la tabla por moneda y el gráfico de sus operaciones en la moneda elegida.

## Reglas de comportamiento

- Cada vista tiene un foco:
  - en el panel, el resumen primero y las decisiones al final, en el orden de arriba;
  - en las ligas, la lista y el ranking;
  - en las preferencias, el formulario por secciones.
- Todo estado vacío tiene una acción clara (un botón secundario).
- **Movimiento** (`globals.css`), siempre con propósito y apagado por completo con `prefers-reduced-motion`:
  - `animate-fade-up`: entrada de 0,6 s al cargar, con retrasos escalonados de 80 ms;
  - `reveal`: aparece al entrar en pantalla (animación ligada al scroll; en navegadores sin soporte se ve directo);
  - `draw-line`: las líneas de datos se dibujan solas (el path necesita `pathLength="1"`);
  - `gauge-needle`, `animate-candle`, `count-up`: el medidor gira, las velas crecen y los contadores suben hasta su valor;
  - `animate-marquee` (cinta de precios de la portada, se detiene con el mouse), `animate-float` (teléfono y tarjetas flotantes) y `animate-pulse-soft` (punto "en vivo");
  - al pasar el mouse: colores en 150 ms y, en tarjetas, subir 2 a 4 px.
- **Fotos** (sólo en la portada): de Unsplash con licencia libre, pedidas ya achicadas (`?w=…&auto=format&fit=crop`) y optimizadas por `next/image`. Van con un velo oscuro (`board`) para que el texto se lea, y las decorativas con `alt=""`.
- Los controles son nativos antes que hechos a mano: `details`, `input type="range"`, radios y `select`.
- Las clases se combinan siempre con `cn` (clsx + tailwind-merge).

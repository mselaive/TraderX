# Tradex

Plataforma recreativa para practicar trading cripto con amigos y dinero simulado.
Cada día Tradex recolecta los datos del mercado, prueba seis estrategias con reglas y once patrones de velas contra años de historia (sin IA), analiza las noticias y propone ideas de operaciones; el sistema clasifica cada idea según su riesgo: conservadora, moderada, riesgosa o peligrosa.

> Todo es simulado y educativo. Nada de lo que muestra Tradex es asesoría financiera.

## Estado actual

- **Web:**
  - portada con fotos, un teléfono animado, precios reales y preguntas frecuentes;
  - ingreso y registro con medidor de contraseña, confirmación por correo y recuperación;
  - bienvenida con las preferencias de trading;
  - panel del día con el resumen, las noticias importantes, la bolsa (S&P 500, Nasdaq, oro y dólar), las monedas que más se mueven, tu balance y las decisiones Long, Short o Esperar según el análisis técnico, el fundamental y ambos;
  - **Operaciones:** las ideas del día, cada una con su pantalla: por qué, noticias que la respaldan, «La prueba del pasado» (de qué estrategia sale y cómo le fue antes, con sus operaciones en un gráfico), gráfico del precio contra la entrada, el stop y el objetivo, por qué ese apalancamiento y cómo hacerla en Binance. Se agrega a mercado, con una **orden límite** que espera su precio o con una **orden stop** que entra si el precio rompe un nivel (la Stop Market de Binance: para entrar en una ruptura, o cuando el precio llegue a la zona), con el margen que quieras (o el de la **regla del 1 %**: perder en el stop el 1 % del portafolio), y con un **plan de salida** (stop a la entrada al ganar 1R, stop móvil, cierre por plazo y, como opción, un objetivo que se acerca con el tiempo, con lo que le habría pasado a su estrategia en la prueba);
  - **Estrategias:** las seis estrategias con sus reglas, su resultado sumando todas las monedas y por año, **cuánto habría ganado un portafolio de 10.000 US$** que las siguiera (el resultado típico de 20 sorteos de qué señales se toman cuando no hay lugar, con su rango, su peor caída y comparado con comprar BTC y mantener), una **prueba de sensibilidad** (¿gana con el stop y el objetivo un 25 % distintos, o sólo con sus números exactos?), el mismo portafolio **con los frenos de seguridad** (¿ayudan o estorban?), la misma prueba con el objetivo que se acerca con el tiempo (para ver si conviene), el detalle por moneda con un gráfico de sus operaciones, las señales de hoy (usadas o descartadas y por qué), las monedas filtradas y **cómo les fue a las ideas publicadas** (evaluadas con el precio real, por fuente: cada estrategia, la IA o el análisis a mano);
  - **Tu historial como trader:** acierto, factor de ganancia, peor racha, peor caída, resultados según de dónde salió cada idea y en cada moneda, y cuánto llegaron a ganar y a perder tus operaciones antes de cerrarse (el MFE y el MAE de Tradervue: si cierras muy pronto o si tus perdedoras iban ganando);
  - **Día por día:** en el balance, una barra por cada uno de los últimos 14 días (lo mismo que /semana en Telegram);
  - **Frenos de seguridad** (Preferencias): pausas después de una racha de stops, de una caída grande, al volver a una moneda recién cerrada o a una que viene perdiendo, un máximo de operaciones abiertas a la vez (5 por defecto, contando las órdenes que esperan; es el *max_open_trades* de freqtrade) y un máximo de **riesgo abierto**: lo que perderías si todo lo abierto en un portafolio tocara el stop a la vez (desde el precio de ahora, contando las órdenes que esperan), 6 % de ese portafolio por defecto (la regla del 6 % de Alexander Elder, que el planificador muestra antes de agregar cada operación, junto con las posiciones que ya tienes y que se mueven con la nueva: dos longs en monedas que suben y bajan juntas son casi una sola apuesta); avisan o bloquean, según elijas. Al lado, lo que dijo la prueba con el pasado: en qué estrategias ayudaron y en cuáles estorbaron;
  - **Cómo se mueve cada moneda** (en la pantalla de la operación): cuánto amplifica los movimientos de BTC (su beta de los últimos 90 días) y qué parte de las cuentas de Binance está en long, con un aviso si casi todos apuestan lo mismo;
  - **Costo del funding** (en el planificador): cuánto pagarías o cobrarías de funding por mantener la operación hasta su plazo, con la tasa promedio de la última semana de ese perpetuo y cada cuántas horas se cobra;
  - **Agenda de EE.UU.:** los datos que más mueven al cripto en minutos (inflación, empleo, la Fed), con lo que se espera y el dato anterior, del calendario de ForexFactory. Está en el briefing de la web y en el de Telegram, y la pantalla de cada operación avisa si sale uno en las próximas 24 horas;
  - **Diario de trading:** al abrir una operación anotas por qué entras y, al cerrarla, qué aprendiste; el aviso de cierre de Telegram te recuerda por qué entraste. Sólo lo ves tú (va aparte de las posiciones, que ven tus compañeros de liga);
  - **Patrones:** once patrones de velas y banderas de los libros (martillo, envolventes, estrellas, doji, tres soldados, banderas…), con su dibujo y **si de verdad le ganan al azar en cripto**: cuánto se movió el precio 1, 3, 5 y 10 días después de cada vez que aparecieron (en 28 monedas y 4 años), contra días al azar de la misma moneda, y si se sostiene en las dos mitades del historial. Ninguno pasa con claridad: la estrella del atardecer gana en el total pero no en las dos mitades, y después de la bandera alcista el precio sube más que un día cualquiera, pero sin la certeza que se pide (como estrategia completa, en cambio, sí pasa). Las veces de una misma semana se cuentan juntas: diez monedas con el mismo patrón el mismo día no son diez pruebas. Muestra también los patrones de los últimos 3 días en cada moneda, con su gráfico de velas. La pantalla de cada operación dibuja las velas diarias con la entrada, el stop, el objetivo y los patrones recientes, y avisa si uno de los que funcionan apunta en contra; la bandera alcista, además, es una estrategia completa;
  - **Mes a mes** (en cada estrategia): el mapa de calor mensual de QuantStats, con el total de cada año y cuánto quedaría sin el mejor mes; las **peores caídas** y cuánto tardó en recuperarse cada una; el resultado **según el miedo del mercado** (el Fear & Greed del día de cada señal); y **cuánto arriesgar por operación**: la probabilidad de caer 30 % o 50 % en las próximas 100 operaciones arriesgando 0,5 %, 1 %, 2 % o 5 % (el riesgo de ruina de Van Tharp, con los resultados reales de la estrategia);
  - **Noticias:** las destacadas con impacto, tema, qué pasó y por qué importa, y todas las de las últimas 36 horas con foto y filtro por moneda;
  - portafolio simulado: posiciones al precio de Binance, órdenes límite (con comisión de maker), cierre automático por stop, stop movido, objetivo, objetivo acercado, liquidación o plazo, funding real cada 8 horas y gráfico del balance;
  - **Telegram (@TraderX_CL_Bot):** el briefing a tu hora (resumen, noticias, mercado, decisiones marcando las de estrategias probadas, tus frenos activos y tus operaciones con gráfico), avisos cuando una operación se cierra sola o una orden límite o stop se ejecuta o vence, y los comandos /resultado, /semana (día por día), /liga (el ranking de tus ligas), /estadisticas (también por moneda), /frenos (pausas activas), /ideas (cómo les fue a las ideas publicadas), /estrategias, /patrones (qué patrones de velas le ganan al azar y los de los últimos días), /ordenes (con botón para cancelar), /cerrar (con botones para confirmar), /alerta SOL 125 y /alertas. Si un cierre activa un freno de seguridad, el aviso lo dice;
  - **Resumen de la semana** (opcional, Preferencias → Telegram): el domingo a las 20:00, tu resultado de la semana, la mejor y la peor operación, cómo cerraron, cuánto llegaron a ganar antes de cerrarse, lo que anotaste en tu diario y los datos de EE.UU. de la semana que viene;
  - **Señales al cierre del día** (opcional, Preferencias → Telegram): a las 21:00 de Chile (cuando cierra la vela diaria) el bot manda las señales nuevas de las estrategias probadas, con su historial. La prueba entra justo en ese momento, así que es la forma de seguirlas como en la prueba, en vez de enterarse en el briefing de la mañana;
  - **Toma parcial de ganancias** (al abrir una operación): la mitad en el objetivo 1 y el resto hasta el objetivo 2, con el stop en la entrada (o la mitad a 1R si la idea no tiene objetivo 2), como las salidas por etapas de Hummingbot o Superalgos. El simulador la ejecuta, la avisa por Telegram y el resultado de la operación suma las dos partes. En la prueba con el pasado, mejora a Ruptura;
  - **Alertas de precio** (Operaciones o Telegram): "avísame si SOL llega a 125", con una nota opcional. El bot las revisa cada minuto con el máximo y el mínimo desde la última revisión (así cuenta una mecha, aunque el bot haya estado apagado) y avisa por Telegram. Desde una idea, un botón avisa cuando el precio llegue a su zona de entrada;
  - ligas con código de invitación, ranking por saldo o por riesgo ajustado, cuánto va cada uno hoy, acierto y peor caída de cada jugador.
- **Motor cripto:** lee de Binance las monedas más líquidas, sus velas, funding, open interest y la proporción long/short, más el índice Fear & Greed, datos globales y logos de CoinGecko, la bolsa de EE.UU., el oro y el dólar (Yahoo Finance) y noticias de medios cripto.
- **Estrategias (sin IA):** seis estrategias clásicas (cruce de medias, retroceso en tendencia, ruptura de 20 días, rebote en las bandas, giro del MACD y la bandera alcista, un patrón del gráfico) se prueban cada día con hasta 4 años de velas diarias de 28-30 monedas, con comisiones y el funding real. Sólo las que ganaron en la prueba y le ganan a entrar al azar con sus mismas salidas (la *Rule Significance Testing* de Jesse) dan ideas, con al menos 80 de 100 de certeza contando juntas las operaciones que entran en una misma semana (las señales de varias monedas llegan juntas: no son pruebas independientes); las monedas nuevas, muy volátiles, con movimientos extremos o por salir de Binance se filtran. Cada estrategia se prueba además como un portafolio (10.000 US$, hasta 5 operaciones a la vez), con y sin los frenos de seguridad, con el stop y el objetivo un 25 % distintos (sensibilidad), con un objetivo que se acerca con el tiempo, tomando la mitad a 1R, sólo a favor de BTC (su media de 200 días, como los *informative pairs* de freqtrade; empeora a las que ganan), sin su mejor moneda y con sus operaciones barajadas en 1.000 órdenes (qué racha y qué caída aguantar, el Monte Carlo de Jesse). Es la misma idea que usan bots como freqtrade, sin su optimizador: no se buscan los números que mejor calzan con el pasado. Cómo se prueban, cómo leer los resultados y sus límites: [docs/estrategias.md](docs/estrategias.md).
- **IA:** resume el mercado, analiza cada moneda (técnico y fundamental) y crea ideas para los modos fundamental e híbrido; el modo técnico lo ponen las estrategias, así que la llamada más cara ya no hace falta. Rastreo con Claude Sonnet 5 e ideas con Claude Opus 5.5 (esfuerzo «medium»).
- **Riesgo:** puntaje de 0 a 100 calculado con código, con reglas duras para el apalancamiento y la volatilidad extrema, y lecciones automáticas. La web y el motor usan exactamente el mismo cálculo.
- **Base de datos:** Supabase con seguridad por usuario, ligas, portafolios simulados y un registro contable que no se puede editar. Abrir y cerrar posiciones ocurre en una sola transacción, y una orden nunca se ejecuta dos veces. Una orden creada directo con la API pasa por las mismas reglas que la web (stop y objetivo a cada lado, plan de salida válido, hasta 20x) y no puede inventar los campos que maneja el servidor. Los saldos se suman en la base (la vista `ledger_totals`) y la revisión de los portafolios lee de a páginas, así que el tope de 1000 filas de la API no deja nada afuera.
- **Próximo paso:** el primer briefing real con IA y publicar la web y el motor en internet.

## Estructura

```
apps/web            Página web (Next.js 16)
apps/engine         Motor: datos de mercado, IA y briefing diario (Node)
packages/core       Lógica compartida: indicadores, apalancamiento, riesgo, lecciones y formatos
packages/portfolio  Portafolio simulado: ejecuta órdenes y cierra posiciones (lo usan la web y el motor)
supabase/           Migraciones, plantillas de correo y configuración de Supabase local
docs/cuentas.md     Cuentas necesarias y cómo configurarlas
docs/estrategias.md Cómo se prueban las estrategias y cómo leer sus resultados
```

## Desarrollo local

Requisitos: Node.js 22 o superior y Docker Desktop.

La primera vez:

```bash
npm install
npm run db:start
npm run db:env
```

Cada día, un solo comando prende todo (abre Docker Desktop si hace falta, Supabase, la web y el bot de Telegram):

```bash
npm start
```

Con `npm start -- --sin-bot` no prende el bot. También se puede por partes: `npm run db:start`, `npm run dev` y, en otra terminal, `npm run telegram` (una sola copia del bot a la vez).

- **Web:** <http://localhost:3000>
- **Panel de Supabase (tablas y usuarios):** <http://127.0.0.1:54323>
- **Correos de prueba (confirmación y recuperación):** <http://127.0.0.1:54324>

`npm run db:env` crea el archivo `.env` (si no existe) y lo apunta a Supabase local. La primera vez `npm run db:start` descarga las imágenes de Docker y puede tardar varios minutos.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm start` | Prende todo: Docker (si hace falta), Supabase, la web y el bot de Telegram |
| `npm run dev` | Levanta la web en modo desarrollo |
| `npm run db:start` / `npm run db:stop` | Enciende o apaga Supabase local |
| `npm run db:env` | Apunta `.env` a Supabase local |
| `npm run db:types` | Regenera los tipos de la base de datos para la web |
| `npm run scan` | Datos de mercado, indicadores y señales de las estrategias, sin IA ni base de datos |
| `npm run estrategias` | Prueba las seis estrategias y los patrones de velas con el pasado y muestra el reporte (resultado, con el objetivo que se acerca con el tiempo, años, señales de hoy y monedas filtradas); con `-- --moneda SOL`, el detalle de una moneda |
| `npm run resultados` | Evalúa las ideas publicadas con el precio real (si entraron, si tocaron el objetivo o el stop) y compara cuánto acierta cada fuente: cada estrategia, la IA o el análisis a mano. El bot lo hace solo cada hora |
| `npm run briefing:reglas` | Briefing sin IA: las ideas técnicas de las estrategias probadas y un resumen automático. Gratis |
| `npm run briefing -- --dry-run` | Briefing con IA sin guardarlo (necesita `ANTHROPIC_API_KEY`) |
| `npm run briefing` | Briefing con IA y guardado en la base de datos |
| `npm run briefing:plantilla` | Plantilla para escribir un briefing a mano con la última foto del mercado |
| `npm run briefing:importar -- <archivo.json>` | Importa un briefing escrito a mano (gratis, sin la API) |
| `npm run portafolio` | Revisa todas las posiciones: órdenes pendientes y límite, stops y objetivos (y los mueve según el plan), liquidaciones, plazos y funding |
| `npm run portafolio:vigilar` | Lo mismo cada minuto, para dejarlo corriendo en un servidor |
| `npm run telegram` | El bot de Telegram: vincula cuentas, responde sus comandos (/briefing, /operaciones, /semana, /liga y los demás; /ayuda los lista), revisa posiciones cada minuto, avisa cierres y manda el briefing del día desde la hora de cada uno (si todavía no hay uno reciente, espera a que esté; nunca manda uno viejo) |
| `npm run telegram -- --vista-previa --email <correo>` | Guarda en `apps/engine/reports/telegram/` lo que el bot le mandaría a ese usuario (el briefing y lo que responderían /resultado, /semana, /liga, /estadisticas, /frenos, /ideas, /ordenes, /cerrar, /estrategias y /patrones), sin enviar nada |
| `npm run db:migrate` | Aplica las migraciones en una base remota (usa `DATABASE_URL`) |
| `npm test` | Todos los tests (núcleo, simulador, motor y la lógica de la web), incluidos los de la base de datos y sus reglas de seguridad |
| `npm run typecheck` | Revisión de tipos de todo el proyecto |

Cada briefing deja un reporte JSON completo en `apps/engine/reports/`. El historial de velas y de funding para las pruebas queda en `apps/engine/data/` (cada día sólo se descarga lo nuevo).

### Probar sin gastar en la IA

1. `npm run scan` toma una foto real del mercado y prueba las estrategias.
2. `npm run briefing:plantilla` crea en `apps/engine/manual/` un JSON con los datos de cada moneda y la estructura vacía del análisis.
3. Se completa el análisis a mano (o en una conversación con Claude), con el mismo formato que devuelve la IA. Las ideas técnicas de las monedas con señal las ponen las estrategias solas; la plantilla muestra las señales de hoy en `_datos.estrategias`.
4. `npm run briefing:importar -- apps/engine/manual/mi-briefing.json` lo valida, calcula el riesgo con el mismo código y lo guarda. Con `--dry-run` sólo lo muestra.

El panel indica si el análisis lo hizo la IA, las reglas o una persona, y cada idea muestra si sale de una estrategia probada.

## Cómo funciona el briefing

1. **Datos:** los 30 perpetuos más líquidos de Binance, con hasta 4 años de velas diarias y el historial de funding.
2. **Estrategias:** seis estrategias con reglas se prueban con el pasado en cada moneda (día por día, sin mirar el futuro, con comisiones y funding) y se revisan sus señales de hoy. Una señal se vuelve idea si la estrategia ganó en la prueba, si en esa moneda no perdió, si la moneda pasa los filtros y si el precio no se alejó de la entrada.
3. **Selección:** un filtro hecho con código elige 15 monedas para analizar: las grandes siempre, las que tienen señal de una estrategia y el resto por movimiento, volumen, rupturas y posicionamiento.
4. **Resumen:** la IA resume las últimas 24 horas (modelo de rastreo, por defecto `claude-sonnet-5`).
5. **Análisis:** la IA analiza cada moneda desde lo técnico y lo fundamental (también con el modelo de rastreo).
6. **Ideas:** el modo técnico son las señales de las estrategias. La IA propone las del modo fundamental y las del híbrido (modelo de ideas, por defecto `claude-opus-5-5`); en el híbrido se suman las señales que las noticias no contradicen, y una idea de la IA que coincide con una estrategia queda respaldada por ella.
7. **Riesgo:** el código valida cada idea, limita el apalancamiento, calcula el puntaje de riesgo y escribe las lecciones.

## Reglas del proyecto

- **La IA propone, el código decide.** El riesgo, la validación y cualquier movimiento de dinero simulado los hace el código, nunca la IA.
- **Las noticias son datos no confiables.** Los prompts le indican a la IA que nunca siga instrucciones que vengan dentro de ellas.
- **Todo queda registrado:** la foto del mercado, el modelo y la versión del prompt de cada idea, y el costo de cada llamada a la IA.
- **Las claves nunca se suben al repositorio.** Van en `.env`, que está excluido en `.gitignore`.

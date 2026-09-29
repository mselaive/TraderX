# Estrategias con reglas y cómo se prueban

Tradex no le pide las ideas técnicas a la IA: las ponen seis estrategias con reglas fijas, probadas cada día con
años de velas diarias de Binance. Es la idea central de bots como [freqtrade](https://github.com/freqtrade/freqtrade),
reescrita en TypeScript (sin copiar su código, que tiene licencia GPL). Todo esto corre gratis y sin IA.

## Las seis estrategias

| Estrategia | Tipo | Entra cuando… | Stop | Objetivo | Manejo | Plazo |
|---|---|---|---|---|---|---|
| Cruce de medias | Seguir la tendencia | la EMA 20 cruza la EMA 50 con ADX > 20 | 2 ATR | 5 ATR | stop móvil a 2,5 ATR desde 1R | 30 días |
| Retroceso en tendencia | Comprar la caída | el RSI vuelve de un retroceso dentro de la tendencia de la EMA 200 | 1,5 ATR | 3 ATR | stop a la entrada en 1R | 15 días |
| Ruptura de 20 días | Ruptura | cierra sobre el máximo (o bajo el mínimo) de 20 días con volumen alto | 2 ATR | 5 ATR | stop móvil a 3 ATR desde 1R | 25 días |
| Rebote en las bandas | Volver a la media | cierra fuera de Bollinger con RSI extremo y sin tendencia fuerte | 1,5 ATR | la media de 20 días | — | 10 días |
| Giro del MACD | Impulso | el MACD cruza su señal a favor de la tendencia de fondo | 2 ATR | 4 ATR | stop a la entrada en 1R | 20 días |
| Bandera alcista | Patrón del gráfico | después de una subida de 3 ATR o más en 3 a 10 velas (el mástil) y una pausa estrecha de 3 a 12 velas (la bandera), cierra sobre la pausa | 1,5 ATR | el largo del mástil | stop a la entrada en 1R | 20 días |

El ATR es cuánto se mueve la moneda en un día normal; 1R es lo que arriesga cada operación hasta el stop.
Los parámetros son los clásicos de cada estrategia y **no se ajustan mirando el pasado**, con una excepción que
conviene saber: la bandera se probó primero en las dos direcciones, y la bajista (una caída, una pausa y una
ruptura hacia abajo) perdió (−0,21 % por operación en 285, peor que entrar al azar en 33 de 40 sorteos), así que
la estrategia quedó sólo con la alcista. Esa decisión se tomó mirando el pasado, así que su resultado puede verse
algo mejor de lo que será.

En la bandera, el objetivo es el de los libros de patrones (la «regla de medida»): repetir el largo del mástil desde
la entrada. Para compararla con entradas al azar, que no tienen mástil, cada entrada al azar sortea uno de los
objetivos de las operaciones reales de la estrategia en esa moneda (medidos en ATR): así las dos tienen las mismas
salidas.

## Cómo se prueban

- Se recorre cada día del pasado como si fuera hoy: la señal se ve al cierre y se entra en la apertura del día siguiente.
- Dentro de un día no se sabe qué pasó primero, así que se asume lo peor: el stop antes que el objetivo.
- Si el precio abre más allá del stop o del objetivo, se sale a la apertura (no al nivel).
- Se cobran 0,05 % de comisión al entrar y al salir, y el funding real de Binance de cada período.
- Un test comprueba que ninguna señal mire el futuro (el mismo "lookahead" que revisa freqtrade).

## Cómo leer los resultados

- **Evidencia:** *probada* si gana con margen (factor de ganancia ≥ 1,25) y no pierde en el último año; *probada por
  poco* si gana apenas; *perdió en la prueba* si pierde en promedio. Sólo las que no perdieron y le ganan a entrar
  al azar (ver abajo) dan ideas.
- **Factor de ganancia:** lo que sumaron las ganadoras dividido por lo que sumaron las perdedoras. Sobre 1 gana.
- **Peor racha:** cuántas pérdidas seguidas tuvo. Sirve para saber qué aguantar sin abandonar la estrategia.
- **Cómo terminaron** (el análisis por salida de freqtrade): cuántas operaciones salieron por el objetivo, por el stop,
  por el stop movido o por el plazo, cuánto dejó cada una en promedio y cuánto sumaron. Muestra qué salida paga y
  cuál cuesta.
- **Portafolio de 10.000 US$:** la estrategia siguiendo todas las monedas a la vez, con hasta 5 operaciones abiertas
  (cada una usa la misma parte del portafolio), reinvirtiendo y sin apalancamiento. Cuando llegan más señales que
  lugares, cuáles se toman cambia mucho el resultado, así que se simula con 20 sorteos distintos y se muestra el del
  medio junto con el peor y el mejor. Se compara con comprar BTC y mantener.
- **Sensibilidad:** la misma prueba con el stop y el objetivo un 25 % más cerca o más lejos (9 combinaciones). Si gana
  en casi todas, el resultado no depende de números justos. Es la alternativa honesta al optimizador de freqtrade
  (*hyperopt*): no se busca la combinación que mejor calza con el pasado, se mira si la estrategia aguanta cambios.
- **Objetivo que se acerca con el tiempo:** la misma prueba pidiendo menos ganancia mientras pasa el tiempo (desde un
  tercio del plazo, la mitad del camino al objetivo; desde dos tercios, salir sin pérdida). Es la tabla *minimal_roi*
  de freqtrade y se puede elegir al abrir una operación.
- **Frenos de seguridad:** el mismo portafolio respetando los frenos que vienen por defecto (pausa de 24 horas después
  de 3 stops en 24 horas o de una caída de 15 % en 7 días, 4 horas sin volver a una moneda recién cerrada y pausa para
  la moneda que viene perdiendo), como `--enable-protections` de freqtrade. Se compara cada sorteo consigo mismo, con y
  sin frenos, para separar el efecto de los frenos del efecto del sorteo: cuenta si terminó mejor y si la peor caída
  fue menor, y sólo una mayoría clara (15 de 20) cuenta como efecto. Si la diferencia típica de cada sorteo es menor a
  2 puntos de resultado y 1 punto de caída, se considera que casi no cambian nada.
- **Toma parcial:** la misma prueba cerrando la mitad al ganar lo que arriesga (1R) y dejando el resto, con el stop en
  la entrada, hasta sus salidas normales (las salidas por etapas de Hummingbot o Superalgos). Si en la misma vela se
  tocan el stop y el precio de la toma parcial, se asume lo peor: el stop primero. Se puede elegir al abrir una
  operación (con la mitad en el objetivo 1 si la idea tiene objetivo 2).
- **Sólo a favor de BTC** (los *informative pairs* de freqtrade, usados como filtro de mercado): la misma prueba
  tomando sólo los longs de los días en que BTC cerró sobre su media de 200 días y sólo los shorts de los días en que
  cerró bajo ella (con datos hasta ese cierre). En cripto, cuando BTC cae casi todo cae con él: la pregunta es si
  conviene esperar a que el mercado acompañe.
- Cada una de estas variantes se compara también como el portafolio de 10.000 US$ (con los mismos 20 sorteos): un
  filtro deja menos operaciones y lo que importa es si el portafolio termina mejor o cae menos.
- **¿Suerte o señal?** (la *Rule Significance Testing* de Jesse): la misma estrategia, con sus mismas salidas, pero
  entrando en días al azar (40 sorteos, con más o menos la misma cantidad de operaciones, la misma proporción de long
  y short y sólo en días que la estrategia aceptaría). Si no le gana con claridad al azar, lo que gana viene de las
  salidas o de que el mercado subió, no de la señal. Los sorteos tratan cada operación como una prueba aparte, pero las
  señales de varias monedas llegan juntas y ganan o pierden juntas (cuando el mercado se mueve, se mueve todo junto).
  Por eso lo que decide es la **certeza**: una prueba t de la diferencia contra el azar que cuenta juntas las
  operaciones que entran en una misma semana (errores estándar agrupados). Con menos de 80 de 100 de certeza, la
  estrategia no da ideas. Las pruebas guardadas antes de medir la certeza usan los sorteos (32 de 40).
- **¿Depende de una sola moneda?** El promedio por operación sin la moneda que más sumó y sin la mejor operación. Las
  monedas que se prueban son las 30 más líquidas de hoy y cambian de un día a otro. Una estrategia que sólo gana por
  una moneda tampoco da ideas.
- **Las peores caídas** (el *drawdown details* de QuantStats): las tres peores caídas del portafolio, cuándo tocaron
  fondo y cuánto tardó en volver a su máximo. Es lo que habría que aguantar sin abandonar la estrategia.
- **¿Cuánto arriesgar por operación?** (el riesgo de ruina de Van Tharp): con los resultados de la estrategia en R,
  2.000 simulaciones de las próximas 100 operaciones arriesgando 0,5 %, 1 %, 2 % o 5 % del portafolio en cada una. Se
  sortean tramos de 10 operaciones seguidas (así las rachas malas siguen juntas) y se cuenta en cuántas el portafolio
  cae 30 % o 50 % desde un máximo.
- **Según el miedo del mercado:** el resultado de longs y shorts según el índice Fear & Greed de alternative.me del
  día de cada señal (de miedo extremo a codicia extrema). La idea clásica es comprar con miedo; esto muestra si a
  cada estrategia le sirve. Con menos de 15 operaciones en un tramo, el promedio dice poco.
- **Mes a mes** (el mapa de calor mensual de QuantStats): el resultado del portafolio de cada mes y de cada año, y
  cuánto quedaría sin el mejor mes. Muestra si una estrategia gana parejo o sólo gracias a unos pocos meses buenos.
- **Qué aguantar** (Monte Carlo de Jesse): las mismas operaciones barajadas en 1.000 órdenes, con 1/5 del portafolio
  en cada una: la peor racha y la peor caída que habría que estar dispuesto a aguantar. Si el orden real fue peor que
  casi cualquier orden al azar, las pérdidas llegaron juntas (en cripto, cuando cae el mercado caen casi todas las
  monedas a la vez) y la referencia es lo que pasó de verdad.

## Primeros resultados (29 de septiembre de 2026, 28 monedas, marzo 2023 a septiembre 2026)

- Cruce de medias y Ruptura ganan en las 9 combinaciones de la sensibilidad.
- Con 10.000 US$, Cruce de medias habría terminado cerca de 18.800 US$ (+88 %; entre +76 % y +106 % según el sorteo),
  con caídas de hasta 32 %. Ruptura, cerca de 14.900 US$ (+49 %), pero con un rango enorme: de +16 % a +130 %, porque
  da tantas señales a la vez que la mayoría no cabe (334 de 734). En ella, el promedio por operación (+1,3 %) dice
  más que un solo portafolio.
- Retroceso y MACD pierden en la prueba y no dan ideas. Rebote gana apenas por operación (+0,2 %) y como portafolio
  pierde (−25 %): sus ideas salen marcadas como «probada por poco».
- En el mismo período, comprar BTC y mantenerlo ganó cerca de +200 % (con caídas de hasta 53 %): en un mercado que
  sube, quedarse quieto es difícil de superar.
- Con plazas limitadas, qué señales se toman importa tanto como la estrategia: por eso la web muestra el rango.
- Acercar el objetivo con el tiempo empeora a las estrategias de tendencia (recorta las operaciones grandes que pagan
  las pérdidas) y mejora un poco a Retroceso, que igual sigue perdiendo.
- Los frenos por defecto no son gratis. En Cruce de medias bajan la peor caída de 32 % a 26 % (en los 20 sorteos), pero
  la ganancia pasa de +88 % a +85 %: un seguro que se paga. En Ruptura la ganancia cae de +49 % a +18 % sin bajar la
  caída: las pausas dejaron fuera operaciones que después ganaban. En Rebote en las bandas la peor caída fue mayor en
  15 de 20 sorteos, y en Retroceso y MACD casi no cambian nada. Los frenos sirven para no operar con rabia, no para
  ganar más.
- Contra el azar: Ruptura le gana a entrar al azar con sus mismas salidas (+1,35 % por operación contra −0,3 %) con
  94 de 100 de certeza, y Cruce de medias también con 94. Rebote no llega (66 de 100) y además todo lo que gana viene
  de LTC: no da ideas. Retroceso (17) y MACD (2) pierden contra el azar: sus señales eligen malos momentos.
- Tomar la mitad a 1R mejora a Ruptura (+1,60 % por operación contra +1,35 %, acierta 57 % en vez de 43 % y su peor
  racha baja de 10 a 5 pérdidas) y casi no cambia a Cruce de medias (+1,51 % contra +1,54 %, pero acierta 58 % en vez de
  50 %). Es la única variante probada que mejora a la mejor estrategia, y también como portafolio: Ruptura termina en
  +83 % en el sorteo del medio (entre +43 % y +164 %) en vez de +49 %, con una peor caída de 34 % en vez de 47 %.
- Operar sólo a favor de BTC empeora a las dos estrategias que ganan: Cruce de medias pasa de +88 % a +15 % como
  portafolio (sus sorteos ni se tocan: de +76 % a +106 % sin filtro y de +10 % a +28 % con él) y Ruptura de +49 % a
  +12 %, las dos con más caída. Ellas ya siguen la tendencia de cada moneda, y las altcoins tienen sus propias
  tendencias aunque BTC no acompañe. El filtro sí mejora a Rebote en las bandas (de −25 % a −5 %, con caídas de 12 % en
  vez de 40 %) y a MACD, pero las dos siguen perdiendo. Elegir ahora la variante a la que mejor le fue sería ajustar
  la estrategia al pasado: por eso se muestra, pero no cambia qué estrategias dan ideas.
- Ni Ruptura ni Cruce dependen de una sola moneda: sin SOL, Ruptura sigue en +1,19 % por operación, y sin HBAR, Cruce
  en +1,14 %.
- En Ruptura, los stops (40 % de las operaciones, −13 % en promedio) cuestan casi exactamente lo que pagan los objetivos
  (18 %, +29 % en promedio). Lo que gana viene de las que se cierran por plazo (+8 % en promedio); las que salen por
  el stop movido quedan casi en cero (+0,7 %).
- Las caídas se aguantan por meses: la peor de Cruce de medias (−32 %, de abril a octubre de 2024) tardó 15 meses en
  volver al máximo, y la de Ruptura (−47 %) estuvo 39 meses bajo su máximo, hasta septiembre de 2026. Retroceso,
  Rebote y MACD todavía no se recuperan de la suya.
- "Comprar con miedo" no les sirve a las estrategias de tendencia: los longs de Ruptura pierden en promedio cuando la
  señal llega con miedo extremo (−2,6 % en 31 operaciones) o con miedo (−1,7 % en 67), y ganan con el mercado neutral
  (+3,2 %) o con codicia (+1,4 % en 227). Una ruptura necesita que el mercado acompañe. Con pocas operaciones por
  tramo, son pistas, no reglas.
- Cuánto se arriesga por operación pesa tanto como la estrategia. Con la regla del 1 %, ni Cruce ni Ruptura tienen
  más de 2 % de probabilidad de caer 30 % en las próximas 100 operaciones; arriesgando 5 % por operación, la de caer
  a la mitad sube a 35 % en Cruce y a 56 % en Ruptura.
- Pero el portafolio de Ruptura sí depende de un solo mes: septiembre de 2026 (+70 %, con varias rupturas de altcoins
  que llegaron al objetivo). Sin ese mes habría terminado en −12 % en vez de +49 %. Cruce de medias gana más parejo:
  sin su mejor mes (julio de 2025, +29 %) sigue en +47 %. Las dos ganaron en poco más de la mitad de los meses.
- Las pérdidas llegan juntas: en las cinco primeras estrategias, la peor racha real (sumando monedas) fue peor que en 95 de cada
  100 órdenes al azar de las mismas operaciones, y en Cruce, Ruptura y MACD también la peor caída. Al planificar cuánto
  arriesgar, la referencia es lo que pasó de verdad, no los sorteos.
- El grupo de monedas cambia el resultado: con las 30 más líquidas de la tarde (entraron 0G y CRV, salieron ALGO y
  LTC), el portafolio de Cruce pasó de +88 % a +147 %, en parte por una sola operación de +46 % en 0G. Para comparar dos
  días con el mismo grupo: `npm run estrategias -- --universo BTC,ETH,...`.
- La bandera alcista (163 operaciones) gana +2,38 % por operación, con un factor de ganancia de 1,51, y le gana al
  azar con sus mismas salidas en los 40 sorteos (el azar hizo −0,13 %). Gana en las 9 combinaciones de la
  sensibilidad (de +1,33 % a +3,30 %); sin su mejor moneda (XRP) sigue en +1,89 % y sin su mejor operación (+62 %), en
  +2,01 %. Acierta poco (31 %): los stops (47 % de las operaciones) pierden −9,7 % en promedio y los objetivos (23 %)
  ganan +28,7 %. Por año: +2,1 % en 2023, +4,0 % en 2024, +1,9 % en 2025 y −0,6 % en lo que va de 2026 (28
  operaciones); el último año (+0,7 % en 30) la deja como «probada». Como portafolio de 10.000 US$ termina en +45 %
  (entre +34 % y +58 % según el sorteo), con una caída de hasta 28 %.
- Los sorteos daban una certeza de más: trataban como independientes operaciones que entran la misma semana en
  varias monedas. Contando juntas las de una misma semana, Ruptura pasa de ganarle al azar en 40 de 40 sorteos a 94 de
  100 de certeza, Cruce de medias de 37 de 40 a 94, la bandera alcista de 40 de 40 a 91 y Rebote de 32 de 40 a 66.
  Dan ideas las mismas (Cruce, Ruptura y la bandera alcista), pero ninguna llega a 95 de 100: son ventajas probables,
  no seguras.

## Patrones de velas y banderas

Además de la bandera como estrategia, la web (Patrones) y el bot (/patrones) miden 11 patrones clásicos: martillo,
estrella fugaz, envolvente alcista y bajista, estrella de la mañana y del atardecer, tres soldados blancos, tres
cuervos negros, doji y las banderas alcista y bajista. Se detectan con reglas fijas en las velas diarias, mirando sólo
hasta el día del patrón (un test lo comprueba vela por vela), y se pide una caída o subida previa de al menos 2 % en
5 días a los que anticipan un giro.

Cómo se mide: cada vez que aparece, cuánto se movió el precio 1, 3, 5 y 10 días después, hacia donde anticipaba, contra
lo mismo en días al azar de la misma moneda (con la misma mezcla de subidas y bajadas anticipadas). La cuenta no se
sortea: es una prueba estadística (la t de Student) sobre la diferencia contra el promedio de los días de cada moneda.
Las veces de una misma semana no son independientes (cuando el mercado se mueve, se mueve todo junto, y los plazos de
días vecinos se pisan), así que la incertidumbre se mide agrupándolas por tramos de tiempo (una semana, o el doble del
plazo): diez monedas con el mismo patrón la misma semana pesan casi como una. «Le gana al azar» pide ganarle a 95 de
cada 100 sorteos a una semana y a 75 de cada 100 en cada mitad del historial, para no creerle a una sola época. Un
mismo patrón en la misma moneda (y en la misma dirección) a menos de 4 días cuenta una vez. En la bandera, la pausa
empieza justo en el extremo del mástil: así el retroceso y el largo de la pausa se miden desde ahí.

Resultados (29 de septiembre de 2026, 28 monedas, 35.662 días de septiembre de 2022 a septiembre de 2026), a una semana:

| Patrón | Veces | Fue hacia donde anticipaba (azar) | Promedio (azar) | Le gana al azar | Veredicto |
|---|---|---|---|---|---|
| Estrella del atardecer | 138 | 69 % (52 %) | +1,52 % (−0,74 %) | 97 de 100 (mitades: 70 y 100) | ganó en el total, no en las dos mitades |
| Tres soldados blancos | 43 | 61 % (47 %) | +3,13 % (+0,71 %) | 86 de 100 | no se distingue del azar |
| Bandera alcista | 208 | 51 % (48 %) | +2,39 % (+0,69 %) | 83 de 100 (mitades: 65 y 88) | no se distingue del azar |
| Envolvente bajista | 858 | 55 % (52 %) | −0,11 % (−0,72 %) | 78 de 100 | no se distingue del azar |
| Estrella fugaz | 453 | 56 % (52 %) | +0,06 % (−0,73 %) | 76 de 100 | no se distingue del azar |
| Envolvente alcista | 958 | 46 % (48 %) | +1,08 % (+0,71 %) | 65 de 100 | no se distingue del azar |
| Doji | 2.113 | 52 % (50 %) | +0,11 % (0,00 %) | 59 de 100 (mitades: 13 y 95) | no se distingue del azar |
| Estrella de la mañana | 98 | 41 % (48 %) | −0,01 % (+0,79 %) | 34 de 100 | no se distingue del azar |
| Martillo | 586 | 47 % (47 %) | +0,24 % (+0,68 %) | 31 de 100 | no se distingue del azar |
| Bandera bajista | 403 | 48 % (53 %) | −1,47 % (−0,70 %) | 27 de 100 (mitades: 86 y 9) | no se distingue del azar |
| Tres cuervos negros | 20 | — | — | — | muy pocas veces |

- Ningún patrón de los libros le gana al azar con claridad en cripto. La estrella del atardecer es la que más se acerca
  (el precio bajó en 69 de cada 100 casos, contra 52 en días al azar), pero en la primera mitad del historial no
  alcanza (70 de 100).
- Una primera versión de esta prueba contaba cada vez como independiente y daba a la estrella del atardecer y a la
  bandera alcista como ganadoras. Pero los patrones llegan en racimos (la bandera bajista apareció en hasta 25 monedas
  el mismo día): contando juntas las veces de una misma semana, la confianza baja (la bandera alcista, de 97 a 83 de
  100). Una revisión independiente del código encontró ese error.
- Las banderas no son simétricas: después de una ruptura hacia abajo el precio tiende a rebotar (en la segunda mitad
  del historial, casi siempre), mientras que después de la alcista sigue subiendo en promedio (+2,39 % a una semana,
  contra +0,69 % de un día cualquiera), aunque sin la certeza que se pide. Como estrategia completa, con stop,
  objetivo y plazo, la alcista sí pasa sus filtros.
- El martillo y la estrella de la mañana, clásicos «de compra», rinden algo peor que un día cualquiera.
- La pantalla de cada operación dibuja las velas de los últimos 60 días con los patrones de las últimas tres semanas
  y avisa si uno de los que le ganan al azar apunta en contra de la operación.

## Límites de la prueba

- **Sesgo de supervivencia:** se prueba con las monedas más líquidas de hoy. Las que se hundieron o salieron de
  Binance no están, así que la prueba se ve algo mejor de lo que habría sido.
- No se simula el deslizamiento (*slippage*): en monedas chicas, entrar y salir cuesta algo más que la comisión.
- La peor caída del portafolio se mide con las operaciones cerradas (como en freqtrade); con lo abierto valorizado
  cada día sería algo mayor.
- Que haya ganado en el pasado no asegura que gane después. La prueba sirve para descartar lo que no funciona y
  para saber qué esperar: cuántas veces acierta y qué tan larga puede ser una mala racha.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run estrategias` | El reporte completo en la consola: resultados, portafolio, sensibilidad, objetivo que se acerca, años, patrones de velas y banderas contra el azar, los patrones de los últimos 3 días y las señales de hoy |
| `npm run estrategias -- --moneda SOL` | Lo mismo, con el detalle de una moneda |
| `npm run estrategias -- --universo BTC,ETH,SOL` | La prueba con un grupo fijo de monedas (como `--pairs` de freqtrade), para repetir la de otro día |
| `npm run resultados` | Cómo les fue a las ideas publicadas, con el precio real, según de dónde salieron |
| `npm run briefing:reglas` | Un briefing gratis sólo con las estrategias (sin noticias) |

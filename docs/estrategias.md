# Estrategias con reglas y cómo se prueban

Tradex no le pide las ideas técnicas a la IA: las ponen cinco estrategias con reglas fijas, probadas cada día con
años de velas diarias de Binance. Es la idea central de bots como [freqtrade](https://github.com/freqtrade/freqtrade),
reescrita en TypeScript (sin copiar su código, que tiene licencia GPL). Todo esto corre gratis y sin IA.

## Las cinco estrategias

| Estrategia | Tipo | Entra cuando… | Stop | Objetivo | Manejo | Plazo |
|---|---|---|---|---|---|---|
| Cruce de medias | Seguir la tendencia | la EMA 20 cruza la EMA 50 con ADX > 20 | 2 ATR | 5 ATR | stop móvil a 2,5 ATR desde 1R | 30 días |
| Retroceso en tendencia | Comprar la caída | el RSI vuelve de un retroceso dentro de la tendencia de la EMA 200 | 1,5 ATR | 3 ATR | stop a la entrada en 1R | 15 días |
| Ruptura de 20 días | Ruptura | cierra sobre el máximo (o bajo el mínimo) de 20 días con volumen alto | 2 ATR | 5 ATR | stop móvil a 3 ATR desde 1R | 25 días |
| Rebote en las bandas | Volver a la media | cierra fuera de Bollinger con RSI extremo y sin tendencia fuerte | 1,5 ATR | la media de 20 días | — | 10 días |
| Giro del MACD | Impulso | el MACD cruza su señal a favor de la tendencia de fondo | 2 ATR | 4 ATR | stop a la entrada en 1R | 20 días |

El ATR es cuánto se mueve la moneda en un día normal; 1R es lo que arriesga cada operación hasta el stop.
Los parámetros son los clásicos de cada estrategia y **no se ajustan mirando el pasado**.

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
  salidas o de que el mercado subió, no de la señal. Una estrategia que le gana en menos de 32 de 40 sorteos (80 %) no
  da ideas.
- **¿Depende de una sola moneda?** El promedio por operación sin la moneda que más sumó y sin la mejor operación. Las
  monedas que se prueban son las 30 más líquidas de hoy y cambian de un día a otro. Una estrategia que sólo gana por
  una moneda tampoco da ideas.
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
- Contra el azar: Ruptura le gana a entrar al azar con sus mismas salidas en los 40 sorteos (+1,35 % por operación
  contra −0,3 %) y Cruce de medias en 37 de 40. Rebote le gana en 32 de 40, justo en el límite, pero todo lo que gana
  viene de LTC: desde estas pruebas no da ideas. Retroceso y MACD pierden contra el azar casi siempre: sus señales
  eligen malos momentos.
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
- Pero el portafolio de Ruptura sí depende de un solo mes: septiembre de 2026 (+70 %, con varias rupturas de altcoins
  que llegaron al objetivo). Sin ese mes habría terminado en −12 % en vez de +49 %. Cruce de medias gana más parejo:
  sin su mejor mes (julio de 2025, +29 %) sigue en +47 %. Las dos ganaron en poco más de la mitad de los meses.
- Las pérdidas llegan juntas: en las cinco estrategias, la peor racha real (sumando monedas) fue peor que en 95 de cada
  100 órdenes al azar de las mismas operaciones, y en Cruce, Ruptura y MACD también la peor caída. Al planificar cuánto
  arriesgar, la referencia es lo que pasó de verdad, no los sorteos.
- El grupo de monedas cambia el resultado: con las 30 más líquidas de la tarde (entraron 0G y CRV, salieron ALGO y
  LTC), el portafolio de Cruce pasó de +88 % a +147 %, en parte por una sola operación de +46 % en 0G. Para comparar dos
  días con el mismo grupo: `npm run estrategias -- --universo BTC,ETH,...`.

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
| `npm run estrategias` | El reporte completo en la consola: resultados, portafolio, sensibilidad, objetivo que se acerca, años y señales de hoy |
| `npm run estrategias -- --moneda SOL` | Lo mismo, con el detalle de una moneda |
| `npm run estrategias -- --universo BTC,ETH,SOL` | La prueba con un grupo fijo de monedas (como `--pairs` de freqtrade), para repetir la de otro día |
| `npm run resultados` | Cómo les fue a las ideas publicadas, con el precio real, según de dónde salieron |
| `npm run briefing:reglas` | Un briefing gratis sólo con las estrategias (sin noticias) |

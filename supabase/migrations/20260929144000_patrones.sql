-- Patrones de velas y banderas: la prueba contra el azar en todas las monedas y los patrones de
-- los últimos días. Va junto a la prueba de las estrategias de cada foto del mercado.
alter table public.strategy_reports add column patterns jsonb;

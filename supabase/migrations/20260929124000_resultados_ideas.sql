-- Resultado de cada idea publicada, evaluado con el precio real: cuándo y a cuánto entró,
-- y cuándo y a cuánto salió (objetivo, stop o plazo). Lo escribe el motor.
alter table public.idea_outcomes add column entered_at timestamptz;
alter table public.idea_outcomes add column entry_price numeric;
alter table public.idea_outcomes add column closed_at timestamptz;
alter table public.idea_outcomes add column exit_price numeric;

-- Lo más alto y lo más bajo que tocó el precio mientras la posición estuvo abierta (lo anota el
-- simulador en cada revisión). Con eso se mide cuánto llegó a ganar y a perder cada operación antes
-- de cerrarse (el MFE y el MAE de los diarios de trading como Tradervue o Edgewonk).
alter table public.positions
  add column max_price numeric check (max_price is null or max_price > 0),
  add column min_price numeric check (min_price is null or min_price > 0);

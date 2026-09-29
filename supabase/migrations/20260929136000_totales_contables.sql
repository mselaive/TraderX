-- El saldo de cada portafolio se sumaba en la app leyendo todos sus movimientos, pero la API
-- devuelve como máximo 1000 filas (max_rows). Un portafolio activo junta unos 5 movimientos por
-- operación más el funding cada 8 horas, y la revisión de los portafolios lee varios a la vez: al
-- pasar el tope, el saldo salía mal sin avisar, y con él las fotos del balance que usan las ligas.
-- La base los suma: una fila por portafolio y tipo de movimiento.
-- security_invoker: la vista respeta el RLS de ledger_entries (cada uno ve sólo lo suyo).
create view public.ledger_totals
with (security_invoker = true) as
select portfolio_id, kind, sum(amount) as amount
from public.ledger_entries
group by portfolio_id, kind;

comment on view public.ledger_totals is 'Suma de los movimientos de cada portafolio por tipo. Respeta el RLS de ledger_entries.';

revoke all on public.ledger_totals from public, anon;
grant select on public.ledger_totals to authenticated, service_role;

-- Órdenes stop de entrada ("entra si rompe", la Stop Market de Binance): esperan a que el precio
-- pase un nivel (un long, hacia arriba; un short, hacia abajo) y entonces entran a mercado, con la
-- comisión de taker. Sirven para entrar en una ruptura sin mirar la pantalla. Usan las mismas
-- columnas que las límite: limit_price es el precio de activación, y vencen igual.
alter table public.orders drop constraint orders_order_type_check;
alter table public.orders add constraint orders_order_type_check check (order_type in ('mercado', 'limite', 'stop'));

-- Los avisos de Telegram de las órdenes que esperan (ejecutadas o vencidas) incluyen las stop.
drop index public.orders_pending_alert_idx;
create index orders_pending_alert_idx on public.orders (created_at)
  where alerted_at is null and order_type in ('limite', 'stop') and status <> 'pendiente';

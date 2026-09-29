-- El apalancamiento máximo de una orden nueva es el mismo que permite la web (20x): por la API se
-- podía llegar a 50x. Los cierres no cuentan (copian el apalancamiento de la posición, que pudo ser
-- mayor). NOT VALID no revisa las órdenes viejas, pero sí cada UPDATE: las pendientes de más de 20x
-- se rechazan antes, para que no queden trabadas.
update public.orders
set status = 'rechazada', reject_reason = 'El apalancamiento máximo es 20x.'
where status = 'pendiente' and kind = 'abrir' and leverage > 20;

alter table public.orders add constraint orders_leverage_max check (kind = 'cerrar' or leverage <= 20) not valid;

-- Las órdenes límite que no llegan a su precio a tiempo quedan "vencidas".
-- Va sola en su migración: un valor nuevo de un enum no se puede usar en la misma transacción.
alter type public.order_status add value if not exists 'vencida';

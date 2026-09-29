-- Al crear una orden por la API, el jugador no puede escribir los campos que maneja el servidor.
-- Con un checked_at viejo, una orden límite "se llenaría" con precios de hace meses, y con un
-- created_at inventado se saltaría el vencimiento máximo de 7 días: dos trampas en las ligas.
create function tradex_private.reset_order_server_fields() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    new.created_at := now();
    new.checked_at := null;
    new.alerted_at := null;
    new.executed_at := null;
    new.reject_reason := null;
  end if;
  return new;
end;
$$;

create trigger orders_server_fields
  before insert on public.orders
  for each row execute function tradex_private.reset_order_server_fields();

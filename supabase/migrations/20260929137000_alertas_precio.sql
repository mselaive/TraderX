-- Alertas de precio: "avísame si SOL llega a 125" (como las alertas de TradingView o de los bots de
-- señales). Las crea el jugador desde la web o Telegram; el bot las revisa cada minuto y avisa por
-- Telegram. Sólo el servidor las marca como cumplidas.
create table public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  symbol text not null check (symbol ~ '^[A-Z0-9]{1,20}USDT$'),
  -- 'sube': avisar cuando el precio llegue o pase hacia arriba; 'baja': hacia abajo.
  direction text not null check (direction in ('sube', 'baja')),
  price numeric not null check (price > 0),
  note text check (note is null or char_length(note) <= 140),
  created_at timestamptz not null default now(),
  -- Hasta cuándo se revisó el precio: la próxima revisión mira el rango desde ahí (así una mecha
  -- que tocó el precio mientras el bot estaba apagado igual cuenta).
  checked_at timestamptz,
  triggered_at timestamptz,
  triggered_price numeric
);

create index price_alerts_active on public.price_alerts (symbol) where triggered_at is null;
create index price_alerts_by_user on public.price_alerts (user_id, created_at desc);

alter table public.price_alerts enable row level security;

create policy "Ver mis alertas" on public.price_alerts
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Crear mis alertas" on public.price_alerts
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Borrar mis alertas" on public.price_alerts
  for delete to authenticated using (user_id = (select auth.uid()));
-- Sin política de update: sólo el servidor las marca como cumplidas.

-- Al crear una alerta por la API, el jugador no puede escribir los campos del servidor (una alerta
-- "ya cumplida" no avisaría nunca) y tiene un máximo de alertas activas.
create function tradex_private.check_new_price_alert() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' then
    new.created_at := now();
    new.checked_at := null;
    new.triggered_at := null;
    new.triggered_price := null;
  end if;
  -- Una alerta nueva a la vez por jugador: si no, dos creadas al mismo tiempo verían 19 y pasarían las dos.
  perform pg_advisory_xact_lock(hashtext('price_alerts:' || new.user_id::text));
  if (select count(*) from public.price_alerts where user_id = new.user_id and triggered_at is null) >= 20 then
    raise exception 'Ya tienes 20 alertas activas: borra alguna para crear otra.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger price_alerts_new
  before insert on public.price_alerts
  for each row execute function tradex_private.check_new_price_alert();

revoke all on public.price_alerts from anon;

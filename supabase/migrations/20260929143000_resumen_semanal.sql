-- Resumen de la semana por Telegram (el domingo desde las 20:00, en la hora de cada uno): el
-- resultado, cómo cerraron las operaciones, lo que anotaste en tu diario y los datos de EE.UU. de la
-- semana que viene. Es opcional y viene apagado: cada uno lo enciende en Preferencias → Telegram.
alter table public.trader_profiles
  add column telegram_weekly boolean not null default false,
  add column telegram_last_weekly_at timestamptz;

-- El jugador puede encenderlo o apagarlo; cuándo se le mandó lo escribe sólo el servidor.
grant update (telegram_weekly) on public.trader_profiles to authenticated;

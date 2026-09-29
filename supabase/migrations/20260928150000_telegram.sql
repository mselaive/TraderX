-- Avisos por Telegram. Cada usuario vincula su chat desde la web con un código de un solo
-- uso que el bot recibe con /start. El chat vinculado sólo lo escribe el servidor, así
-- nadie puede mandar los avisos de otro a un chat ajeno.

alter table public.trader_profiles
  add column telegram_chat_id bigint unique,
  add column telegram_username text,
  add column telegram_link_code text unique,
  add column telegram_link_expires_at timestamptz,
  add column telegram_briefing boolean not null default true,
  add column telegram_alerts boolean not null default true,
  add column telegram_last_briefing_at timestamptz;

-- Hasta ahora los usuarios podían editar cualquier columna de sus preferencias. Desde aquí
-- sólo las que les corresponden: el chat de Telegram lo fija el servidor.
revoke update on public.trader_profiles from authenticated;
grant update (
  experience, mode, technical_weight, max_risk, max_leverage, horizon, watchlist, excluded_symbols,
  briefing_hour, timezone, notify_email, onboarded_at, updated_at,
  telegram_link_code, telegram_link_expires_at, telegram_briefing, telegram_alerts
) on public.trader_profiles to authenticated;

-- Posiciones cerradas solas (stop, objetivo o liquidación) que ya se avisaron por Telegram.
alter table public.positions add column alerted_at timestamptz;
create index positions_pending_alert_idx on public.positions (closed_at)
  where alerted_at is null and status <> 'abierta';

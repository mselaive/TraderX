-- Aviso de las señales de las estrategias al cierre del día (00:00 UTC, las 21:00 en Chile). La
-- prueba de las estrategias entra en la apertura del día siguiente, así que para seguirlas como en
-- la prueba hay que saberlo apenas cierra la vela, no en el briefing de la mañana. Es opcional y
-- viene apagado: cada uno lo enciende en Preferencias → Telegram.
alter table public.trader_profiles
  add column telegram_signals boolean not null default false,
  add column telegram_last_signals_at timestamptz;

-- El jugador puede encenderlo o apagarlo; cuándo se le avisó lo escribe sólo el servidor.
grant update (telegram_signals) on public.trader_profiles to authenticated;

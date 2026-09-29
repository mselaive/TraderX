-- Resultado día por día (como /daily de freqtrade): el último valor de un portafolio en cada día,
-- con los días de la zona horaria de quien pregunta. Corre con los permisos de quien la llama,
-- así cada jugador sólo ve los portafolios que ya puede ver.
create function public.daily_equity(p_portfolio uuid, p_time_zone text, p_since timestamptz)
returns table (day date, equity numeric)
language sql stable security invoker set search_path = '' as $$
  select distinct on (s.local_day) s.local_day, s.equity
  from (
    select (taken_at at time zone p_time_zone)::date as local_day, equity, taken_at
    from public.portfolio_snapshots
    where portfolio_id = p_portfolio and taken_at >= p_since
  ) s
  order by s.local_day, s.taken_at desc;
$$;

revoke all on function public.daily_equity(uuid, text, timestamptz) from public, anon;
grant execute on function public.daily_equity(uuid, text, timestamptz) to authenticated, service_role;

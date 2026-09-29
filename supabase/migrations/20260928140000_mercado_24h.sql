-- La portada dibuja las últimas 24 horas de cada moneda (junto al cambio de 24 h),
-- no los últimos 30 días: así la línea y el porcentaje siempre cuentan lo mismo.
drop function public.latest_market();
create function public.latest_market()
returns table (
  symbol text,
  base_asset text,
  name text,
  image text,
  last_price numeric,
  change_24h_pct numeric,
  closes_30 jsonb,
  spark_24h jsonb,
  taken_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select
    u ->> 'symbol',
    u ->> 'baseAsset',
    u ->> 'name',
    u ->> 'image',
    (u ->> 'lastPrice')::numeric,
    (u ->> 'change24hPct')::numeric,
    coalesce(u -> 'closes30', '[]'::jsonb),
    coalesce(u -> 'spark24h', '[]'::jsonb),
    s.taken_at
  from (select data, taken_at from public.market_snapshots order by taken_at desc limit 1) s,
       jsonb_array_elements(s.data -> 'universe') u
  limit 20;
$$;

revoke all on function public.latest_market() from public;
grant execute on function public.latest_market() to anon, authenticated;

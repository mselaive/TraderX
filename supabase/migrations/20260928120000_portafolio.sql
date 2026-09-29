-- Portafolio simulado: órdenes de abrir y cerrar, estado de las posiciones,
-- historial del balance y precios públicos para la portada.

-- Órdenes: además de abrir, se puede pedir cerrar una posición.
alter table public.orders add column kind text not null default 'abrir' check (kind in ('abrir', 'cerrar'));
alter table public.orders add column position_id uuid references public.positions (id) on delete set null;
alter table public.orders alter column margin drop not null;
alter table public.orders add constraint orders_margin_required check (kind = 'cerrar' or margin is not null);

-- Posiciones: precio y resultado del último cálculo, comisiones y motivo de cierre.
alter table public.positions add column idea_id uuid references public.ideas (id) on delete set null;
alter table public.positions add column last_price numeric;
alter table public.positions add column unrealized_pnl numeric(14, 2) not null default 0;
alter table public.positions add column fees numeric(14, 2) not null default 0;
alter table public.positions add column close_reason text check (close_reason in ('stop', 'objetivo', 'liquidacion', 'manual'));
alter table public.positions add column updated_at timestamptz not null default now();
create index positions_open_idx on public.positions (status) where status = 'abierta';

-- Historial del balance: una fila por portafolio cada vez que corre el motor.
create table public.portfolio_snapshots (
  id bigint generated always as identity primary key,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  taken_at timestamptz not null default now(),
  equity numeric(14, 2) not null,
  cash numeric(14, 2) not null,
  margin_used numeric(14, 2) not null,
  unrealized_pnl numeric(14, 2) not null
);
create index portfolio_snapshots_idx on public.portfolio_snapshots (portfolio_id, taken_at desc);

alter table public.portfolio_snapshots enable row level security;
create policy "Ver el historial de portafolios visibles" on public.portfolio_snapshots
  for select to authenticated using (tradex_private.can_view_portfolio(portfolio_id));

-- El ranking de la liga usa el valor total (efectivo + margen + resultado abierto),
-- no sólo el efectivo, para que abrir una posición no parezca una pérdida.
create or replace function public.league_standings(p_league uuid)
returns table (user_id uuid, display_name text, balance numeric, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select
    m.user_id,
    p.display_name,
    coalesce(cash.total, 0) + coalesce(open_positions.value, 0) as balance,
    m.joined_at
  from public.league_members m
  join public.profiles p on p.id = m.user_id
  left join public.portfolios pf on pf.league_id = m.league_id and pf.user_id = m.user_id
  left join lateral (
    select sum(l.amount) as total from public.ledger_entries l where l.portfolio_id = pf.id
  ) cash on true
  left join lateral (
    select sum(pos.margin + pos.unrealized_pnl) as value
    from public.positions pos
    where pos.portfolio_id = pf.id and pos.status = 'abierta'
  ) open_positions on true
  where m.league_id = p_league
    and tradex_private.is_league_member(p_league)
  order by balance desc, m.joined_at;
$$;

-- Precios de la última foto del mercado, visibles sin iniciar sesión (sólo datos públicos
-- del mercado, para la portada).
create function public.latest_market()
returns table (symbol text, base_asset text, last_price numeric, change_24h_pct numeric, taken_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select
    u ->> 'symbol',
    u ->> 'baseAsset',
    (u ->> 'lastPrice')::numeric,
    (u ->> 'change24hPct')::numeric,
    s.taken_at
  from (select data, taken_at from public.market_snapshots order by taken_at desc limit 1) s,
       jsonb_array_elements(s.data -> 'universe') u
  limit 20;
$$;

revoke all on function public.latest_market() from public;
grant execute on function public.latest_market() to anon, authenticated;

-- Tradex: esquema inicial.
-- Reglas generales:
--   * Todas las tablas públicas tienen seguridad por filas (RLS) activada.
--   * Los datos de mercado e ideas los escribe sólo el motor (con la clave secreta).
--   * Cada usuario sólo ve sus propios datos; en una liga ve el portafolio de sus compañeros.
--   * El registro contable (ledger_entries) no se puede editar ni borrar.

create schema if not exists tradex_private;

-- ============================================================
-- Tipos
-- ============================================================
create type public.analysis_mode as enum ('tecnico', 'fundamental', 'hibrido');
create type public.risk_level as enum ('conservadora', 'moderada', 'riesgosa', 'peligrosa');
create type public.trade_direction as enum ('long', 'short');
create type public.trade_horizon as enum ('intradia', 'swing', 'posicion');
create type public.idea_status as enum ('pendiente', 'activa', 'objetivo', 'stop', 'liquidada', 'expirada');
create type public.order_status as enum ('pendiente', 'ejecutada', 'rechazada', 'cancelada');
create type public.position_status as enum ('abierta', 'cerrada', 'liquidada');
create type public.ledger_kind as enum (
  'deposito', 'margen_bloqueado', 'margen_liberado', 'pnl_realizado', 'funding', 'comision', 'liquidacion'
);

-- ============================================================
-- Usuarios
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 40),
  avatar_url text,
  created_at timestamptz not null default now()
);

-- "Tus ideales": se llena con un formulario normal (sin IA).
create table public.trader_profiles (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  experience text not null default 'principiante' check (experience in ('principiante', 'intermedio', 'avanzado')),
  mode public.analysis_mode not null default 'hibrido',
  technical_weight numeric(3, 2) not null default 0.50 check (technical_weight between 0 and 1),
  max_risk public.risk_level not null default 'riesgosa',
  max_leverage int not null default 3 check (max_leverage between 1 and 50),
  horizon public.trade_horizon not null default 'swing',
  watchlist text[] not null default '{}',
  excluded_symbols text[] not null default '{}',
  briefing_hour smallint not null default 8 check (briefing_hour between 0 and 23),
  timezone text not null default 'UTC',
  notify_email boolean not null default true,
  onboarded_at timestamptz,
  updated_at timestamptz not null default now()
);

-- ============================================================
-- Ligas de amigos
-- ============================================================
create table public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 60),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  starting_capital numeric(14, 2) not null default 10000 check (starting_capital > 0),
  created_at timestamptz not null default now()
);

create table public.league_members (
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'miembro' check (role in ('admin', 'miembro')),
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);
create index league_members_user_idx on public.league_members (user_id);

-- ============================================================
-- Mercado e ideas (compartidos; sólo los escribe el motor)
-- ============================================================
create table public.market_snapshots (
  id uuid primary key default gen_random_uuid(),
  taken_at timestamptz not null,
  fear_greed jsonb,
  global_market jsonb,
  recap jsonb,
  data jsonb not null,
  prompt_version text not null,
  models jsonb not null,
  cost_usd numeric(10, 4) not null default 0,
  warnings text[] not null default '{}',
  created_at timestamptz not null default now()
);
create index market_snapshots_taken_at_idx on public.market_snapshots (taken_at desc);

create table public.asset_analyses (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.market_snapshots (id) on delete cascade,
  symbol text not null,
  rank int not null,
  price numeric not null,
  metrics jsonb not null,
  technical jsonb not null,
  fundamental jsonb not null,
  event_risk boolean not null default false,
  unique (snapshot_id, symbol)
);

create table public.briefings (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid not null references public.market_snapshots (id) on delete cascade,
  mode public.analysis_mode not null,
  market_note text not null default '',
  created_at timestamptz not null default now(),
  unique (snapshot_id, mode)
);

create table public.ideas (
  id uuid primary key default gen_random_uuid(),
  briefing_id uuid not null references public.briefings (id) on delete cascade,
  symbol text not null,
  direction public.trade_direction not null,
  entry_low numeric not null,
  entry_high numeric not null,
  stop numeric not null,
  target_1 numeric not null,
  target_2 numeric,
  leverage int not null check (leverage >= 1),
  horizon public.trade_horizon not null,
  confidence int not null,
  confidence_by_mode int not null,
  technical_alignment numeric(5, 2) not null,
  fundamental_alignment numeric(5, 2) not null,
  thesis text not null,
  technical_reason text not null,
  fundamental_reason text not null,
  invalidation text not null,
  atr_pct numeric not null,
  liquidity_rank int not null,
  event_risk boolean not null default false,
  funding_rate numeric,
  risk_score int not null check (risk_score between 0 and 100),
  risk_level public.risk_level not null,
  risk jsonb not null,
  lessons text[] not null default '{}',
  status public.idea_status not null default 'pendiente',
  created_at timestamptz not null default now()
);
create index ideas_briefing_idx on public.ideas (briefing_id);

create table public.idea_outcomes (
  idea_id uuid primary key references public.ideas (id) on delete cascade,
  status public.idea_status not null,
  max_favorable_pct numeric,
  max_adverse_pct numeric,
  result_pct numeric,
  evaluated_at timestamptz not null default now()
);

-- Uso y costo de cada llamada a la IA (sólo lo ve el administrador).
create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid references public.market_snapshots (id) on delete set null,
  label text not null,
  model text not null,
  prompt_version text not null,
  ok boolean not null,
  error text,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  latency_ms int not null default 0,
  started_at timestamptz not null
);
create index ai_runs_started_at_idx on public.ai_runs (started_at desc);

-- ============================================================
-- Portafolio simulado (lo mueve sólo el motor)
-- ============================================================
create table public.portfolios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  league_id uuid references public.leagues (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique nulls not distinct (user_id, league_id)
);

-- Lo que el usuario pide desde la web; el motor lo valida y lo ejecuta.
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  idea_id uuid references public.ideas (id) on delete set null,
  symbol text not null,
  direction public.trade_direction not null,
  leverage int not null check (leverage between 1 and 50),
  margin numeric(14, 2) not null check (margin > 0),
  stop numeric,
  target numeric,
  status public.order_status not null default 'pendiente',
  reject_reason text,
  created_at timestamptz not null default now(),
  executed_at timestamptz
);
create index orders_portfolio_idx on public.orders (portfolio_id);

create table public.positions (
  id uuid primary key default gen_random_uuid(),
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  symbol text not null,
  direction public.trade_direction not null,
  leverage int not null,
  margin numeric(14, 2) not null,
  quantity numeric not null,
  entry_price numeric not null,
  liquidation_price numeric,
  stop numeric,
  target numeric,
  status public.position_status not null default 'abierta',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  close_price numeric,
  realized_pnl numeric(14, 2)
);
create index positions_portfolio_idx on public.positions (portfolio_id);

create table public.ledger_entries (
  id bigint generated always as identity primary key,
  portfolio_id uuid not null references public.portfolios (id) on delete cascade,
  position_id uuid references public.positions (id) on delete set null,
  kind public.ledger_kind not null,
  amount numeric(14, 2) not null,
  note text,
  created_at timestamptz not null default now()
);
create index ledger_entries_portfolio_idx on public.ledger_entries (portfolio_id);

-- El registro contable sólo admite inserciones. Los cambios se permiten únicamente
-- cuando vienen en cascada de otra tabla (por ejemplo, al eliminar una cuenta).
create function tradex_private.protect_ledger() returns trigger
language plpgsql set search_path = '' as $$
begin
  if pg_trigger_depth() > 1 then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  raise exception 'El registro contable no se puede modificar';
end;
$$;

create trigger ledger_entries_protect
  before update or delete on public.ledger_entries
  for each row execute function tradex_private.protect_ledger();

-- ============================================================
-- Funciones auxiliares
-- ============================================================
create function tradex_private.create_portfolio(p_user uuid, p_league uuid, p_capital numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_portfolio uuid;
begin
  insert into public.portfolios (user_id, league_id) values (p_user, p_league)
  on conflict do nothing
  returning id into v_portfolio;
  if v_portfolio is not null then
    insert into public.ledger_entries (portfolio_id, kind, amount, note)
    values (v_portfolio, 'deposito', p_capital, 'Capital inicial simulado');
  end if;
  return v_portfolio;
end;
$$;

-- Al registrarse: perfil, preferencias y un portafolio personal con 10.000 US$ simulados.
create function tradex_private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), split_part(new.email, '@', 1), ''), 40)
  );
  insert into public.trader_profiles (user_id) values (new.id);
  perform tradex_private.create_portfolio(new.id, null, 10000);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function tradex_private.handle_new_user();

-- Al crear una liga, el dueño entra como administrador con su portafolio de liga.
create function tradex_private.handle_new_league() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.league_members (league_id, user_id, role) values (new.id, new.owner_id, 'admin');
  perform tradex_private.create_portfolio(new.owner_id, new.id, new.starting_capital);
  return new;
end;
$$;

create trigger on_league_created
  after insert on public.leagues
  for each row execute function tradex_private.handle_new_league();

create function tradex_private.is_league_member(p_league uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.league_members m
    where m.league_id = p_league and m.user_id = (select auth.uid())
  );
$$;

create function tradex_private.shares_league_with(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.league_members mine
    join public.league_members theirs on theirs.league_id = mine.league_id
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user
  );
$$;

create function tradex_private.owns_portfolio(p_portfolio uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.portfolios p
    where p.id = p_portfolio and p.user_id = (select auth.uid())
  );
$$;

create function tradex_private.can_view_portfolio(p_portfolio uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.portfolios p
    where p.id = p_portfolio
      and (
        p.user_id = (select auth.uid())
        or (p.league_id is not null and tradex_private.is_league_member(p.league_id))
      )
  );
$$;

-- Unirse a una liga con el código de invitación.
create function public.join_league(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_league public.leagues%rowtype;
begin
  if v_user is null then
    raise exception 'Debes iniciar sesión';
  end if;
  select * into v_league from public.leagues where invite_code = lower(trim(p_code));
  if not found then
    raise exception 'El código de invitación no es válido';
  end if;
  insert into public.league_members (league_id, user_id) values (v_league.id, v_user) on conflict do nothing;
  perform tradex_private.create_portfolio(v_user, v_league.id, v_league.starting_capital);
  return v_league.id;
end;
$$;

-- Permisos de las funciones: por defecto nadie; sólo lo necesario para las reglas de RLS.
revoke all on all functions in schema tradex_private from public;
grant usage on schema tradex_private to authenticated;
grant execute on function tradex_private.is_league_member(uuid) to authenticated;
grant execute on function tradex_private.shares_league_with(uuid) to authenticated;
grant execute on function tradex_private.owns_portfolio(uuid) to authenticated;
grant execute on function tradex_private.can_view_portfolio(uuid) to authenticated;
revoke all on function public.join_league(text) from public, anon;
grant execute on function public.join_league(text) to authenticated;

-- ============================================================
-- Seguridad por filas (RLS)
-- ============================================================
alter table public.profiles enable row level security;
alter table public.trader_profiles enable row level security;
alter table public.leagues enable row level security;
alter table public.league_members enable row level security;
alter table public.market_snapshots enable row level security;
alter table public.asset_analyses enable row level security;
alter table public.briefings enable row level security;
alter table public.ideas enable row level security;
alter table public.idea_outcomes enable row level security;
alter table public.ai_runs enable row level security;
alter table public.portfolios enable row level security;
alter table public.orders enable row level security;
alter table public.positions enable row level security;
alter table public.ledger_entries enable row level security;

-- Perfiles: veo el mío y los de mis compañeros de liga; sólo edito el mío.
create policy "Ver mi perfil y los de mi liga" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or tradex_private.shares_league_with(id));
create policy "Editar mi perfil" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Preferencias de trading: sólo las mías.
create policy "Ver mis preferencias" on public.trader_profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy "Editar mis preferencias" on public.trader_profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Ligas.
create policy "Ver mis ligas" on public.leagues
  for select to authenticated
  using (owner_id = (select auth.uid()) or tradex_private.is_league_member(id));
create policy "Crear ligas propias" on public.leagues
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Editar mis ligas" on public.leagues
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Borrar mis ligas" on public.leagues
  for delete to authenticated using (owner_id = (select auth.uid()));

create policy "Ver miembros de mis ligas" on public.league_members
  for select to authenticated using (tradex_private.is_league_member(league_id));
create policy "Salir de una liga" on public.league_members
  for delete to authenticated using (user_id = (select auth.uid()));

-- Mercado e ideas: los lee cualquier usuario con sesión iniciada.
create policy "Leer fotos del mercado" on public.market_snapshots for select to authenticated using (true);
create policy "Leer análisis" on public.asset_analyses for select to authenticated using (true);
create policy "Leer briefings" on public.briefings for select to authenticated using (true);
create policy "Leer ideas" on public.ideas for select to authenticated using (true);
create policy "Leer resultados de ideas" on public.idea_outcomes for select to authenticated using (true);
-- ai_runs no tiene políticas: sólo la lee el motor con la clave secreta.

-- Portafolios y posiciones: los míos, y los de mis compañeros dentro de nuestras ligas.
create policy "Ver portafolios visibles" on public.portfolios
  for select to authenticated using (tradex_private.can_view_portfolio(id));
create policy "Ver posiciones visibles" on public.positions
  for select to authenticated using (tradex_private.can_view_portfolio(portfolio_id));
create policy "Ver mis movimientos" on public.ledger_entries
  for select to authenticated using (tradex_private.owns_portfolio(portfolio_id));

-- Órdenes: veo y creo las mías; el motor decide si se ejecutan.
create policy "Ver mis órdenes" on public.orders
  for select to authenticated using (tradex_private.owns_portfolio(portfolio_id));
create policy "Crear órdenes en mis portafolios" on public.orders
  for insert to authenticated
  with check (tradex_private.owns_portfolio(portfolio_id) and status = 'pendiente');

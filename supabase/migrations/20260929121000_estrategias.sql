-- Estrategias con reglas: la prueba con el pasado de cada foto del mercado y el respaldo de
-- cada idea. Las escribe sólo el motor; cualquier usuario con sesión las lee.

-- Resumen de la prueba de cada foto del mercado: resultado por estrategia, señales de hoy y
-- monedas filtradas.
create table public.strategy_reports (
  snapshot_id uuid primary key references public.market_snapshots (id) on delete cascade,
  generated_at timestamptz not null,
  period_from timestamptz not null,
  period_to timestamptz not null,
  coins int not null,
  summaries jsonb not null,
  signals jsonb not null default '[]',
  filtered jsonb not null default '[]'
);

-- Resultado de cada estrategia en cada moneda, con sus últimas operaciones para los gráficos.
-- Pesa bastante: el motor borra las filas de fotos con más de 14 días.
create table public.strategy_runs (
  id bigint generated always as identity primary key,
  snapshot_id uuid not null references public.market_snapshots (id) on delete cascade,
  strategy text not null,
  symbol text not null,
  base_asset text not null,
  candles int not null,
  period_from timestamptz not null,
  period_to timestamptz not null,
  stats jsonb not null,
  last_year jsonb not null,
  compounded jsonb not null,
  buy_hold_pct numeric not null,
  years jsonb not null,
  evidence text not null check (evidence in ('solida', 'debil', 'negativa', 'insuficiente')),
  trades jsonb not null default '[]',
  open_trade jsonb,
  created_at timestamptz not null default now(),
  unique (snapshot_id, strategy, symbol)
);
create index strategy_runs_lookup_idx on public.strategy_runs (snapshot_id, strategy);
create index strategy_runs_created_idx on public.strategy_runs (created_at);

alter table public.strategy_reports enable row level security;
alter table public.strategy_runs enable row level security;
create policy "Leer las pruebas de estrategias" on public.strategy_reports for select to authenticated using (true);
create policy "Leer las pruebas por moneda" on public.strategy_runs for select to authenticated using (true);

-- Ideas: la estrategia que la propone (o la respalda) y el resumen de su prueba.
alter table public.ideas add column strategy text;
alter table public.ideas add column strategy_meta jsonb;
create index ideas_strategy_idx on public.ideas (strategy) where strategy is not null;

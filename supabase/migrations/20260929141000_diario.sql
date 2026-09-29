-- Diario de trading: por qué entraste (lo escribes al abrir) y qué aprendiste (al cerrar), en tus
-- palabras. Es lo que recomiendan los cursos de trading para aprender de cada operación. Va aparte
-- de las órdenes y las posiciones (las posiciones las ven los compañeros de liga): el diario sólo
-- lo ve su dueño. Se une a la operación por la orden que la abrió (positions.order_id).
create table public.trade_notes (
  order_id uuid primary key references public.orders (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason text check (reason is null or char_length(reason) between 1 and 280),
  lesson text check (lesson is null or char_length(lesson) between 1 and 280),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.trade_notes enable row level security;
revoke all on public.trade_notes from anon, authenticated;
grant select, insert on public.trade_notes to authenticated;
grant update (reason, lesson, updated_at) on public.trade_notes to authenticated;

create policy "Ver mi diario" on public.trade_notes
  for select to authenticated using (user_id = (select auth.uid()));
-- Sólo sobre órdenes propias (no se puede anotar en la operación de otro).
create policy "Escribir en mi diario" on public.trade_notes
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.orders o where o.id = order_id and tradex_private.owns_portfolio(o.portfolio_id))
  );
create policy "Editar mi diario" on public.trade_notes
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

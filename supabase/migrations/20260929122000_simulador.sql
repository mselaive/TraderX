-- Simulador más cercano a un exchange: órdenes límite que esperan su precio, plan de salida
-- (stop a la entrada, stop móvil y plazo máximo), funding de los perpetuos y frenos de
-- seguridad configurables por cada jugador.

-- ============================================================
-- Órdenes
-- ============================================================
alter table public.orders add column order_type text not null default 'mercado' check (order_type in ('mercado', 'limite'));
alter table public.orders add column limit_price numeric check (limit_price is null or limit_price > 0);
alter table public.orders add column expires_at timestamptz;
-- {breakevenAfter, trailDistance, trailAfter, maxHoldHours}: distancias en precio medidas desde la entrada.
alter table public.orders add column exit_plan jsonb;
-- Primera revisión de una orden límite: si ya estaba en su precio, se ejecuta al tiro (como en el exchange).
alter table public.orders add column checked_at timestamptz;
-- Cuándo se avisó por Telegram que la orden límite se ejecutó o venció.
alter table public.orders add column alerted_at timestamptz;
alter table public.orders add constraint orders_limit_complete
  check (order_type = 'mercado' or (kind = 'abrir' and limit_price is not null and expires_at is not null));
alter table public.orders add constraint orders_limit_expiry
  check (expires_at is null or expires_at <= created_at + interval '7 days');
create index orders_pending_idx on public.orders (created_at) where status = 'pendiente';
create index orders_pending_alert_idx on public.orders (created_at)
  where alerted_at is null and order_type = 'limite' and status <> 'pendiente';

-- El jugador puede cancelar sus órdenes pendientes (sólo cambiar el estado a cancelada).
revoke update on public.orders from authenticated;
grant update (status) on public.orders to authenticated;
create policy "Cancelar mis órdenes pendientes" on public.orders
  for update to authenticated
  using (tradex_private.owns_portfolio(portfolio_id) and status = 'pendiente')
  with check (tradex_private.owns_portfolio(portfolio_id) and status = 'cancelada');

-- ============================================================
-- Posiciones
-- ============================================================
alter table public.positions add column initial_stop numeric;
alter table public.positions add column best_price numeric;
alter table public.positions add column exit_plan jsonb;
alter table public.positions add column max_hold_until timestamptz;
alter table public.positions add column funding numeric(14, 2) not null default 0;
-- Hasta qué cobro de funding ya se aplicó, y cuándo se revisó por última vez.
alter table public.positions add column funding_until timestamptz;
alter table public.positions add column funding_checked_at timestamptz;
update public.positions set initial_stop = stop, best_price = entry_price where initial_stop is null;

alter table public.positions drop constraint positions_close_reason_check;
alter table public.positions add constraint positions_close_reason_check
  check (close_reason in ('stop', 'stop_movil', 'objetivo', 'liquidacion', 'tiempo', 'manual'));

-- ============================================================
-- Funciones del simulador (sólo el servidor, con la clave secreta)
-- ============================================================

-- Ejecuta una orden de apertura (de mercado o límite). Además de antes, copia el plan de salida.
create or replace function public.execute_open_order(
  p_order uuid,
  p_entry numeric,
  p_quantity numeric,
  p_liquidation numeric,
  p_fee numeric
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_cash numeric;
  v_position uuid;
  v_reason text;
  v_hours numeric;
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.status <> 'pendiente' or v_order.kind <> 'abrir' then
    return jsonb_build_object('status', 'omitida');
  end if;

  -- Una orden a la vez por portafolio, para que dos órdenes no gasten el mismo saldo.
  perform 1 from public.portfolios where id = v_order.portfolio_id for update;
  select coalesce(sum(amount), 0) into v_cash from public.ledger_entries where portfolio_id = v_order.portfolio_id;
  if v_order.margin + p_fee > v_cash then
    v_reason := 'No tienes saldo suficiente para el margen y la comisión.';
    update public.orders set status = 'rechazada', reject_reason = v_reason where id = p_order;
    return jsonb_build_object('status', 'rechazada', 'reason', v_reason);
  end if;

  v_hours := nullif(v_order.exit_plan ->> 'maxHoldHours', '')::numeric;
  insert into public.positions (
    portfolio_id, order_id, idea_id, symbol, direction, leverage, margin, quantity,
    entry_price, liquidation_price, stop, target, last_price, fees,
    initial_stop, best_price, exit_plan, max_hold_until
  ) values (
    v_order.portfolio_id, v_order.id, v_order.idea_id, v_order.symbol, v_order.direction, v_order.leverage,
    v_order.margin, p_quantity, p_entry, p_liquidation, v_order.stop, v_order.target, p_entry, round(p_fee, 2),
    v_order.stop, p_entry, v_order.exit_plan,
    case when v_hours > 0 then now() + make_interval(secs => (v_hours * 3600)::double precision) end
  ) returning id into v_position;

  insert into public.ledger_entries (portfolio_id, position_id, kind, amount, note)
  select v_order.portfolio_id, v_position, kind, amount, note
  from (values
    ('margen_bloqueado'::public.ledger_kind, -v_order.margin,
      format('Margen de %s %s %sx', v_order.symbol, v_order.direction, v_order.leverage)),
    ('comision'::public.ledger_kind, -round(p_fee, 2),
      case when v_order.order_type = 'limite' then 'Comisión de apertura (orden límite)' else 'Comisión de apertura' end)
  ) as movement (kind, amount, note)
  where amount <> 0;

  update public.orders set status = 'ejecutada', executed_at = now() where id = p_order;
  return jsonb_build_object('status', 'ejecutada', 'position_id', v_position);
end;
$$;

-- Cierra una posición abierta (ahora también por stop movido y por plazo).
create or replace function public.close_position(
  p_position uuid,
  p_exit numeric,
  p_reason text,
  p_pnl numeric,
  p_fee numeric
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_position public.positions;
begin
  if p_reason not in ('stop', 'stop_movil', 'objetivo', 'liquidacion', 'tiempo', 'manual') then
    raise exception 'Motivo de cierre inválido: %', p_reason;
  end if;
  select * into v_position from public.positions where id = p_position for update;
  if not found or v_position.status <> 'abierta' then
    return false;
  end if;

  update public.positions set
    status = (case when p_reason = 'liquidacion' then 'liquidada' else 'cerrada' end)::public.position_status,
    closed_at = now(),
    close_price = p_exit,
    close_reason = p_reason,
    realized_pnl = round(p_pnl, 2),
    unrealized_pnl = 0,
    last_price = p_exit,
    fees = fees + round(p_fee, 2),
    updated_at = now()
  where id = p_position;

  insert into public.ledger_entries (portfolio_id, position_id, kind, amount, note)
  select v_position.portfolio_id, p_position, kind, amount, note
  from (values
    ('margen_liberado'::public.ledger_kind, v_position.margin, 'Margen devuelto al cerrar'),
    ((case when p_reason = 'liquidacion' then 'liquidacion' else 'pnl_realizado' end)::public.ledger_kind,
      round(p_pnl, 2),
      case
        when p_reason = 'liquidacion' then 'Liquidación: se pierde el margen'
        when p_reason = 'stop_movil' then 'Cierre por stop movido'
        when p_reason = 'tiempo' then 'Cierre por plazo máximo'
        else 'Cierre por ' || p_reason
      end),
    ('comision'::public.ledger_kind, -round(p_fee, 2), 'Comisión de cierre')
  ) as movement (kind, amount, note)
  where amount <> 0;

  return true;
end;
$$;

-- Aplica los cobros de funding de una posición hasta `p_until`. No aplica dos veces el mismo período.
create function public.apply_funding(p_position uuid, p_amount numeric, p_until timestamptz) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_position public.positions;
begin
  select * into v_position from public.positions where id = p_position for update;
  if not found or v_position.status <> 'abierta' then
    return false;
  end if;
  if v_position.funding_until is not null and v_position.funding_until >= p_until then
    return false;
  end if;
  if round(p_amount, 2) <> 0 then
    insert into public.ledger_entries (portfolio_id, position_id, kind, amount, note)
    values (
      v_position.portfolio_id, p_position, 'funding', round(p_amount, 2),
      case when p_amount < 0 then 'Funding pagado' else 'Funding cobrado' end
    );
  end if;
  update public.positions
  set funding = funding + round(p_amount, 2), funding_until = p_until, funding_checked_at = now()
  where id = p_position;
  return true;
end;
$$;

revoke all on function public.apply_funding(uuid, numeric, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_funding(uuid, numeric, timestamptz) to service_role;
revoke all on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.close_position(uuid, numeric, text, numeric, numeric) from public, anon, authenticated;
grant execute on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) to service_role;
grant execute on function public.close_position(uuid, numeric, text, numeric, numeric) to service_role;

-- ============================================================
-- Frenos de seguridad (cada jugador los configura)
-- ============================================================
alter table public.trader_profiles add column protections jsonb not null default '{}';
grant update (protections) on public.trader_profiles to authenticated;

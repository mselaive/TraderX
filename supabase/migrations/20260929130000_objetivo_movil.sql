-- Objetivo que se acerca con el tiempo, como la tabla minimal_roi de freqtrade: el plan de
-- salida puede pedir menos ganancia mientras más dura la operación ({targetSteps} en exit_plan).
-- Se guarda el objetivo con que se abrió para mostrar cuánto se acercó.

alter table public.positions add column initial_target numeric;
update public.positions set initial_target = target where initial_target is null;

alter table public.positions drop constraint positions_close_reason_check;
alter table public.positions add constraint positions_close_reason_check
  check (close_reason in ('stop', 'stop_movil', 'objetivo', 'objetivo_movil', 'liquidacion', 'tiempo', 'manual'));

-- Ejecuta una orden de apertura. Igual que antes, pero además guarda el objetivo inicial.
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
    initial_stop, initial_target, best_price, exit_plan, max_hold_until
  ) values (
    v_order.portfolio_id, v_order.id, v_order.idea_id, v_order.symbol, v_order.direction, v_order.leverage,
    v_order.margin, p_quantity, p_entry, p_liquidation, v_order.stop, v_order.target, p_entry, round(p_fee, 2),
    v_order.stop, v_order.target, p_entry, v_order.exit_plan,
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

-- Cierra una posición abierta (ahora también por objetivo acercado).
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
  if p_reason not in ('stop', 'stop_movil', 'objetivo', 'objetivo_movil', 'liquidacion', 'tiempo', 'manual') then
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
        when p_reason = 'objetivo_movil' then 'Cierre por objetivo acercado'
        when p_reason = 'tiempo' then 'Cierre por plazo máximo'
        else 'Cierre por ' || p_reason
      end),
    ('comision'::public.ledger_kind, -round(p_fee, 2), 'Comisión de cierre')
  ) as movement (kind, amount, note)
  where amount <> 0;

  return true;
end;
$$;

-- Acerca el objetivo de una posición abierta a la entrada (baja en un long, sube en un short),
-- sin carreras entre revisiones: nunca lo aleja.
create function public.advance_position_target(p_position uuid, p_target numeric) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_changed int;
begin
  if p_target is null or p_target <= 0 then
    return false;
  end if;
  update public.positions set
    target = case
      when direction = 'long' then least(coalesce(target, p_target), p_target)
      else greatest(coalesce(target, p_target), p_target)
    end
  where id = p_position and status = 'abierta' and target is not null;
  get diagnostics v_changed = row_count;
  return v_changed > 0;
end;
$$;

revoke all on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.close_position(uuid, numeric, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.advance_position_target(uuid, numeric) from public, anon, authenticated;
grant execute on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) to service_role;
grant execute on function public.close_position(uuid, numeric, text, numeric, numeric) to service_role;
grant execute on function public.advance_position_target(uuid, numeric) to service_role;

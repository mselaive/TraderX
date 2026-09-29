-- Toma parcial de ganancias (salidas por etapas, como en Hummingbot o Superalgos): al llegar a un
-- precio se cierra una parte de la posición y el resto sigue, con el stop en la entrada. Lo ganado
-- en esa parte queda anotado en la posición y, al cerrarla, el resultado total suma las dos partes.
alter table public.positions
  add column partial_taken_at timestamptz,
  add column partial_price numeric,
  add column partial_pnl numeric(14, 2) not null default 0,
  -- El margen que ya se devolvió en la toma parcial: el margen original es margin + margin_released
  -- (para medir el resultado en % de lo que se puso, no de lo que quedó).
  add column margin_released numeric(14, 2) not null default 0,
  -- Cuándo se avisó por Telegram la toma parcial (como alerted_at para los cierres).
  add column partial_alerted_at timestamptz;

-- Cierra una parte de una posición abierta: devuelve esa parte del margen, anota el resultado y
-- la comisión, y achica la posición. Una sola vez por posición (sin carreras entre revisiones).
create function public.take_partial_profit(p_position uuid, p_fraction numeric, p_price numeric, p_pnl numeric, p_fee numeric) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_position public.positions;
  v_released numeric;
begin
  if p_fraction is null or p_fraction <= 0 or p_fraction >= 1 or p_price is null or p_price <= 0 then
    raise exception 'Toma parcial inválida';
  end if;
  select * into v_position from public.positions where id = p_position for update;
  if not found or v_position.status <> 'abierta' or v_position.partial_taken_at is not null then
    return false;
  end if;

  v_released := round(v_position.margin * p_fraction, 2);
  update public.positions set
    margin = margin - v_released,
    margin_released = margin_released + v_released,
    quantity = quantity * (1 - p_fraction),
    -- El resultado abierto queda sólo del resto (hasta la próxima revisión, que lo recalcula).
    unrealized_pnl = round(coalesce(unrealized_pnl, 0) * (1 - p_fraction), 2),
    partial_taken_at = now(),
    partial_price = p_price,
    partial_pnl = round(p_pnl, 2),
    fees = fees + round(p_fee, 2),
    updated_at = now()
  where id = p_position;

  insert into public.ledger_entries (portfolio_id, position_id, kind, amount, note)
  select v_position.portfolio_id, p_position, kind, amount, note
  from (values
    ('margen_liberado'::public.ledger_kind, v_released, 'Margen devuelto por la toma parcial'),
    ('pnl_realizado'::public.ledger_kind, round(p_pnl, 2), 'Toma parcial de ganancias'),
    ('comision'::public.ledger_kind, -round(p_fee, 2), 'Comisión de la toma parcial')
  ) as movement (kind, amount, note)
  where amount <> 0;

  return true;
end;
$$;

revoke all on function public.take_partial_profit(uuid, numeric, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.take_partial_profit(uuid, numeric, numeric, numeric, numeric) to service_role;

-- Cierra una posición. Igual que antes, pero el resultado guardado suma lo de la toma parcial
-- (el registro contable ya la anotó al tomarla: aquí sólo va lo del resto). Quien cierra dice si
-- vio la toma parcial hecha: el resultado lo calculó con el tamaño que leyó, y si mientras tanto
-- otra revisión tomó la parte, la posición es la mitad y ese resultado estaría mal (se contaría
-- dos veces). En ese caso no se cierra: la próxima revisión lo hace con los datos nuevos.
drop function public.close_position(uuid, numeric, text, numeric, numeric);
create function public.close_position(
  p_position uuid,
  p_exit numeric,
  p_reason text,
  p_pnl numeric,
  p_fee numeric,
  p_partial_seen boolean default null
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
  if p_partial_seen is not null and p_partial_seen <> (v_position.partial_taken_at is not null) then
    return false;
  end if;

  update public.positions set
    status = (case when p_reason = 'liquidacion' then 'liquidada' else 'cerrada' end)::public.position_status,
    closed_at = now(),
    close_price = p_exit,
    close_reason = p_reason,
    realized_pnl = round(p_pnl, 2) + v_position.partial_pnl,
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

revoke all on function public.close_position(uuid, numeric, text, numeric, numeric, boolean) from public, anon, authenticated;
grant execute on function public.close_position(uuid, numeric, text, numeric, numeric, boolean) to service_role;

-- Ejecuta una orden de cierre pedida desde la web o Telegram. Igual que antes, pero si la
-- posición cambió de tamaño por una toma parcial después de calcular el resultado, la orden queda
-- pendiente para la próxima revisión (no se rechaza ni se cierra con un resultado viejo).
drop function public.execute_close_order(uuid, numeric, numeric, numeric);
create function public.execute_close_order(p_order uuid, p_exit numeric, p_pnl numeric, p_fee numeric, p_partial_seen boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_position public.positions;
  v_reason text := 'La posición ya estaba cerrada.';
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.status <> 'pendiente' or v_order.kind <> 'cerrar' then
    return jsonb_build_object('status', 'omitida');
  end if;
  select * into v_position from public.positions where id = v_order.position_id and portfolio_id = v_order.portfolio_id for update;
  if found and v_position.status = 'abierta' and p_partial_seen is not null and p_partial_seen <> (v_position.partial_taken_at is not null) then
    return jsonb_build_object('status', 'omitida');
  end if;
  if found and public.close_position(v_order.position_id, p_exit, 'manual', p_pnl, p_fee, p_partial_seen) then
    update public.orders set status = 'ejecutada', executed_at = now() where id = p_order;
    return jsonb_build_object('status', 'ejecutada', 'position_id', v_order.position_id);
  end if;
  update public.orders set status = 'rechazada', reject_reason = v_reason where id = p_order;
  return jsonb_build_object('status', 'rechazada', 'reason', v_reason);
end;
$$;

revoke all on function public.execute_close_order(uuid, numeric, numeric, numeric, boolean) from public, anon, authenticated;
grant execute on function public.execute_close_order(uuid, numeric, numeric, numeric, boolean) to service_role;

-- Movimientos del portafolio simulado en una sola transacción: la posición y su registro
-- contable se crean o se cierran juntos, y una orden nunca se ejecuta dos veces.
-- Los precios y montos los calcula el servidor con @tradex/core; aquí sólo se aplican.
-- Sólo el servidor (clave secreta) puede llamar estas funciones.

-- Ejecuta una orden de apertura. Devuelve {status: ejecutada|rechazada|omitida, position_id, reason}.
create function public.execute_open_order(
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

  insert into public.positions (
    portfolio_id, order_id, idea_id, symbol, direction, leverage, margin, quantity,
    entry_price, liquidation_price, stop, target, last_price, fees
  ) values (
    v_order.portfolio_id, v_order.id, v_order.idea_id, v_order.symbol, v_order.direction, v_order.leverage,
    v_order.margin, p_quantity, p_entry, p_liquidation, v_order.stop, v_order.target, p_entry, round(p_fee, 2)
  ) returning id into v_position;

  insert into public.ledger_entries (portfolio_id, position_id, kind, amount, note)
  select v_order.portfolio_id, v_position, kind, amount, note
  from (values
    ('margen_bloqueado'::public.ledger_kind, -v_order.margin,
      format('Margen de %s %s %sx', v_order.symbol, v_order.direction, v_order.leverage)),
    ('comision'::public.ledger_kind, -round(p_fee, 2), 'Comisión de apertura')
  ) as movement (kind, amount, note)
  where amount <> 0;

  update public.orders set status = 'ejecutada', executed_at = now() where id = p_order;
  return jsonb_build_object('status', 'ejecutada', 'position_id', v_position);
end;
$$;

-- Cierra una posición abierta. Devuelve false si ya estaba cerrada.
create function public.close_position(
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
  if p_reason not in ('stop', 'objetivo', 'liquidacion', 'manual') then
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
      case when p_reason = 'liquidacion' then 'Liquidación: se pierde el margen' else 'Cierre por ' || p_reason end),
    ('comision'::public.ledger_kind, -round(p_fee, 2), 'Comisión de cierre')
  ) as movement (kind, amount, note)
  where amount <> 0;

  return true;
end;
$$;

-- Ejecuta una orden de cierre pedida desde la web.
create function public.execute_close_order(p_order uuid, p_exit numeric, p_pnl numeric, p_fee numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_reason text := 'La posición ya estaba cerrada.';
begin
  select * into v_order from public.orders where id = p_order for update;
  if not found or v_order.status <> 'pendiente' or v_order.kind <> 'cerrar' then
    return jsonb_build_object('status', 'omitida');
  end if;
  if exists (select 1 from public.positions where id = v_order.position_id and portfolio_id = v_order.portfolio_id)
     and public.close_position(v_order.position_id, p_exit, 'manual', p_pnl, p_fee) then
    update public.orders set status = 'ejecutada', executed_at = now() where id = p_order;
    return jsonb_build_object('status', 'ejecutada', 'position_id', v_order.position_id);
  end if;
  update public.orders set status = 'rechazada', reject_reason = v_reason where id = p_order;
  return jsonb_build_object('status', 'rechazada', 'reason', v_reason);
end;
$$;

revoke all on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) from public, anon, authenticated;
revoke all on function public.close_position(uuid, numeric, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.execute_close_order(uuid, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) to service_role;
grant execute on function public.close_position(uuid, numeric, text, numeric, numeric) to service_role;
grant execute on function public.execute_close_order(uuid, numeric, numeric, numeric) to service_role;

-- Un usuario sólo puede pedir cerrar posiciones de su propio portafolio, y no dos veces.
create unique index orders_one_pending_close_idx on public.orders (position_id)
  where kind = 'cerrar' and status = 'pendiente';

-- La portada muestra también el nombre, el logo y la mini gráfica de cada moneda.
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
    s.taken_at
  from (select data, taken_at from public.market_snapshots order by taken_at desc limit 1) s,
       jsonb_array_elements(s.data -> 'universe') u
  limit 20;
$$;

revoke all on function public.latest_market() from public;
grant execute on function public.latest_market() to anon, authenticated;

-- Las órdenes se pueden crear directo con la API (no sólo desde la web), así que la base valida
-- lo que la web ya valida:
--   * el stop y el objetivo tienen que quedar a cada lado, según la dirección (si no, un long con
--     el stop arriba del precio "se cierra por stop" al mejor precio del rango: una trampa en las ligas);
--   * el plan de salida tiene que ser un objeto, y el plazo máximo un número razonable.
-- NOT VALID: no revisa las órdenes viejas (ya ejecutadas), sólo las nuevas. Pero una restricción
-- NOT VALID igual se revisa en cada UPDATE: las pendientes que no cumplen se rechazan antes, para
-- que no queden trabadas.
update public.orders
set status = 'rechazada', reject_reason = 'La orden no cumple las reglas de stop, objetivo o plan de salida.'
where status = 'pendiente' and kind = 'abrir' and (
  (stop is not null and stop <= 0)
  or (target is not null and target <= 0)
  or (stop is not null and target is not null and ((direction = 'long' and stop >= target) or (direction = 'short' and stop <= target)))
  or (exit_plan is not null and jsonb_typeof(exit_plan) <> 'object')
);

alter table public.orders add constraint orders_levels_positive
  check ((stop is null or stop > 0) and (target is null or target > 0)) not valid;

alter table public.orders add constraint orders_levels_side
  check (
    kind = 'cerrar' or stop is null or target is null
    or (direction = 'long' and stop < target)
    or (direction = 'short' and stop > target)
  ) not valid;

alter table public.orders add constraint orders_exit_plan_object
  check (exit_plan is null or jsonb_typeof(exit_plan) = 'object') not valid;

-- Ejecuta una orden de apertura. Igual que antes, pero el plazo máximo del plan se lee con cuidado:
-- un texto o un número enorme ya no rompen la función (y con ella la revisión de todos los portafolios).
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

  -- Plazo máximo: sólo si es un número entre 0 y 60 días (lo mismo que permite la web).
  if jsonb_typeof(v_order.exit_plan -> 'maxHoldHours') = 'number' then
    v_hours := (v_order.exit_plan ->> 'maxHoldHours')::numeric;
    if v_hours <= 0 or v_hours > 1440 then
      v_hours := null;
    end if;
  end if;

  insert into public.positions (
    portfolio_id, order_id, idea_id, symbol, direction, leverage, margin, quantity,
    entry_price, liquidation_price, stop, target, last_price, fees,
    initial_stop, initial_target, best_price, exit_plan, max_hold_until
  ) values (
    v_order.portfolio_id, v_order.id, v_order.idea_id, v_order.symbol, v_order.direction, v_order.leverage,
    v_order.margin, p_quantity, p_entry, p_liquidation, v_order.stop, v_order.target, p_entry, round(p_fee, 2),
    v_order.stop, v_order.target, p_entry, v_order.exit_plan,
    case when v_hours is not null then now() + make_interval(secs => (v_hours * 3600)::double precision) end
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

revoke all on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.execute_open_order(uuid, numeric, numeric, numeric, numeric) to service_role;

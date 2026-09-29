-- Mueve el stop de una posición abierta sin carreras entre revisiones: el stop sólo se acerca
-- al precio (sube en un long, baja en un short) y el mejor precio sólo mejora.
create function public.advance_position_stop(p_position uuid, p_stop numeric, p_best numeric) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_changed int;
begin
  update public.positions set
    stop = case
      when p_stop is null then stop
      when direction = 'long' then greatest(coalesce(stop, p_stop), p_stop)
      else least(coalesce(stop, p_stop), p_stop)
    end,
    best_price = case
      when direction = 'long' then greatest(coalesce(best_price, p_best), p_best)
      else least(coalesce(best_price, p_best), p_best)
    end
  where id = p_position and status = 'abierta';
  get diagnostics v_changed = row_count;
  return v_changed > 0;
end;
$$;

revoke all on function public.advance_position_stop(uuid, numeric, numeric) from public, anon, authenticated;
grant execute on function public.advance_position_stop(uuid, numeric, numeric) to service_role;

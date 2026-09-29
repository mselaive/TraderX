-- Peor caída de un portafolio con todas sus fotos del balance. La API entrega hasta 1.000 filas
-- por consulta y hay una foto cada 15 minutos: leerlas desde la web dejaba la peor caída congelada
-- en los primeros días. Corre con los permisos de quien pregunta (cada uno ve lo que ya puede ver).
create function public.portfolio_max_drawdown(p_portfolio uuid) returns numeric
language sql stable security invoker set search_path = '' as $$
  select coalesce(max((s.peak - s.equity) / nullif(s.peak, 0)) * 100, 0)
  from (
    select equity, max(equity) over (order by taken_at rows between unbounded preceding and current row) as peak
    from public.portfolio_snapshots
    where portfolio_id = p_portfolio
  ) s;
$$;

revoke all on function public.portfolio_max_drawdown(uuid) from public, anon;
grant execute on function public.portfolio_max_drawdown(uuid) to authenticated, service_role;

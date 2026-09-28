-- Ranking de una liga: saldo simulado de cada miembro en esa liga.
-- Cada usuario sólo puede leer su propio registro contable, así que el ranking
-- se calcula en esta función, que primero verifica que quien consulta sea miembro.
create function public.league_standings(p_league uuid)
returns table (user_id uuid, display_name text, balance numeric, joined_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, p.display_name, coalesce(sum(l.amount), 0) as balance, m.joined_at
  from public.league_members m
  join public.profiles p on p.id = m.user_id
  left join public.portfolios pf on pf.league_id = m.league_id and pf.user_id = m.user_id
  left join public.ledger_entries l on l.portfolio_id = pf.id
  where m.league_id = p_league
    and tradex_private.is_league_member(p_league)
  group by m.user_id, p.display_name, m.joined_at
  order by balance desc, m.joined_at;
$$;

revoke all on function public.league_standings(uuid) from public, anon;
grant execute on function public.league_standings(uuid) to authenticated;

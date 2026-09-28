import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { config } from "../src/config";

// Imitación mínima de lo que Supabase trae de fábrica: roles, esquema auth y auth.uid().
// Permite probar las migraciones y las reglas de seguridad sin una cuenta de Supabase.
const SUPABASE_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb not null default '{}'
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

let db: PGlite;
let ana: string;
let beto: string;

async function as<T>(role: "anon" | "authenticated", userId: string | null, fn: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

const asUser = <T>(userId: string, fn: () => Promise<T>) => as("authenticated", userId, fn);

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const result = await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params);
  return result.rows[0]!.n;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(config.migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) await db.exec(readFileSync(path.join(config.migrationsDir, file), "utf8"));

  const users = await db.query<{ id: string }>(
    `insert into auth.users (email, raw_user_meta_data)
     values ('ana@test.dev', '{"display_name": "Ana"}'), ('beto@test.dev', '{}')
     returning id`,
  );
  ana = users.rows[0]!.id;
  beto = users.rows[1]!.id;
}, 60_000);

describe("base de datos", () => {
  it("al registrarse crea el perfil, las preferencias y un portafolio con 10.000 simulados", async () => {
    const profile = await db.query<{ display_name: string }>("select display_name from public.profiles where id = $1", [beto]);
    expect(profile.rows[0]!.display_name).toBe("beto");
    expect(await count("select 1 from public.trader_profiles")).toBe(2);
    const balance = await db.query<{ total: string }>(
      `select sum(l.amount)::text as total from public.ledger_entries l
       join public.portfolios p on p.id = l.portfolio_id where p.user_id = $1`,
      [ana],
    );
    expect(Number(balance.rows[0]!.total)).toBe(10000);
  });

  it("cada usuario sólo ve su propio perfil si no comparten liga", async () => {
    expect(await asUser(ana, () => count("select 1 from public.profiles"))).toBe(1);
    expect(await asUser(ana, () => count("select 1 from public.trader_profiles"))).toBe(1);
  });

  it("los amigos se unen a una liga con el código y ven los portafolios de la liga", async () => {
    const league = await asUser(ana, () =>
      db.query<{ invite_code: string }>(
        "insert into public.leagues (name, owner_id) values ('Los del grupo', $1) returning invite_code",
        [ana],
      ),
    );
    const code = league.rows[0]!.invite_code;
    await asUser(beto, () => db.query("select public.join_league($1)", [code.toUpperCase()]));

    expect(await asUser(ana, () => count("select 1 from public.profiles"))).toBe(2);
    expect(await asUser(beto, () => count("select 1 from public.league_members"))).toBe(2);
    // Ana ve su portafolio personal, el suyo de la liga y el de Beto en la liga (no el personal de Beto).
    expect(await asUser(ana, () => count("select 1 from public.portfolios"))).toBe(3);
  });

  it("el ranking de la liga muestra el saldo de cada miembro sólo a los miembros", async () => {
    const leagueId = (await db.query<{ id: string }>("select id from public.leagues limit 1")).rows[0]!.id;
    const standings = await asUser(beto, () =>
      db.query<{ display_name: string; balance: string }>("select display_name, balance from public.league_standings($1)", [
        leagueId,
      ]),
    );
    expect(standings.rows.map((r) => [r.display_name, Number(r.balance)])).toEqual([
      ["Ana", 10000],
      ["beto", 10000],
    ]);
    const outsider = (
      await db.query<{ id: string }>("insert into auth.users (email) values ('carla@test.dev') returning id")
    ).rows[0]!.id;
    expect(await asUser(outsider, () => count("select 1 from public.league_standings($1)", [leagueId]))).toBe(0);
  });

  it("nadie ve los movimientos contables de otro usuario", async () => {
    const own = await asUser(ana, () =>
      count("select 1 from public.ledger_entries l join public.portfolios p on p.id = l.portfolio_id where p.user_id <> $1", [ana]),
    );
    expect(own).toBe(0);
  });

  it("el registro contable no se puede editar ni borrar", async () => {
    await expect(db.exec("update public.ledger_entries set amount = 1000000")).rejects.toThrow(/no se puede modificar/);
    await expect(db.exec("delete from public.ledger_entries")).rejects.toThrow(/no se puede modificar/);
  });

  it("las órdenes sólo se pueden crear en portafolios propios", async () => {
    const betoPortfolio = await db.query<{ id: string }>(
      "select id from public.portfolios where user_id = $1 and league_id is null",
      [beto],
    );
    const anaPortfolio = await db.query<{ id: string }>(
      "select id from public.portfolios where user_id = $1 and league_id is null",
      [ana],
    );
    const insertOrder = (portfolioId: string) =>
      db.query(
        "insert into public.orders (portfolio_id, symbol, direction, leverage, margin) values ($1, 'BTCUSDT', 'long', 3, 500)",
        [portfolioId],
      );
    await expect(asUser(ana, () => insertOrder(betoPortfolio.rows[0]!.id))).rejects.toThrow(/row-level security/);
    await expect(asUser(ana, () => insertOrder(anaPortfolio.rows[0]!.id))).resolves.toBeDefined();
  });

  it("los usuarios leen las ideas pero no el uso de la IA, y sin sesión no se ve nada", async () => {
    await db.exec(`
      insert into public.ai_runs (label, model, prompt_version, ok, started_at)
      values ('prueba', 'claude-sonnet-5', 'v1', true, now());
      insert into public.market_snapshots (taken_at, data, prompt_version, models)
      values (now(), '{}', 'v1', '{}');
    `);
    expect(await asUser(ana, () => count("select 1 from public.ai_runs"))).toBe(0);
    expect(await asUser(ana, () => count("select 1 from public.market_snapshots"))).toBe(1);
    expect(await as("anon", null, () => count("select 1 from public.market_snapshots"))).toBe(0);
    expect(await as("anon", null, () => count("select 1 from public.profiles"))).toBe(0);
    await expect(as("anon", null, () => db.query("select public.join_league('x')"))).rejects.toThrow(/permission denied/);
  });

  it("borrar una cuenta elimina sus datos en cascada, incluido el registro contable", async () => {
    await db.query("delete from auth.users where id = $1", [beto]);
    expect(await count("select 1 from public.portfolios where user_id = $1", [beto])).toBe(0);
    expect(await count("select 1 from public.profiles where id = $1", [beto])).toBe(0);
  });
});

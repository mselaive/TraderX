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

  it("el ranking cuenta el margen y el resultado de las posiciones abiertas", async () => {
    const leagueId = (await db.query<{ id: string }>("select id from public.leagues limit 1")).rows[0]!.id;
    const portfolio = (
      await db.query<{ id: string }>("select id from public.portfolios where user_id = $1 and league_id = $2", [ana, leagueId])
    ).rows[0]!.id;
    await db.query(
      `insert into public.positions (portfolio_id, symbol, direction, leverage, margin, quantity, entry_price, unrealized_pnl)
       values ($1, 'BTCUSDT', 'long', 5, 1000, 0.05, 100000, 50)`,
      [portfolio],
    );
    await db.query("insert into public.ledger_entries (portfolio_id, kind, amount) values ($1, 'margen_bloqueado', -1000)", [
      portfolio,
    ]);
    const standings = await asUser(ana, () =>
      db.query<{ display_name: string; balance: string }>("select display_name, balance from public.league_standings($1)", [
        leagueId,
      ]),
    );
    expect(Number(standings.rows.find((r) => r.display_name === "Ana")!.balance)).toBe(10050);
  });

  it("el historial del balance sólo lo ven el dueño y sus compañeros de liga", async () => {
    const own = (await db.query<{ id: string }>("select id from public.portfolios where user_id = $1 and league_id is null", [ana])).rows[0]!.id;
    await db.query(
      "insert into public.portfolio_snapshots (portfolio_id, equity, cash, margin_used, unrealized_pnl) values ($1, 10000, 10000, 0, 0)",
      [own],
    );
    expect(await asUser(ana, () => count("select 1 from public.portfolio_snapshots"))).toBe(1);
    expect(await asUser(beto, () => count("select 1 from public.portfolio_snapshots"))).toBe(0);
  });

  it("sin iniciar sesión se ven los precios públicos de la portada y nada más", async () => {
    await db.query(
      `insert into public.market_snapshots (taken_at, data, prompt_version, models)
       values (now() + interval '1 minute', $1, 'v1', '{}')`,
      [JSON.stringify({ universe: [{ symbol: "BTCUSDT", baseAsset: "BTC", lastPrice: 100, change24hPct: 1.5 }] })],
    );
    const prices = await as("anon", null, () =>
      db.query<{ base_asset: string; last_price: string }>("select base_asset, last_price from public.latest_market()"),
    );
    expect(prices.rows).toEqual([{ base_asset: "BTC", last_price: "100" }]);
    expect(await as("anon", null, () => count("select 1 from public.portfolio_snapshots"))).toBe(0);
  });

  describe("portafolio simulado", () => {
    let portfolio: string;
    const cash = async () =>
      Number(
        (
          await db.query<{ total: string }>("select sum(amount)::text as total from public.ledger_entries where portfolio_id = $1", [
            portfolio,
          ])
        ).rows[0]!.total,
      );
    const placeOrder = async (margin: number, leverage = 5) =>
      (
        await asUser(beto, () =>
          db.query<{ id: string }>(
            `insert into public.orders (portfolio_id, symbol, direction, leverage, margin, stop, target)
             values ($1, 'ETHUSDT', 'long', $2, $3, 90, 120) returning id`,
            [portfolio, leverage, margin],
          ),
        )
      ).rows[0]!.id;
    const execute = async (orderId: string, fee = 2.5) =>
      (
        await db.query<{ r: { status: string; position_id?: string; reason?: string } }>(
          "select public.execute_open_order($1, 100, 50, 80.5, $2) as r",
          [orderId, fee],
        )
      ).rows[0]!.r;
    const close = async (positionId: string, reason: string, pnl: number, fee: number) =>
      (await db.query<{ ok: boolean }>("select public.close_position($1, 110, $2, $3, $4) as ok", [positionId, reason, pnl, fee]))
        .rows[0]!.ok;

    beforeAll(async () => {
      portfolio = (
        await db.query<{ id: string }>("select id from public.portfolios where user_id = $1 and league_id is null", [beto])
      ).rows[0]!.id;
    });

    it("abrir y cerrar mueve el dinero en una sola operación, y nunca dos veces", async () => {
      const order = await placeOrder(1000);
      const opened = await execute(order);
      expect(opened.status).toBe("ejecutada");
      expect((await execute(order)).status).toBe("omitida");
      expect(await cash()).toBe(10000 - 1000 - 2.5);

      expect(await close(opened.position_id!, "objetivo", 500, 2.75)).toBe(true);
      expect(await close(opened.position_id!, "objetivo", 500, 2.75)).toBe(false);
      expect(await cash()).toBe(10000 - 2.5 + 500 - 2.75);
    });

    it("la toma parcial devuelve esa parte del margen y el resultado final suma las dos partes", async () => {
      const opened = await execute(await placeOrder(1000), 2.5);
      const before = await cash();
      const take = (fraction: number) =>
        db.query<{ ok: boolean }>("select public.take_partial_profit($1, $2, 105, 125, 1.31) as ok", [opened.position_id, fraction]);
      expect((await take(0.5)).rows[0]!.ok).toBe(true);
      // Una sola vez por posición.
      expect((await take(0.5)).rows[0]!.ok).toBe(false);
      await expect(take(1)).rejects.toThrow(/inválida/);
      const position = await db.query<{ margin: string; quantity: string; partial_pnl: string; partial_price: string }>(
        "select margin::text, quantity::text, partial_pnl::text, partial_price::text from public.positions where id = $1",
        [opened.position_id],
      );
      expect(position.rows[0]).toEqual({ margin: "500.00", quantity: "25.0", partial_pnl: "125.00", partial_price: "105" });
      expect(await cash()).toBeCloseTo(before + 500 + 125 - 1.31, 6);
      // Desde el navegador no se puede.
      await expect(
        asUser(beto, () => db.query("select public.take_partial_profit($1, 0.5, 105, 125, 1)", [opened.position_id])),
      ).rejects.toThrow(/permission denied/);
      // El resto se cierra en el objetivo: el resultado guardado es el de las dos partes.
      expect(await close(opened.position_id!, "objetivo", 250, 1.4)).toBe(true);
      const closed = await db.query<{ realized_pnl: string }>("select realized_pnl::text from public.positions where id = $1", [opened.position_id]);
      expect(Number(closed.rows[0]!.realized_pnl)).toBe(375);
      expect(await cash()).toBeCloseTo(before + 500 + 125 - 1.31 + 500 + 250 - 1.4, 6);
    });

    it("un cierre calculado antes de la toma parcial no se aplica: espera la próxima revisión", async () => {
      const id = (await execute(await placeOrder(1000), 2.5)).position_id!;
      await db.query("update public.positions set unrealized_pnl = 80 where id = $1", [id]);
      expect((await db.query<{ ok: boolean }>("select public.take_partial_profit($1, 0.5, 105, 125, 1.31) as ok", [id])).rows[0]!.ok).toBe(true);
      const taken = await db.query<{ margin_released: string; unrealized_pnl: string }>(
        "select margin_released::text, unrealized_pnl::text from public.positions where id = $1",
        [id],
      );
      // El margen devuelto queda anotado (para medir en % de lo que se puso) y lo abierto es sólo del resto.
      expect(taken.rows[0]).toEqual({ margin_released: "500.00", unrealized_pnl: "40.00" });
      // Quien calculó el cierre con la posición entera (sin ver la toma) no la cierra.
      expect((await db.query<{ ok: boolean }>("select public.close_position($1, 110, 'objetivo', 500, 2.8, false) as ok", [id])).rows[0]!.ok).toBe(false);
      // Una orden de cierre con el resultado viejo queda pendiente para la próxima revisión.
      const order = (
        await asUser(beto, () =>
          db.query<{ id: string }>(
            "insert into public.orders (portfolio_id, kind, position_id, symbol, direction, leverage) values ($1, 'cerrar', $2, 'ETHUSDT', 'long', 5) returning id",
            [portfolio, id],
          ),
        )
      ).rows[0]!.id;
      const closeOrder = async (pnl: number, seen: boolean) =>
        (await db.query<{ r: { status: string } }>("select public.execute_close_order($1, 110, $2, 1.4, $3) as r", [order, pnl, seen])).rows[0]!.r.status;
      expect(await closeOrder(500, false)).toBe("omitida");
      expect((await db.query<{ status: string }>("select status::text from public.orders where id = $1", [order])).rows[0]!.status).toBe("pendiente");
      // Con los datos nuevos se cierra, y el resultado guardado suma las dos partes.
      expect(await closeOrder(250, true)).toBe("ejecutada");
      const closed = await db.query<{ status: string; realized_pnl: string }>("select status::text, realized_pnl::text from public.positions where id = $1", [id]);
      expect(closed.rows[0]).toEqual({ status: "cerrada", realized_pnl: "375.00" });
    });

    it("la base suma el saldo por tipo de movimiento (sin el tope de filas de la API) y cada uno ve sólo lo suyo", async () => {
      const totals = await asUser(beto, () =>
        db.query<{ kind: string; amount: string }>("select kind, amount::text from public.ledger_totals where portfolio_id = $1", [portfolio]),
      );
      expect(totals.rows.reduce((sum, row) => sum + Number(row.amount), 0)).toBeCloseTo(await cash(), 8);
      expect(Number(totals.rows.find((row) => row.kind === "deposito")!.amount)).toBe(10000);
      // Una fila por tipo, no una por movimiento.
      expect(new Set(totals.rows.map((row) => row.kind)).size).toBe(totals.rows.length);
      expect(await asUser(ana, () => count("select 1 from public.ledger_totals where portfolio_id = $1", [portfolio]))).toBe(0);
      await expect(as("anon", null, () => count("select 1 from public.ledger_totals"))).rejects.toThrow(/permission denied/);
    });

    it("sin saldo suficiente la orden se rechaza, y una liquidación pierde el margen completo", async () => {
      const before = await cash();
      const tooBig = await execute(await placeOrder(20000));
      expect(tooBig.status).toBe("rechazada");
      expect(tooBig.reason).toMatch(/saldo suficiente/);
      expect(await cash()).toBe(before);

      const opened = await execute(await placeOrder(500, 10), 2);
      expect(await close(opened.position_id!, "liquidacion", -500, 0)).toBe(true);
      expect(await cash()).toBe(before - 500 - 2);
      const position = await db.query<{ status: string; realized_pnl: string }>(
        "select status, realized_pnl from public.positions where id = $1",
        [opened.position_id],
      );
      expect(position.rows[0]).toEqual({ status: "liquidada", realized_pnl: "-500.00" });
    });

    it("desde el navegador no se puede ejecutar nada, ni cerrar posiciones ajenas", async () => {
      const order = await placeOrder(100);
      await expect(asUser(beto, () => execute(order))).rejects.toThrow(/permission denied/);
      await expect(asUser(beto, () => close("00000000-0000-0000-0000-000000000000", "manual", 0, 0))).rejects.toThrow(
        /permission denied/,
      );

      const betoPosition = (await execute(order)).position_id!;
      const anaPortfolio = (
        await db.query<{ id: string }>("select id from public.portfolios where user_id = $1 and league_id is null", [ana])
      ).rows[0]!.id;
      const closeOrder = (
        await asUser(ana, () =>
          db.query<{ id: string }>(
            `insert into public.orders (portfolio_id, kind, position_id, symbol, direction, leverage)
             values ($1, 'cerrar', $2, 'ETHUSDT', 'long', 5) returning id`,
            [anaPortfolio, betoPosition],
          ),
        )
      ).rows[0]!.id;
      const result = await db.query<{ r: { status: string } }>("select public.execute_close_order($1, 110, 10, 0.1) as r", [
        closeOrder,
      ]);
      expect(result.rows[0]!.r.status).toBe("rechazada");
      expect(await count("select 1 from public.positions where id = $1 and status = 'abierta'", [betoPosition])).toBe(1);
    });

    it("la posición copia el plan de salida de la orden: stop inicial, mejor precio y plazo máximo", async () => {
      const order = (
        await asUser(beto, () =>
          db.query<{ id: string }>(
            `insert into public.orders (portfolio_id, symbol, direction, leverage, margin, stop, target, exit_plan)
             values ($1, 'ETHUSDT', 'long', 2, 200, 90, 120, '{"breakevenAfter": 10, "maxHoldHours": 48}') returning id`,
            [portfolio],
          ),
        )
      ).rows[0]!.id;
      const opened = await execute(order);
      const row = await db.query<{ initial_stop: string; best_price: string; hours: number; plan: { breakevenAfter: number } }>(
        `select initial_stop, best_price, exit_plan as plan,
                round(extract(epoch from (max_hold_until - opened_at)) / 3600)::int as hours
         from public.positions where id = $1`,
        [opened.position_id],
      );
      expect(row.rows[0]).toMatchObject({ initial_stop: "90", best_price: "100", hours: 48, plan: { breakevenAfter: 10 } });
    });

    it("el stop sólo se acerca al precio y el funding se cobra una sola vez por período", async () => {
      const opened = await execute(await placeOrder(300, 3));
      const positionId = opened.position_id!;
      const stopOf = async () =>
        (await db.query<{ stop: string; best_price: string }>("select stop, best_price from public.positions where id = $1", [positionId])).rows[0]!;
      await db.query("select public.advance_position_stop($1, 100.1, 112)", [positionId]);
      expect(await stopOf()).toEqual({ stop: "100.1", best_price: "112" });
      // Otra revisión con datos más viejos no puede alejar el stop ni empeorar el mejor precio.
      await db.query("select public.advance_position_stop($1, 95, 105)", [positionId]);
      expect(await stopOf()).toEqual({ stop: "100.1", best_price: "112" });

      const before = await cash();
      const apply = async (amount: number, until: string) =>
        (await db.query<{ ok: boolean }>("select public.apply_funding($1, $2, $3) as ok", [positionId, amount, until])).rows[0]!.ok;
      expect(await apply(-1.237, "2026-09-29T08:00:00Z")).toBe(true);
      expect(await apply(-1.237, "2026-09-29T08:00:00Z")).toBe(false);
      expect(await apply(0.5, "2026-09-29T16:00:00Z")).toBe(true);
      expect(await cash()).toBeCloseTo(before - 1.24 + 0.5, 10);
      const funding = await db.query<{ funding: string }>("select funding from public.positions where id = $1", [positionId]);
      expect(funding.rows[0]!.funding).toBe("-0.74");
      await expect(asUser(beto, () => apply(100, "2026-09-30T00:00:00Z"))).rejects.toThrow(/permission denied/);
    });

    it("cierra por stop movido y por plazo, y rechaza motivos inventados", async () => {
      const first = await execute(await placeOrder(100, 2));
      const second = await execute(await placeOrder(100, 2));
      expect(await close(first.position_id!, "stop_movil", 3, 0.1)).toBe(true);
      expect(await close(second.position_id!, "tiempo", -2, 0.1)).toBe(true);
      const third = await execute(await placeOrder(100, 2));
      await expect(close(third.position_id!, "porque_si", 0, 0)).rejects.toThrow(/Motivo de cierre inválido/);
    });

    it("el objetivo sólo se acerca a la entrada, guarda el inicial y cierra como objetivo acercado", async () => {
      const opened = await execute(await placeOrder(100, 2));
      const positionId = opened.position_id!;
      const targetOf = async () =>
        (
          await db.query<{ target: string; initial_target: string }>("select target, initial_target from public.positions where id = $1", [
            positionId,
          ])
        ).rows[0]!;
      expect(await targetOf()).toEqual({ target: "120", initial_target: "120" });
      await db.query("select public.advance_position_target($1, 110)", [positionId]);
      expect(await targetOf()).toEqual({ target: "110", initial_target: "120" });
      // Una revisión atrasada no puede volver a alejarlo, y el jugador no puede moverlo.
      await db.query("select public.advance_position_target($1, 120)", [positionId]);
      expect((await targetOf()).target).toBe("110");
      await expect(asUser(beto, () => db.query("select public.advance_position_target($1, 101)", [positionId]))).rejects.toThrow(
        /permission denied/,
      );
      expect(await close(positionId, "objetivo_movil", 20, 0.1)).toBe(true);
      const note = await db.query<{ note: string }>("select note from public.ledger_entries where position_id = $1 and kind = 'pnl_realizado'", [
        positionId,
      ]);
      expect(note.rows[0]!.note).toBe("Cierre por objetivo acercado");
    });

    it("una orden creada con la API no puede traer el stop del lado equivocado ni un plan que rompa la ejecución", async () => {
      const insert = (values: string) =>
        asUser(beto, () =>
          db.query<{ id: string }>(
            `insert into public.orders (portfolio_id, symbol, direction, leverage, margin, stop, target, exit_plan)
             values ($1, 'ETHUSDT', ${values}) returning id`,
            [portfolio],
          ),
        );
      await expect(insert("'long', 2, 100, 1000000000, 2000000000, null")).resolves.toBeDefined(); // stop < objetivo: la base no conoce el precio
      await expect(insert("'long', 2, 100, 120, 90, null")).rejects.toThrow(/orders_levels_side/);
      await expect(insert("'short', 2, 100, 90, 120, null")).rejects.toThrow(/orders_levels_side/);
      await expect(insert("'long', 2, 100, -5, 120, null")).rejects.toThrow(/orders_levels_positive/);
      await expect(insert(`'long', 2, 100, 90, 120, '"plan"'`)).rejects.toThrow(/orders_exit_plan_object/);
      await expect(insert("'long', 25, 100, 90, 120, null")).rejects.toThrow(/orders_leverage_max/);

      // Los campos que maneja el servidor no se pueden inventar al crear la orden (sería una trampa:
      // con un checked_at viejo, una orden límite se llenaría con precios de hace meses).
      const forged = await asUser(beto, () =>
        db.query<{ id: string }>(
          `insert into public.orders (portfolio_id, symbol, direction, leverage, margin, stop, target, order_type, limit_price,
             expires_at, created_at, checked_at, alerted_at, executed_at, reject_reason)
           values ($1, 'ETHUSDT', 'long', 2, 100, 90, 120, 'limite', 95, now() + interval '1 day',
             now() - interval '300 days', now() - interval '300 days', now(), now(), 'inventado')
           returning id`,
          [portfolio],
        ),
      );
      const stored = await db.query<{ checked_at: string | null; alerted_at: string | null; executed_at: string | null; reject_reason: string | null; fresh: boolean }>(
        "select checked_at, alerted_at, executed_at, reject_reason, created_at > now() - interval '1 minute' as fresh from public.orders where id = $1",
        [forged.rows[0]!.id],
      );
      expect(stored.rows[0]).toEqual({ checked_at: null, alerted_at: null, executed_at: null, reject_reason: null, fresh: true });
      // Un cierre copia el apalancamiento de la posición: el límite de 20x no se aplica.
      await expect(
        asUser(beto, () =>
          db.query(`insert into public.orders (portfolio_id, kind, symbol, direction, leverage) values ($1, 'cerrar', 'ETHUSDT', 'long', 25)`, [
            portfolio,
          ]),
        ),
      ).resolves.toBeDefined();

      // Un plazo que no es un número, o uno enorme, se ignora en vez de romper la ejecución.
      for (const plan of ['{"maxHoldHours": "x"}', '{"maxHoldHours": 1e30}', '{"maxHoldHours": -3}']) {
        const order = (await insert(`'long', 2, 100, 90, 120, '${plan}'`)).rows[0]!.id;
        const opened = await execute(order);
        expect(opened.status).toBe("ejecutada");
        const row = await db.query<{ max_hold_until: string | null }>("select max_hold_until from public.positions where id = $1", [
          opened.position_id,
        ]);
        expect(row.rows[0]!.max_hold_until).toBeNull();
      }
    });

    it("la peor caída se calcula con todas las fotos del balance (y sólo del portafolio que uno puede ver)", async () => {
      const other = (
        await db.query<{ id: string }>("select id from public.portfolios where user_id = $1 and league_id is null", [ana])
      ).rows[0]!.id;
      await db.query(
        `insert into public.portfolio_snapshots (portfolio_id, taken_at, equity, cash, margin_used, unrealized_pnl)
         values ($1, '2026-10-01T00:00:00Z', 10000, 10000, 0, 0),
                ($1, '2026-10-02T00:00:00Z', 12000, 12000, 0, 0),
                ($1, '2026-10-03T00:00:00Z', 9000, 9000, 0, 0),
                ($1, '2026-10-04T00:00:00Z', 11000, 11000, 0, 0)`,
        [other],
      );
      const drawdown = (user: string) =>
        asUser(user, () => db.query<{ dd: string }>("select round(public.portfolio_max_drawdown($1), 2)::text as dd", [other]));
      expect((await drawdown(ana)).rows[0]!.dd).toBe("25.00");
      // Beto no ve el portafolio personal de Ana: para él no hay fotos.
      expect((await drawdown(beto)).rows[0]!.dd).toBe("0.00");
    });

    it("el balance de cada día usa el día de la zona horaria del jugador y sólo muestra lo suyo", async () => {
      // A las 01:00 UTC del 30 todavía es el 29 en Chile (UTC-3).
      await db.query(
        `insert into public.portfolio_snapshots (portfolio_id, taken_at, equity, cash, margin_used, unrealized_pnl)
         values ($1, '2026-09-29T12:00:00Z', 10000, 10000, 0, 0),
                ($1, '2026-09-30T01:00:00Z', 10100, 10100, 0, 0),
                ($1, '2026-09-30T12:00:00Z', 10050, 10050, 0, 0)`,
        [portfolio],
      );
      const days = (timeZone: string, user = beto) =>
        asUser(user, () =>
          db.query<{ day: string; equity: string }>(
            "select day::text, equity::text from public.daily_equity($1, $2, '2026-09-29T00:00:00Z') order by day",
            [portfolio, timeZone],
          ),
        );
      expect((await days("America/Santiago")).rows).toEqual([
        { day: "2026-09-29", equity: "10100.00" },
        { day: "2026-09-30", equity: "10050.00" },
      ]);
      expect((await days("UTC")).rows.map((r) => r.day)).toEqual(["2026-09-29", "2026-09-30"]);
      expect((await days("UTC")).rows[0]!.equity).toBe("10000.00");
      // Ana no ve el portafolio personal de Beto.
      expect((await days("UTC", ana)).rows).toEqual([]);
    });

    it("una orden límite necesita precio y vencimiento, y vence en 7 días como máximo", async () => {
      const insert = (extra: string) =>
        asUser(beto, () =>
          db.query(
            `insert into public.orders (portfolio_id, symbol, direction, leverage, margin, order_type, limit_price, expires_at)
             values ($1, 'ETHUSDT', 'long', 2, 100, 'limite', ${extra})`,
            [portfolio],
          ),
        );
      await expect(insert("null, now() + interval '1 day'")).rejects.toThrow(/orders_limit_complete/);
      await expect(insert("95, now() + interval '8 days'")).rejects.toThrow(/orders_limit_expiry/);
      await expect(insert("95, now() + interval '1 day'")).resolves.toBeDefined();
    });

    it("una orden stop (entra si rompe) usa el precio de activación y vence igual que una límite", async () => {
      const insert = (type: string, extra: string) =>
        asUser(beto, () =>
          db.query(
            `insert into public.orders (portfolio_id, symbol, direction, leverage, margin, order_type, limit_price, expires_at)
             values ($1, 'ETHUSDT', 'long', 2, 100, '${type}', ${extra})`,
            [portfolio],
          ),
        );
      await expect(insert("stop", "105, now() + interval '1 day'")).resolves.toBeDefined();
      await expect(insert("stop", "null, now() + interval '1 day'")).rejects.toThrow(/orders_limit_complete/);
      await expect(insert("stop", "105, null")).rejects.toThrow(/orders_limit_complete/);
      await expect(insert("otra", "105, now() + interval '1 day'")).rejects.toThrow(/orders_order_type_check/);
    });

    it("el diario de trading es sólo de su dueño y sólo sobre sus órdenes", async () => {
      const order = await placeOrder(100);
      const lesson = async () =>
        (await db.query<{ lesson: string | null }>("select lesson from public.trade_notes where order_id = $1", [order])).rows[0]!.lesson;
      await asUser(beto, () => db.query("insert into public.trade_notes (order_id, reason) values ($1, 'Rompió el máximo de 20 días con volumen')", [order]));
      expect(await asUser(beto, () => count("select 1 from public.trade_notes where order_id = $1", [order]))).toBe(1);
      // Ana no lo ve, no lo cambia y no puede anotar en una orden ajena.
      expect(await asUser(ana, () => count("select 1 from public.trade_notes where order_id = $1", [order]))).toBe(0);
      await asUser(ana, () => db.query("update public.trade_notes set lesson = 'x' where order_id = $1", [order]));
      expect(await lesson()).toBeNull();
      const other = await placeOrder(100);
      await expect(asUser(ana, () => db.query("insert into public.trade_notes (order_id, reason) values ($1, 'x')", [other]))).rejects.toThrow(
        /row-level security/,
      );
      // Beto anota lo que aprendió, pero no puede cambiar de quién es la nota ni pasarse del largo.
      await asUser(beto, () => db.query("update public.trade_notes set lesson = 'Esperar el cierre del día' where order_id = $1", [order]));
      expect(await lesson()).toBe("Esperar el cierre del día");
      await expect(asUser(beto, () => db.query("update public.trade_notes set user_id = $2 where order_id = $1", [order, ana]))).rejects.toThrow(
        /permission denied/,
      );
      await expect(asUser(beto, () => db.query("update public.trade_notes set lesson = repeat('x', 281) where order_id = $1", [order]))).rejects.toThrow(
        /trade_notes_lesson_check/,
      );
      await expect(as("anon", null, () => count("select 1 from public.trade_notes"))).rejects.toThrow(/permission denied/);
    });

    it("el jugador cancela sus órdenes pendientes, pero no cambia nada más ni toca las ajenas", async () => {
      const order = await placeOrder(100);
      await expect(asUser(beto, () => db.query("update public.orders set margin = 1 where id = $1", [order]))).rejects.toThrow(
        /permission denied/,
      );
      await asUser(ana, () => db.query("update public.orders set status = 'cancelada' where id = $1", [order]));
      expect(await count("select 1 from public.orders where id = $1 and status = 'pendiente'", [order])).toBe(1);
      await asUser(beto, () => db.query("update public.orders set status = 'cancelada' where id = $1", [order]));
      expect(await count("select 1 from public.orders where id = $1 and status = 'cancelada'", [order])).toBe(1);
      // Una orden ya ejecutada no se puede "cancelar".
      const executed = await placeOrder(100);
      await execute(executed);
      await asUser(beto, () => db.query("update public.orders set status = 'cancelada' where id = $1", [executed]));
      expect(await count("select 1 from public.orders where id = $1 and status = 'ejecutada'", [executed])).toBe(1);
      // Una cancelada no se puede volver a pendiente.
      await asUser(beto, () => db.query("update public.orders set status = 'pendiente' where id = $1", [order]));
      expect(await count("select 1 from public.orders where id = $1 and status = 'cancelada'", [order])).toBe(1);
    });
  });

  it("el jugador configura sus frenos de seguridad", async () => {
    await asUser(ana, () =>
      db.query(`update public.trader_profiles set protections = '{"enabled": true, "mode": "bloquear"}' where user_id = $1`, [ana]),
    );
    const row = await db.query<{ protections: { mode: string } }>("select protections from public.trader_profiles where user_id = $1", [ana]);
    expect(row.rows[0]!.protections.mode).toBe("bloquear");
  });

  it("las pruebas de las estrategias las lee cualquiera con sesión, pero sólo las escribe el motor", async () => {
    const snapshot = (await db.query<{ id: string }>("select id from public.market_snapshots limit 1")).rows[0]!.id;
    await db.query(
      `insert into public.strategy_reports (snapshot_id, generated_at, period_from, period_to, coins, summaries)
       values ($1, now(), now() - interval '3 years', now(), 20, '[]')`,
      [snapshot],
    );
    expect(await asUser(ana, () => count("select 1 from public.strategy_reports"))).toBe(1);
    expect(await as("anon", null, () => count("select 1 from public.strategy_reports"))).toBe(0);
    await expect(
      asUser(ana, () =>
        db.query(
          `insert into public.strategy_runs (snapshot_id, strategy, symbol, base_asset, candles, period_from, period_to, stats, last_year, compounded, buy_hold_pct, years, evidence)
           values ($1, 'ruptura', 'BTCUSDT', 'BTC', 100, now(), now(), '{}', '{}', '{}', 0, '[]', 'solida')`,
          [snapshot],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("el usuario activa sus avisos de Telegram, pero no puede fijar a qué chat llegan", async () => {
    await asUser(ana, () =>
      db.query("update public.trader_profiles set telegram_link_code = 'abc123', telegram_alerts = false where user_id = $1", [ana]),
    );
    const row = await db.query<{ telegram_link_code: string; telegram_alerts: boolean }>(
      "select telegram_link_code, telegram_alerts from public.trader_profiles where user_id = $1",
      [ana],
    );
    expect(row.rows[0]).toEqual({ telegram_link_code: "abc123", telegram_alerts: false });
    await expect(
      asUser(ana, () => db.query("update public.trader_profiles set telegram_chat_id = 999 where user_id = $1", [ana])),
    ).rejects.toThrow(/permission denied/);
    // Las preferencias normales se siguen guardando.
    await asUser(ana, () => db.query("update public.trader_profiles set max_leverage = 4 where user_id = $1", [ana]));
  });

  it("el aviso de señales al cierre viene apagado; el jugador lo enciende, pero no fija cuándo se le avisó", async () => {
    const row = await db.query<{ telegram_signals: boolean }>("select telegram_signals from public.trader_profiles where user_id = $1", [ana]);
    expect(row.rows[0]!.telegram_signals).toBe(false);
    await asUser(ana, () => db.query("update public.trader_profiles set telegram_signals = true where user_id = $1", [ana]));
    const on = await db.query<{ telegram_signals: boolean }>("select telegram_signals from public.trader_profiles where user_id = $1", [ana]);
    expect(on.rows[0]!.telegram_signals).toBe(true);
    await expect(
      asUser(ana, () => db.query("update public.trader_profiles set telegram_last_signals_at = now() where user_id = $1", [ana])),
    ).rejects.toThrow(/permission denied/);
  });

  it("las alertas de precio: cada uno ve y borra las suyas, sin inventar campos del servidor y con un máximo", async () => {
    const create = (userId: string, values: string) =>
      asUser(userId, () => db.query(`insert into public.price_alerts (user_id, symbol, direction, price, note, triggered_at, checked_at) values ${values}`));
    // Una alerta "ya cumplida" o "ya revisada" no avisaría nunca: el servidor limpia esos campos.
    await create(ana, `('${ana}', 'SOLUSDT', 'sube', 125, 'comprar si rompe', now(), now())`);
    const own = await db.query<{ triggered_at: string | null; checked_at: string | null }>(
      "select triggered_at, checked_at from public.price_alerts where user_id = $1",
      [ana],
    );
    expect(own.rows).toEqual([{ triggered_at: null, checked_at: null }]);
    expect(await asUser(beto, () => count("select 1 from public.price_alerts"))).toBe(0);
    // No se crean a nombre de otro, ni con datos inválidos.
    await expect(create(beto, `('${ana}', 'BTCUSDT', 'sube', 90000, null, null, null)`)).rejects.toThrow(/row-level security/);
    await expect(create(ana, `('${ana}', 'SOL', 'sube', 125, null, null, null)`)).rejects.toThrow(/check/);
    await expect(create(ana, `('${ana}', 'SOLUSDT', 'arriba', 125, null, null, null)`)).rejects.toThrow(/check/);
    await expect(create(ana, `('${ana}', 'SOLUSDT', 'baja', -1, null, null, null)`)).rejects.toThrow(/check/);
    // Nadie las marca como cumplidas desde el navegador (sólo el motor), y otro no las puede borrar.
    await asUser(ana, () => db.query("update public.price_alerts set triggered_at = now()"));
    expect(await count("select 1 from public.price_alerts where triggered_at is not null")).toBe(0);
    await asUser(beto, () => db.query("delete from public.price_alerts"));
    expect(await count("select 1 from public.price_alerts where user_id = $1", [ana])).toBe(1);
    // Máximo 20 activas por jugador.
    const many = Array.from({ length: 19 }, (_, i) => `('${ana}', 'ETHUSDT', 'sube', ${3000 + i}, null, null, null)`).join(", ");
    await create(ana, many);
    await expect(create(ana, `('${ana}', 'XRPUSDT', 'sube', 2, null, null, null)`)).rejects.toThrow(/20 alertas activas/);
    await asUser(ana, () => db.query("delete from public.price_alerts where user_id = $1", [ana]));
    expect(await count("select 1 from public.price_alerts")).toBe(0);
    await expect(as("anon", null, () => count("select 1 from public.price_alerts"))).rejects.toThrow(/permission denied/);
  });

  it("borrar una cuenta elimina sus datos en cascada, incluido el registro contable", async () => {
    await db.query("delete from auth.users where id = $1", [beto]);
    expect(await count("select 1 from public.portfolios where user_id = $1", [beto])).toBe(0);
    expect(await count("select 1 from public.profiles where id = $1", [beto])).toBe(0);
  });
});

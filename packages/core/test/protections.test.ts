import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROTECTIONS,
  activeProtections,
  locksFor,
  openRiskOf,
  parseProtections,
  portfolioHeats,
  protectionLookbackMs,
  riskAtStop,
  worstHeat,
  type ClosedTradeInfo,
  type ProtectionSettings,
} from "../src";

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 8, 29, 12);
const at = (hoursAgo: number) => NOW - hoursAgo * HOUR;
const trade = (symbol: string, hoursAgo: number, reason: string, pnl: number): ClosedTradeInfo => ({ symbol, closedAt: at(hoursAgo), reason, pnl });

describe("frenos de seguridad", () => {
  it("pausa todo después de 3 stops en 24 horas, por el tiempo de la pausa", () => {
    const trades = [trade("SOLUSDT", 20, "stop", -30), trade("BTCUSDT", 10, "stop", -40), trade("ETHUSDT", 2, "liquidacion", -100)];
    const locks = activeProtections(trades, NOW, { ...DEFAULT_PROTECTIONS, cooldownHours: 0, losingTradesPerCoin: 0 }, 10_000);
    expect(locks.map((l) => l.kind)).toEqual(["racha_stops"]);
    expect(locks[0]!.symbol).toBeNull();
    expect(locks[0]!.until).toBe(at(2) + 24 * HOUR);
  });

  it("no cuenta como racha stops separados por más de la ventana, ni un stop movido con ganancia", () => {
    const trades = [trade("SOLUSDT", 60, "stop", -30), trade("BTCUSDT", 10, "stop", -40), trade("ETHUSDT", 2, "stop_movil", 15)];
    expect(activeProtections(trades, NOW, { ...DEFAULT_PROTECTIONS, cooldownHours: 0 }, 10_000)).toEqual([]);
  });

  it("pausa todo si lo cerrado en la semana cae más que el límite", () => {
    const trades = [trade("SOLUSDT", 100, "objetivo", 500), trade("BTCUSDT", 50, "stop", -1200), trade("ETHUSDT", 5, "manual", -600)];
    const locks = activeProtections(trades, NOW, { ...DEFAULT_PROTECTIONS, cooldownHours: 0, losingTradesPerCoin: 0 }, 8700);
    const drawdown = locks.find((l) => l.kind === "caida");
    expect(drawdown).toBeDefined();
    expect(drawdown!.until).toBe(at(5) + 24 * HOUR);
  });

  it("enfría una moneda recién cerrada y pausa la que viene perdiendo", () => {
    const trades = [trade("SOLUSDT", 1, "objetivo", 50), trade("DOGEUSDT", 30, "stop", -20), trade("DOGEUSDT", 3, "manual", -10)];
    const locks = activeProtections(trades, NOW, DEFAULT_PROTECTIONS, 10_000);
    expect(locks.find((l) => l.symbol === "SOLUSDT")?.kind).toBe("enfriamiento");
    expect(locks.find((l) => l.symbol === "DOGEUSDT")?.kind).toBe("moneda_perdedora");
    expect(locksFor("SOLUSDT", locks).map((l) => l.kind)).toEqual(["enfriamiento"]);
    expect(locksFor("BTCUSDT", locks)).toEqual([]);
  });

  it("con el máximo de operaciones abiertas no deja abrir otra hasta que se cierre una", () => {
    const locks = activeProtections([], NOW, DEFAULT_PROTECTIONS, 10_000, 5);
    expect(locks).toHaveLength(1);
    expect(locks[0]).toMatchObject({ kind: "maximo_abiertas", symbol: null, until: null, untilText: "hasta que tengas menos de 5 abiertas (contando las órdenes que esperan)" });
    expect(locks[0]!.detail).toContain("Tienes 5 operaciones abiertas");
    expect(activeProtections([], NOW, DEFAULT_PROTECTIONS, 10_000, 4)).toEqual([]);
    // Un 0 apaga la regla.
    expect(activeProtections([], NOW, { ...DEFAULT_PROTECTIONS, maxOpenPositions: 0 }, 10_000, 12)).toEqual([]);
    // Va primero: dura más que cualquier pausa con hora.
    const both = activeProtections([trade("SOLUSDT", 1, "objetivo", 50)], NOW, DEFAULT_PROTECTIONS, 10_000, 6);
    expect(both.map((l) => l.kind)).toEqual(["maximo_abiertas", "enfriamiento"]);
  });

  it("el riesgo abierto suma lo que se perdería si todo tocara el stop, y pausa sobre el máximo", () => {
    // Long de 1 BTC a 100 con stop en 95: pierde 5 más la comisión de salida (95 × 0,05 %).
    expect(riskAtStop({ direction: "long", entry: 100, stop: 95, quantity: 1, margin: 20 })).toBeCloseTo(5.0475, 10);
    // Short: el stop está arriba.
    expect(riskAtStop({ direction: "short", entry: 100, stop: 104, quantity: 2, margin: 40 })).toBeCloseTo(8 + 104 * 2 * 0.0005, 10);
    // Con el stop en la entrada (o más allá) ya no arriesga nada.
    expect(riskAtStop({ direction: "long", entry: 100, stop: 100.1, quantity: 1, margin: 20 })).toBe(0);
    // Sin stop, todo el margen; y nunca más que el margen (margen aislado).
    expect(riskAtStop({ direction: "long", entry: 100, stop: null, quantity: 1, margin: 20 })).toBe(20);
    expect(riskAtStop({ direction: "long", entry: 100, stop: 50, quantity: 1, margin: 20 })).toBe(20);
    // Desde el precio de ahora: lo ya perdido está en el valor del portafolio y no se cuenta dos veces.
    expect(riskAtStop({ direction: "long", entry: 100, price: 96, stop: 95, quantity: 1, margin: 20 })).toBeCloseTo(1 + 95 * 0.0005, 10);
    // Y nunca más que lo que queda de la posición (margen más resultado abierto).
    expect(riskAtStop({ direction: "long", entry: 100, price: 85, stop: 50, quantity: 1, margin: 20 })).toBe(5);
    // Lo ya ganado no cuenta como riesgo: con el stop en la entrada, nada; con el stop abajo, desde la entrada.
    expect(riskAtStop({ direction: "long", entry: 60_000, price: 63_000, stop: 60_060, quantity: 1, margin: 6_000 })).toBe(0);
    expect(riskAtStop({ direction: "long", entry: 100, price: 110, stop: 95, quantity: 1, margin: 20 })).toBeCloseTo(5 + 95 * 0.0005, 10);
    expect(riskAtStop({ direction: "short", entry: 100, price: 90, stop: 99.9, quantity: 1, margin: 20 })).toBe(0);
    const items = [
      { direction: "long" as const, entry: 100, stop: 95, quantity: 60, margin: 1000 },
      { direction: "short" as const, entry: 50, stop: 52, quantity: 150, margin: 1000 },
    ];
    const risk = openRiskOf(items);
    expect(risk).toBeCloseTo(300 + 60 * 95 * 0.0005 + 300 + 150 * 52 * 0.0005, 8);
    // Se mide en cada portafolio: 10.000 US$ con ~6,07 % en riesgo pasa el máximo de 6 %.
    const heats = portfolioHeats(
      [
        { id: "p", where: "tu portafolio personal" },
        { id: "l", where: "la liga Amigos" },
      ],
      new Map([
        ["p", 8000],
        ["l", 1000],
      ]),
      [
        { portfolio_id: "p", direction: "long", entry_price: 100, last_price: null, stop: 95, quantity: 60, margin: 1000, unrealized_pnl: 0 },
        { portfolio_id: "p", direction: "short", entry_price: 50, last_price: null, stop: 52, quantity: 150, margin: 1000, unrealized_pnl: 0 },
      ],
      // Una orden de mercado que todavía espera a Binance cuenta con todo su margen.
      [{ portfolio_id: "l", direction: "long", margin: 100, leverage: 3, stop: 90, limit_price: null }],
    );
    expect(heats[0]!.openRisk).toBeCloseTo(risk, 8);
    expect(heats[0]!.equity).toBe(10_000);
    expect(heats[1]).toMatchObject({ openRisk: 100, equity: 1000, pct: 10 });
    expect(worstHeat(heats)!.where).toBe("la liga Amigos");
    const locks = activeProtections([], NOW, DEFAULT_PROTECTIONS, 11_000, 2, heats[0]!);
    expect(locks).toHaveLength(1);
    expect(locks[0]).toMatchObject({ kind: "riesgo_abierto", symbol: null, until: null });
    expect(locks[0]!.detail).toContain("Si todo lo abierto en tu portafolio personal tocara el stop ahora, perderías 6,1% de ese portafolio");
    expect(activeProtections([], NOW, DEFAULT_PROTECTIONS, 10_000, 2, { pct: 5.9, where: "x" })).toEqual([]);
    expect(activeProtections([], NOW, { ...DEFAULT_PROTECTIONS, maxOpenRiskPct: 0 }, 10_000, 2, { pct: 50, where: "x" })).toEqual([]);
    expect(worstHeat([])).toBeNull();
    expect(parseProtections({}).maxOpenRiskPct).toBe(6);
    expect(parseProtections({ maxOpenRiskPct: 99 }).maxOpenRiskPct).toBe(30);
  });

  it("apagados no pausan nada", () => {
    const trades = [trade("SOLUSDT", 3, "stop", -30), trade("SOLUSDT", 2, "stop", -30), trade("SOLUSDT", 1, "stop", -30)];
    expect(activeProtections(trades, NOW, { ...DEFAULT_PROTECTIONS, enabled: false }, 10_000, 20)).toEqual([]);
  });

  it("lee la configuración guardada con valores por defecto y dentro de los límites", () => {
    expect(parseProtections(null)).toEqual(DEFAULT_PROTECTIONS);
    const parsed = parseProtections({ enabled: false, mode: "bloquear", stopStreak: 99, cooldownHours: -3, maxDrawdownPct: "20", extra: 1 });
    expect(parsed).toEqual({ ...DEFAULT_PROTECTIONS, enabled: false, mode: "bloquear", stopStreak: 10, cooldownHours: 0, maxDrawdownPct: 20 });
    // Los frenos guardados antes del máximo de abiertas lo reciben por defecto; y se puede apagar con 0.
    expect(parseProtections({ stopStreak: 4 }).maxOpenPositions).toBe(5);
    expect(parseProtections({ maxOpenPositions: 0 }).maxOpenPositions).toBe(0);
    expect(parseProtections({ maxOpenPositions: 50 }).maxOpenPositions).toBe(20);
    expect(parseProtections({ mode: "otra" }).mode).toBe("avisar");
  });

  it("lo cerrado antes de la ventana que miran ya no cambia ninguna pausa", () => {
    // Un sorteo fijo (mulberry32) para que la prueba sea siempre la misma.
    let state = 42;
    const random = () => {
      state = (state + 0x6d2b79f5) | 0;
      let x = Math.imul(state ^ (state >>> 15), 1 | state);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
    };
    const symbols = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "DOGEUSDT"];
    const reasons = ["stop", "stop_movil", "objetivo", "tiempo", "liquidacion", "manual"];
    const variants: ProtectionSettings[] = [
      DEFAULT_PROTECTIONS,
      { ...DEFAULT_PROTECTIONS, stopStreak: 2, stopWindowHours: 72, pauseHours: 48, maxDrawdownPct: 5, drawdownWindowDays: 3, cooldownHours: 12 },
    ];
    let withLocks = 0;
    for (let round = 0; round < 200; round++) {
      const trades = Array.from({ length: 1 + Math.floor(random() * 25) }, () =>
        trade(symbols[Math.floor(random() * symbols.length)]!, random() * 30 * 24, reasons[Math.floor(random() * reasons.length)]!, (random() - 0.6) * 800),
      );
      const settings = variants[round % variants.length]!;
      const equity = 5_000 + random() * 10_000;
      const recent = trades.filter((t) => t.closedAt >= NOW - protectionLookbackMs(settings));
      const all = activeProtections(trades, NOW, settings, equity);
      expect(activeProtections(recent, NOW, settings, equity)).toEqual(all);
      if (all.length > 0) withLocks++;
    }
    // La prueba sirve si en muchos casos hay alguna pausa activa.
    expect(withLocks).toBeGreaterThan(50);
  });
});

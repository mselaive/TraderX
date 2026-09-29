import { describe, expect, it } from "vitest";
import {
  MAKER_FEE_RATE,
  NO_EXIT_PLAN,
  TAKER_FEE_RATE,
  advanceStop,
  checkExit,
  closePosition,
  fundingCost,
  fundingPayment,
  openPosition,
  portfolioEquity,
  standardTargetSteps,
  targetAt,
  unrealizedPnl,
  type PositionState,
} from "../src";

describe("abrir una posición", () => {
  it("calcula tamaño, liquidación y comisión", () => {
    const p = openPosition({ symbol: "BTCUSDT", direction: "long", leverage: 10, margin: 100, price: 100 });
    expect(p.notional).toBe(1000);
    expect(p.quantity).toBe(10);
    expect(p.fee).toBeCloseTo(0.5, 10);
    expect(p.liquidationPrice).toBeCloseTo(90.36, 2);
  });

  it("rechaza margen o precio inválidos", () => {
    expect(() => openPosition({ symbol: "BTCUSDT", direction: "long", leverage: 2, margin: 0, price: 100 })).toThrow(RangeError);
  });

  it("una orden límite paga la comisión de maker, más barata", () => {
    const p = openPosition({ symbol: "BTCUSDT", direction: "long", leverage: 10, margin: 100, price: 100, feeRate: MAKER_FEE_RATE });
    expect(p.fee).toBeCloseTo(0.2, 10);
  });
});

describe("stops que se mueven", () => {
  const base = { direction: "long" as const, entryPrice: 100, stop: 95, bestPrice: 100 };

  it("mueve el stop a la entrada (más comisiones) al avanzar lo pedido", () => {
    const plan = { ...NO_EXIT_PLAN, breakevenAfter: 5 };
    expect(advanceStop(base, plan, { high: 104, low: 99 })).toEqual({ stop: 95, bestPrice: 104, moved: null });
    const moved = advanceStop(base, plan, { high: 105.5, low: 99 });
    expect(moved.moved).toBe("entrada");
    expect(moved.stop).toBeCloseTo(100 * (1 + 2 * TAKER_FEE_RATE), 10);
  });

  it("el stop móvil sigue al mejor precio y nunca se aleja", () => {
    const plan = { ...NO_EXIT_PLAN, trailDistance: 3, trailAfter: 2 };
    expect(advanceStop(base, plan, { high: 101.5, low: 99 }).stop).toBe(95);
    const first = advanceStop(base, plan, { high: 106, low: 100 });
    expect(first).toEqual({ stop: 103, bestPrice: 106, moved: "movil" });
    const back = advanceStop({ ...base, stop: 103, bestPrice: 106 }, plan, { high: 104, low: 102 });
    expect(back).toEqual({ stop: 103, bestPrice: 106, moved: null });
  });

  it("en un short el stop baja", () => {
    const short = { direction: "short" as const, entryPrice: 100, stop: 105, bestPrice: 100 };
    const update = advanceStop(short, { ...NO_EXIT_PLAN, trailDistance: 3, trailAfter: 0 }, { high: 101, low: 94 });
    expect(update).toEqual({ stop: 97, bestPrice: 94, moved: "movil" });
  });
});

describe("funding", () => {
  it("con tasa positiva el long paga y el short cobra", () => {
    expect(fundingPayment("long", 2, 100, 0.0001)).toBeCloseTo(-0.02, 10);
    expect(fundingPayment("short", 2, 100, 0.0001)).toBeCloseTo(0.02, 10);
    expect(fundingPayment("long", 2, 100, -0.0001)).toBeCloseTo(0.02, 10);
  });
});

describe("resultado de la posición", () => {
  it("gana en un long cuando sube y en un short cuando baja", () => {
    expect(unrealizedPnl("long", 10, 100, 110)).toBe(100);
    expect(unrealizedPnl("short", 10, 100, 110)).toBe(-100);
  });

  it("el valor del portafolio suma efectivo, margen y resultado abierto", () => {
    expect(portfolioEquity(9000, [{ margin: 1000, unrealizedPnl: -50 }])).toBe(9950);
  });
});

const long: PositionState = {
  direction: "long",
  entryPrice: 100,
  quantity: 10,
  margin: 100,
  liquidationPrice: 90.36,
  stop: 95,
  target: 110,
};

describe("cierre automático", () => {
  it("cierra un long por stop, por objetivo o por liquidación", () => {
    expect(checkExit(long, { high: 101, low: 94 })).toEqual({ reason: "stop", price: 95 });
    expect(checkExit(long, { high: 111, low: 99 })).toEqual({ reason: "objetivo", price: 110 });
    expect(checkExit(long, { high: 101, low: 90 })).toEqual({ reason: "liquidacion", price: 90.36 });
    expect(checkExit(long, { high: 105, low: 97 })).toBeNull();
  });

  it("si en el mismo rango se tocan stop y objetivo, asume el stop", () => {
    expect(checkExit(long, { high: 111, low: 94 })?.reason).toBe("stop");
  });

  it("un stop que ya se movió se informa como stop móvil, y si el precio lo saltó se sale al mejor precio del rango", () => {
    const moved = { ...long, stop: 100.1, initialStop: 95 };
    expect(checkExit(moved, { high: 101, low: 99 })).toEqual({ reason: "stop_movil", price: 100.1 });
    expect(checkExit(moved, { high: 99.5, low: 98 })).toEqual({ reason: "stop_movil", price: 99.5 });
    expect(checkExit({ ...long, initialStop: 95 }, { high: 101, low: 94 })?.reason).toBe("stop");
  });

  it("un objetivo que se acercó se informa aparte, y si el precio ya lo pasó se sale al precio del rango", () => {
    const moved = { ...long, target: 105, initialTarget: 110 };
    expect(checkExit(moved, { high: 106, low: 101 })).toEqual({ reason: "objetivo_movil", price: 105 });
    expect(checkExit(moved, { high: 108, low: 106.5 })).toEqual({ reason: "objetivo_movil", price: 106.5 });
    expect(checkExit({ ...long, initialTarget: 110 }, { high: 111, low: 99 })).toEqual({ reason: "objetivo", price: 110 });
  });

  it("cierra un short por stop arriba y por objetivo abajo", () => {
    const short: PositionState = { ...long, direction: "short", liquidationPrice: 109.45, stop: 105, target: 90 };
    expect(checkExit(short, { high: 106, low: 100 })).toEqual({ reason: "stop", price: 105 });
    expect(checkExit(short, { high: 101, low: 89 })).toEqual({ reason: "objetivo", price: 90 });
    expect(checkExit(short, { high: 110, low: 100 })?.reason).toBe("liquidacion");
  });

  it("en una liquidación se pierde el margen completo, nunca más", () => {
    expect(closePosition(long, 90.36, "liquidacion")).toEqual({ exitPrice: 90.36, pnl: -100, fee: 0 });
    expect(closePosition(long, 50, "manual").pnl).toBe(-100);
    const target = closePosition(long, 110, "objetivo");
    expect(target.pnl).toBe(100);
    expect(target.fee).toBeCloseTo(0.55, 10);
  });
});

describe("objetivo que se acerca con el tiempo", () => {
  const steps = standardTargetSteps(720); // plazo de 30 días: escalones a los 10 y a los 20 días

  it("los escalones estándar piden la mitad a un tercio del plazo y salir sin pérdida a dos tercios", () => {
    expect(steps).toEqual([
      { afterHours: 240, fraction: 0.5 },
      { afterHours: 480, fraction: 0 },
    ]);
  });

  it("en un long baja el objetivo por escalones y nunca queda bajo la entrada más comisiones", () => {
    expect(targetAt("long", 100, 110, steps, 0)).toBe(110);
    expect(targetAt("long", 100, 110, steps, 239)).toBe(110);
    expect(targetAt("long", 100, 110, steps, 240)).toBe(105);
    expect(targetAt("long", 100, 110, steps, 500)).toBeCloseTo(100 * (1 + 2 * TAKER_FEE_RATE), 10);
  });

  it("en un short sube el objetivo hacia la entrada", () => {
    expect(targetAt("short", 100, 90, steps, 300)).toBe(95);
    expect(targetAt("short", 100, 90, steps, 480)).toBeCloseTo(100 * (1 - 2 * TAKER_FEE_RATE), 10);
  });

  it("nunca aleja el objetivo, aunque el inicial esté más cerca que las comisiones", () => {
    expect(targetAt("long", 100, 100.05, steps, 600)).toBe(100.05);
    expect(targetAt("short", 100, 99.95, steps, 600)).toBe(99.95);
  });
});

describe("costo del funding", () => {
  it("con la tasa positiva pagan los longs y cobran los shorts, sobre el tamaño de la posición", () => {
    // 1.000 US$ de posición, 0,01 % cada 8 horas (3 veces al día), 10 días: 30 cobros = 3 US$.
    expect(fundingCost("long", 1000, { avgRate: 0.0001, intervalHours: 8 }, 10)).toBeCloseTo(3, 10);
    expect(fundingCost("short", 1000, { avgRate: 0.0001, intervalHours: 8 }, 10)).toBeCloseTo(-3, 10);
    // Con la tasa negativa, al revés; y con cobros cada 4 horas, el doble de veces.
    expect(fundingCost("long", 1000, { avgRate: -0.0001, intervalHours: 4 }, 10)).toBeCloseTo(-6, 10);
  });
});

import { describe, expect, it } from "vitest";
import {
  NO_EXIT_PLAN,
  TAKER_FEE_RATE,
  backtestStats,
  evidenceLevel,
  outcomeStats,
  simulateTrades,
  yearlyBreakdown,
  type Candle,
  type Direction,
  type EntrySetup,
  type ExitPlan,
} from "../src";

const DAY = 86_400_000;
const T0 = Date.UTC(2025, 0, 1);

/** Vela diaria i con apertura, máximo, mínimo y cierre. */
function candle(i: number, open: number, high: number, low: number, close: number): Candle {
  return { openTime: T0 + i * DAY, closeTime: T0 + (i + 1) * DAY - 1, open, high, low, close, volume: 1, quoteVolume: 1000 };
}

/** Velas planas a 100 y después las que se indiquen. */
function series(...rest: Array<[number, number, number, number]>): Candle[] {
  const flat = Array.from({ length: 3 }, (_, i) => candle(i, 100, 100.5, 99.5, 100));
  return [...flat, ...rest.map(([o, h, l, c], j) => candle(3 + j, o, h, l, c))];
}

/** Señal long sólo al cierre de la vela 2, con stop 95, objetivo 110 y el plan dado. */
function rulesAt(signalIndex: number, setup: Partial<EntrySetup> = {}, maxBars = 30, direction: Direction = "long") {
  const plan: ExitPlan = setup.plan ?? NO_EXIT_PLAN;
  return {
    warmup: 1,
    maxBars,
    signal: (i: number) => (i === signalIndex ? direction : null),
    setup: () => ({ stop: setup.stop ?? 95, target: setup.target ?? 110, plan }),
  };
}

describe("toma parcial (la mitad en un precio y el resto hasta el objetivo)", () => {
  // Entra a 100 (la apertura de la vela 3): stop 95, objetivo 110 y la mitad en 105.
  const plan: ExitPlan = { ...NO_EXIT_PLAN, partial: { price: 105, fraction: 0.5 } };
  const legPct = (exit: number) => ((exit - 100) / 100) * 100 - TAKER_FEE_RATE * 100 * (1 + exit / 100);

  it("toma la mitad en el precio pedido y el resto sale en el objetivo", () => {
    const candles = series([100, 106, 99, 105.5], [105.5, 111, 104, 110]);
    const [t] = simulateTrades("BTCUSDT", candles, rulesAt(2, { plan })).trades;
    expect(t!.reason).toBe("objetivo");
    expect(t!.partial).toMatchObject({ price: 105, fraction: 0.5 });
    expect(t!.returnPct).toBeCloseTo(0.5 * legPct(105) + 0.5 * legPct(110), 10);
  });

  it("si en la misma vela toca el stop y el precio de la toma parcial, asume el stop primero", () => {
    const [t] = simulateTrades("BTCUSDT", series([100, 106, 94, 100]), rulesAt(2, { plan })).trades;
    expect(t!.reason).toBe("stop");
    expect(t!.partial).toBeUndefined();
    expect(t!.returnPct).toBeCloseTo(legPct(95), 10);
  });

  it("después de tomar la mitad, el resto no puede perder: el stop pasa a la entrada", () => {
    const candles = series([100, 106, 99, 104], [104, 104.5, 97, 98]);
    const [t] = simulateTrades("BTCUSDT", candles, rulesAt(2, { plan })).trades;
    expect(t!.reason).toBe("stop_movil");
    const breakeven = 100 * (1 + 2 * TAKER_FEE_RATE);
    expect(t!.exitPrice).toBeCloseTo(breakeven, 10);
    expect(t!.returnPct).toBeCloseTo(0.5 * legPct(105) + 0.5 * legPct(breakeven), 10);
    expect(t!.returnPct).toBeGreaterThan(0);
  });

  it("si abre más allá del precio de la toma parcial, la toma a la apertura", () => {
    const candles = series([100, 102, 99, 101], [106, 107, 105.5, 106]);
    const [t] = simulateTrades("BTCUSDT", candles, rulesAt(2, { plan }, 2)).trades;
    expect(t!.partial?.price).toBe(106);
  });

  it("no cuenta una toma parcial que queda más allá del objetivo (nunca se habría llegado a ese precio)", () => {
    const beyond: ExitPlan = { ...NO_EXIT_PLAN, partial: { price: 103, fraction: 0.5 } };
    const [t] = simulateTrades("BTCUSDT", series([100, 102.5, 99, 102]), rulesAt(2, { plan: beyond, target: 102 })).trades;
    expect(t!.reason).toBe("objetivo");
    expect(t!.partial).toBeUndefined();
    expect(t!.returnPct).toBeCloseTo(legPct(102), 10);
  });

  it("la toma parcial a 1R se calcula con la entrada real", () => {
    // Entra a 100 con stop 95: 1R es 5, así que la mitad se toma en 105.
    const atR: ExitPlan = { ...NO_EXIT_PLAN, partial: { atR: 1, fraction: 0.5 } };
    const candles = series([100, 106, 99, 105.5], [105.5, 111, 104, 110]);
    const [t] = simulateTrades("BTCUSDT", candles, rulesAt(2, { plan: atR })).trades;
    expect(t!.partial?.price).toBe(105);
  });

  it("si llega al objetivo en la misma vela, pasó antes por la toma parcial", () => {
    const [t] = simulateTrades("BTCUSDT", series([100, 111, 99.5, 110]), rulesAt(2, { plan })).trades;
    expect(t!.reason).toBe("objetivo");
    expect(t!.returnPct).toBeCloseTo(0.5 * legPct(105) + 0.5 * legPct(110), 10);
  });
});

describe("simulación de operaciones", () => {
  it("entra en la apertura de la vela siguiente a la señal y sale en el objetivo, con comisiones", () => {
    const candles = series([101, 104, 100, 103], [103, 111, 102, 109]);
    const { trades } = simulateTrades("BTCUSDT", candles, rulesAt(2));
    expect(trades).toHaveLength(1);
    const t = trades[0]!;
    expect(t.entryTime).toBe(candles[3]!.openTime);
    expect(t.entryPrice).toBe(101);
    expect(t.reason).toBe("objetivo");
    expect(t.exitPrice).toBe(110);
    const fees = TAKER_FEE_RATE * 100 * (1 + 110 / 101);
    expect(t.returnPct).toBeCloseTo((9 / 101) * 100 - fees, 10);
    expect(t.rMultiple).toBeCloseTo(t.returnPct / ((6 / 101) * 100), 10);
    expect(t.bars).toBe(2);
  });

  it("si en la misma vela se tocan el stop y el objetivo, asume el stop", () => {
    const { trades } = simulateTrades("BTCUSDT", series([100, 111, 94, 105]), rulesAt(2));
    expect(trades[0]!.reason).toBe("stop");
    expect(trades[0]!.exitPrice).toBe(95);
  });

  it("si el precio abre más allá del stop, sale a la apertura y no al stop", () => {
    const { trades } = simulateTrades("BTCUSDT", series([100, 102, 99, 101], [92, 96, 90, 95]), rulesAt(2));
    expect(trades[0]!.reason).toBe("stop");
    expect(trades[0]!.exitPrice).toBe(92);
  });

  it("mueve el stop a la entrada después de ganar 1R, recién desde la vela siguiente", () => {
    const plan: ExitPlan = { ...NO_EXIT_PLAN, breakevenAfter: 5 };
    const { trades } = simulateTrades("BTCUSDT", series([100, 106, 99, 104], [104, 105, 98, 99]), rulesAt(2, { plan }));
    const t = trades[0]!;
    expect(t.reason).toBe("stop_movil");
    // El stop quedó en la entrada más las comisiones: no gana ni pierde por el movimiento.
    expect(t.exitPrice).toBeCloseTo(100 * (1 + 2 * TAKER_FEE_RATE), 10);
  });

  it("el stop móvil sigue al mejor precio y nunca retrocede", () => {
    const plan: ExitPlan = { ...NO_EXIT_PLAN, trailDistance: 3, trailAfter: 0 };
    const candles = series([100, 104, 99, 103], [103, 108, 102, 107], [107, 107.5, 104.5, 105]);
    const { trades } = simulateTrades("BTCUSDT", candles, rulesAt(2, { plan, target: 200 }));
    const t = trades[0]!;
    expect(t.reason).toBe("stop_movil");
    expect(t.exitPrice).toBe(105); // 108 − 3
    expect(t.returnPct).toBeGreaterThan(4);
  });

  it("el objetivo se acerca con el tiempo: desde el escalón alcanza con la mitad del camino", () => {
    const plan: ExitPlan = { ...NO_EXIT_PLAN, targetSteps: [{ afterHours: 48, fraction: 0.5 }] };
    // Entra a 100 en la vela 3; el escalón rige desde la apertura de la vela 5 (48 horas después).
    const candles = series([100, 104, 99, 103], [103, 106, 101, 104], [104, 106, 103, 105]);
    const t = simulateTrades("BTCUSDT", candles, rulesAt(2, { plan }), {}).trades[0]!;
    expect(t.reason).toBe("objetivo_movil");
    expect(t.exitPrice).toBe(105);
    expect(t.target).toBe(110); // se informa el objetivo inicial
    expect(t.bars).toBe(3);
  });

  it("si el objetivo nuevo quedó por debajo del precio, sale a la apertura", () => {
    const plan: ExitPlan = { ...NO_EXIT_PLAN, targetSteps: [{ afterHours: 24, fraction: 0 }] };
    const candles = series([100, 104, 99, 103], [103, 104, 102, 103.5]);
    const t = simulateTrades("BTCUSDT", candles, rulesAt(2, { plan })).trades[0]!;
    expect(t.reason).toBe("objetivo_movil");
    expect(t.exitPrice).toBe(103);
    expect(t.exitTime).toBe(candles[4]!.openTime);
  });

  it("en un short el objetivo sube hacia la entrada y cierra como objetivo acercado", () => {
    const plan: ExitPlan = { ...NO_EXIT_PLAN, targetSteps: [{ afterHours: 48, fraction: 0.5 }] };
    // Short a 100 con stop 105 y objetivo 90: desde la vela 5 alcanza con bajar a 95.
    const candles = series([100, 101, 97, 98], [98, 99, 96, 97], [97, 98, 94.5, 95.5]);
    const t = simulateTrades("BTCUSDT", candles, rulesAt(2, { stop: 105, target: 90, plan }, 30, "short")).trades[0]!;
    expect(t.direction).toBe("short");
    expect(t.reason).toBe("objetivo_movil");
    expect(t.exitPrice).toBe(95);
    expect(t.returnPct).toBeGreaterThan(4);
  });

  it("sin escalones, el objetivo no cambia aunque pase el tiempo", () => {
    const candles = series([100, 104, 99, 103], [103, 106, 101, 104], [104, 106, 103, 105]);
    const { trades, open } = simulateTrades("BTCUSDT", candles, rulesAt(2));
    expect(trades).toHaveLength(0);
    expect(open?.target).toBe(110);
  });

  it("cierra por tiempo al final de la última vela permitida", () => {
    const { trades } = simulateTrades("BTCUSDT", series([100, 101, 99, 100.5], [100.5, 102, 99, 101]), rulesAt(2, {}, 2));
    expect(trades[0]!.reason).toBe("tiempo");
    expect(trades[0]!.exitPrice).toBe(101);
    expect(trades[0]!.bars).toBe(2);
  });

  it("cobra el funding: un long paga las tasas positivas mientras está abierto", () => {
    const candles = series([100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110]);
    const funding = [
      { time: candles[3]!.openTime + 8 * 3_600_000, rate: 0.001 },
      { time: candles[4]!.openTime + 8 * 3_600_000, rate: 0.001 },
      { time: candles[9]?.openTime ?? T0 + 99 * DAY, rate: 0.5 },
    ];
    const long = simulateTrades("BTCUSDT", candles, rulesAt(2), { funding }).trades[0]!;
    expect(long.fundingPct).toBeCloseTo(-0.2, 10);
    const short = simulateTrades("BTCUSDT", candles, rulesAt(2, { stop: 120, target: 50 }, 3, "short"), { funding }).trades[0]!;
    expect(short.fundingPct).toBeGreaterThan(0);
  });

  it("una operación a la vez, y la vela de salida puede dar la señal siguiente", () => {
    const candles = series([100, 111, 99, 110], [110, 112, 108, 111], [111, 125, 110, 121]);
    const rules = {
      warmup: 1,
      maxBars: 30,
      // Señal en las velas 2, 3 y 4. La primera operación sale en la vela 3, que también da
      // señal; la de la vela 4 se ignora porque la segunda operación sigue abierta.
      signal: (i: number): Direction | null => (i >= 2 && i <= 4 ? "long" : null),
      setup: (_i: number, _d: Direction, entry: number) => ({ stop: entry - 5, target: entry + 10, plan: NO_EXIT_PLAN }),
    };
    const { trades, open } = simulateTrades("BTCUSDT", candles, rules);
    expect(trades.map((t) => t.entryTime)).toEqual([candles[3]!.openTime, candles[4]!.openTime]);
    expect(trades.map((t) => t.reason)).toEqual(["objetivo", "objetivo"]);
    expect(open).toBeNull();
  });

  it("informa la operación que sigue abierta en la última vela", () => {
    const candles = series([100, 102, 99, 101], [101, 103, 100, 102]);
    const { trades, open } = simulateTrades("BTCUSDT", candles, rulesAt(2));
    expect(trades).toHaveLength(0);
    expect(open).toMatchObject({ direction: "long", entryPrice: 100, initialStop: 95, stop: 95, target: 110, bars: 2 });
    expect(open!.unrealizedPct).toBeCloseTo(2, 10);
  });

  it("informa la señal de la última vela para operar hoy", () => {
    const candles = series([100, 101, 99, 100]);
    const { lastSignal, trades } = simulateTrades("BTCUSDT", candles, rulesAt(3));
    expect(lastSignal).toBe("long");
    expect(trades).toHaveLength(0);
  });
});

describe("resultados de una prueba", () => {
  it("agrupa por año y resume las operaciones", () => {
    const candles = series([100, 111, 99, 110], [110, 111, 104, 105]);
    const { trades } = simulateTrades("BTCUSDT", candles, rulesAt(2));
    const years = yearlyBreakdown(trades);
    expect(years).toEqual([{ year: 2025, trades: 1, winRatePct: 100, avgPct: trades[0]!.returnPct, totalPct: trades[0]!.returnPct }]);
    expect(backtestStats(trades).byReason).toEqual({ objetivo: 1 });
  });

  it("clasifica la evidencia según cantidad, resultado y el último año", () => {
    const make = (values: number[]) => outcomeStats(values.map((value) => ({ value })));
    const good = make([...Array(10).fill(3), ...Array(8).fill(-2)]);
    const empty = make([]);
    expect(evidenceLevel(make([5, 5]), empty)).toBe("insuficiente");
    expect(evidenceLevel(make([...Array(10).fill(1), ...Array(10).fill(-2)]), empty)).toBe("negativa");
    expect(evidenceLevel(good, empty)).toBe("solida");
    expect(evidenceLevel(good, make([-1, -1, -1, -1, -1, 1]))).toBe("debil");
    expect(evidenceLevel(make([...Array(10).fill(2.2), ...Array(10).fill(-2)]), empty)).toBe("debil");
  });
});

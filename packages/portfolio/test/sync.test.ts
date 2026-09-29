import { describe, expect, it } from "vitest";
import { BinanceError, candleStep, describeWait, levelsProblem, parseExitPlan, rangeStart } from "../src";
import { usablePartial } from "../src/sync";
import { PAGE_SIZE, allRows } from "../src/sync";

describe("lectura de a páginas", () => {
  /** Una tabla de `total` filas detrás de una API que devuelve como máximo `cap` por pedido. */
  const table = (total: number, cap = 1000) => {
    const calls: Array<[number, number]> = [];
    const page = async (from: number, to: number) => {
      calls.push([from, to]);
      const end = Math.min(to + 1, from + cap, total);
      return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null };
    };
    return { page, calls };
  };

  it("junta todas las filas aunque sean más que el tope de la API", async () => {
    const { page, calls } = table(2 * PAGE_SIZE + 234);
    const rows = await allRows(page, "leer");
    expect(rows).toHaveLength(2 * PAGE_SIZE + 234);
    expect(new Set(rows).size).toBe(rows.length);
    expect(calls).toHaveLength(3);
  });

  it("con una página justa pide una más para confirmar que no quedan", async () => {
    const { page, calls } = table(PAGE_SIZE);
    expect(await allRows(page, "leer")).toHaveLength(PAGE_SIZE);
    expect(calls).toHaveLength(2);
  });

  it("un error de la base se avisa, no se toma como que no hay filas", async () => {
    const failing = async () => ({ data: null, error: { message: "sin conexión", code: "08006" } });
    await expect(allRows(failing, "leer las posiciones")).rejects.toThrow(/No se pudo leer las posiciones: sin conexión/);
  });
});

describe("plazo de una orden en palabras", () => {
  it("usa minutos, horas o días según el largo", () => {
    expect(describeWait(90 * 1000)).toBe("2 minutos");
    expect(describeWait(20 * 1000)).toBe("1 minuto");
    expect(describeWait(90 * 60_000)).toBe("90 minutos");
    expect(describeWait(60 * 60_000)).toBe("1 hora");
    expect(describeWait(6 * 3_600_000)).toBe("6 horas");
    expect(describeWait(48 * 3_600_000)).toBe("48 horas");
    expect(describeWait(7 * 86_400_000)).toBe("7 días");
  });
});

describe("plan de salida guardado en una orden", () => {
  it("lee un plan válido", () => {
    expect(parseExitPlan({ breakevenAfter: 5, trailDistance: 3, trailAfter: 0, maxHoldHours: 240 })).toEqual({
      breakevenAfter: 5,
      trailDistance: 3,
      trailAfter: 0,
      maxHoldHours: 240,
      targetSteps: null,
      partial: null,
    });
  });

  it("acepta números escritos como texto (así los devuelve a veces la base)", () => {
    expect(parseExitPlan({ breakevenAfter: "2.5", trailDistance: null, trailAfter: null, maxHoldHours: "48" })).toEqual({
      breakevenAfter: 2.5,
      trailDistance: null,
      trailAfter: null,
      maxHoldHours: 48,
      targetSteps: null,
      partial: null,
    });
  });

  it("descarta valores raros: negativos, cero, texto o un plan vacío", () => {
    expect(parseExitPlan(null)).toBeNull();
    expect(parseExitPlan("plan")).toBeNull();
    expect(parseExitPlan({})).toBeNull();
    expect(parseExitPlan({ breakevenAfter: -3, trailDistance: 0, maxHoldHours: "mucho" })).toBeNull();
    expect(parseExitPlan({ trailDistance: 2, trailAfter: -1 })).toEqual({
      breakevenAfter: null,
      trailDistance: 2,
      trailAfter: null,
      maxHoldHours: null,
      targetSteps: null,
      partial: null,
    });
  });

  it("lee los escalones del objetivo que se acerca: descarta los raros y los ordena por hora", () => {
    const plan = parseExitPlan({
      maxHoldHours: 720,
      targetSteps: [{ afterHours: 480, fraction: 0 }, { afterHours: "240", fraction: "0.5" }, { afterHours: -1, fraction: 0.5 }, { afterHours: 10, fraction: 1 }, "raro"],
    });
    expect(plan?.targetSteps).toEqual([
      { afterHours: 240, fraction: 0.5 },
      { afterHours: 480, fraction: 0 },
    ]);
    expect(parseExitPlan({ targetSteps: [] })).toBeNull();
    expect(parseExitPlan({ targetSteps: [{ afterHours: 24, fraction: 0.25 }] })?.targetSteps).toEqual([{ afterHours: 24, fraction: 0.25 }]);
  });
});

describe("stop y objetivo a cada lado de la entrada", () => {
  it("acepta un long con el stop abajo y el objetivo arriba (y un short al revés)", () => {
    expect(levelsProblem("long", 100, 95, 110)).toBeNull();
    expect(levelsProblem("short", 100, 105, 90)).toBeNull();
    expect(levelsProblem("long", 100, null, null)).toBeNull();
  });

  it("rechaza un stop o un objetivo que el precio ya pasó (o una orden armada para hacer trampa)", () => {
    expect(levelsProblem("long", 100, 1e9, 2e9)).toMatch(/stop/);
    expect(levelsProblem("long", 100, 95, 99)).toMatch(/objetivo/);
    expect(levelsProblem("short", 100, 99, 90)).toMatch(/stop/);
    expect(levelsProblem("short", 100, 105, 101)).toMatch(/objetivo/);
  });
});

describe("errores de Binance", () => {
  it("un pedido mal hecho (4xx) no se arregla reintentando; un corte o un límite de velocidad sí", () => {
    expect(new BinanceError(400, "/x").permanent).toBe(true);
    expect(new BinanceError(404, "/x").permanent).toBe(true);
    expect(new BinanceError(429, "/x").permanent).toBe(false);
    expect(new BinanceError(503, "/x").permanent).toBe(false);
  });
});

describe("desde qué vela mirar el precio", () => {
  const MINUTE = 60_000;
  const at = (h: number, m: number, sec = 0) => Date.UTC(2026, 8, 29, h, m, sec);

  it("incluye el resto del minuto de la última revisión (una mecha justo después de revisar cuenta)", () => {
    const { step } = candleStep(10 * MINUTE);
    expect(step).toBe(MINUTE);
    // Revisó a las 10:35:20: se mira desde la vela de las 10:35, no desde la de las 10:36.
    expect(rangeStart(at(10, 35, 20), step)).toBe(at(10, 35));
  });

  it("nunca mira precios de antes de crear la orden o la alerta", () => {
    const { step } = candleStep(10 * MINUTE);
    // Creada a las 10:35:20 y revisada en ese mismo minuto: la vela de las 10:35 empezó antes de crearla.
    expect(rangeStart(at(10, 35, 40), step, at(10, 35, 20))).toBe(at(10, 36));
    // Creada antes: se mira desde la vela de la última revisión.
    expect(rangeStart(at(10, 40, 5), step, at(10, 35, 20))).toBe(at(10, 40));
  });

  it("usa velas de una hora o de un día si el lapso es largo, con margen bajo las 1000 velas", () => {
    expect(candleStep(990 * MINUTE).interval).toBe("1m");
    expect(candleStep(1000 * MINUTE).interval).toBe("1h");
    expect(candleStep(3 * 24 * 60 * MINUTE).interval).toBe("1h");
    expect(candleStep(60 * 24 * 60 * MINUTE).interval).toBe("1d");
  });
});

describe("toma parcial guardada en el plan", () => {
  it("lee la parte y el precio, y descarta valores raros", () => {
    expect(parseExitPlan({ partial: { price: 126.5, fraction: 0.5 } })?.partial).toEqual({ price: 126.5, atR: null, fraction: 0.5 });
    expect(parseExitPlan({ partial: { price: "126.5", fraction: "0.5" } })?.partial).toEqual({ price: 126.5, atR: null, fraction: 0.5 });
    // A 1R: el precio se calcula con la entrada real.
    expect(parseExitPlan({ partial: { atR: 1, fraction: 0.5 } })?.partial).toEqual({ price: null, atR: 1, fraction: 0.5 });
    expect(parseExitPlan({ partial: { atR: 50, fraction: 0.5 } })).toBeNull();
    // Sólo la toma parcial alcanza para que haya plan.
    expect(parseExitPlan({ partial: { price: 126.5, fraction: 0.5 } })).not.toBeNull();
    expect(parseExitPlan({ partial: { price: 126.5, fraction: 1 } })).toBeNull();
    expect(parseExitPlan({ partial: { price: -1, fraction: 0.5 } })).toBeNull();
    expect(parseExitPlan({ partial: "mitad" })).toBeNull();
  });

  it("sólo sirve entre la entrada y el objetivo, del lado de la ganancia", () => {
    const long = { direction: "long" as const, entryPrice: 100, target: 110 };
    expect(usablePartial(long, { price: 105, fraction: 0.5 })).toBe(true);
    expect(usablePartial(long, { price: 99, fraction: 0.5 })).toBe(false);
    expect(usablePartial(long, { price: 112, fraction: 0.5 })).toBe(false);
    const short = { direction: "short" as const, entryPrice: 100, target: 90 };
    expect(usablePartial(short, { price: 95, fraction: 0.5 })).toBe(true);
    expect(usablePartial(short, { price: 101, fraction: 0.5 })).toBe(false);
    expect(usablePartial({ ...long, target: null }, { price: 105, fraction: 0.5 })).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { alertDirection, alertReached, parseAlertArgs, pickAlertPrice, priceReadings } from "../src";

describe("alertas de precio", () => {
  it("guarda hacia dónde tiene que ir el precio y avisa al tocarlo o pasarlo", () => {
    expect(alertDirection(125, 119)).toBe("sube");
    expect(alertDirection(110, 119)).toBe("baja");
    expect(alertReached("sube", 125, 124.9)).toBe(false);
    expect(alertReached("sube", 125, 125)).toBe(true);
    expect(alertReached("baja", 110, 109.5)).toBe(true);
    // Con el rango desde la última revisión, una mecha que tocó y volvió también cuenta.
    expect(alertReached("sube", 125, { high: 125.4, low: 118 })).toBe(true);
    expect(alertReached("baja", 110, { high: 125, low: 111 })).toBe(false);
  });

  it("lee precios escritos a mano, con coma o con puntos de miles", () => {
    expect(priceReadings("125")).toEqual([125]);
    expect(priceReadings("125,5")).toEqual([125.5]);
    expect(priceReadings("84.000,5")).toEqual([84000.5]);
    expect(priceReadings("0.1234")).toEqual([0.1234]);
    expect(priceReadings("1.234.567")).toEqual([1234567]);
    // Ambiguo: puede ser 1,55 o 1.550.
    expect(priceReadings("1.550")).toEqual([1550, 1.55]);
    expect(priceReadings("125$")).toEqual([125]);
    expect(priceReadings("abc")).toEqual([]);
    expect(priceReadings("0")).toEqual([]);
  });

  it("elige la lectura más cercana al precio de ahora y descarta errores de tipeo", () => {
    expect(pickAlertPrice(priceReadings("1.550"), 1.5)).toBe(1.55);
    expect(pickAlertPrice(priceReadings("84.000"), 83_200)).toBe(84_000);
    expect(pickAlertPrice(priceReadings("840000"), 83_200)).toBeNull();
    expect(pickAlertPrice([], 83_200)).toBeNull();
  });

  it("lee el comando: moneda, precio y una nota opcional", () => {
    expect(parseAlertArgs("sol 125,5 comprar si llega")).toEqual({ symbol: "SOLUSDT", readings: [125.5], note: "comprar si llega" });
    expect(parseAlertArgs("BTCUSDT 84.000")).toEqual({ symbol: "BTCUSDT", readings: [84000, 84], note: null });
    expect(parseAlertArgs("")).toHaveProperty("error");
    expect(parseAlertArgs("SOL")).toHaveProperty("error");
  });
});

import { describe, expect, it } from "vitest";
import {
  atr,
  bollinger,
  ema,
  lastValue,
  macd,
  pctChange,
  rsi,
  sma,
  technicalSnapshot,
  type Candle,
} from "../src";

function candle(close: number, i: number, range = 2): Candle {
  return {
    openTime: i * 86_400_000,
    open: close,
    high: close + range / 2,
    low: close - range / 2,
    close,
    volume: 10,
    quoteVolume: close * 10,
    closeTime: (i + 1) * 86_400_000 - 1,
  };
}

const oneToTen = Array.from({ length: 10 }, (_, i) => i + 1);

describe("medias móviles", () => {
  it("sma promedia la ventana", () => {
    expect(sma(oneToTen, 3).slice(2, 4)).toEqual([2, 3]);
    expect(Number.isNaN(sma(oneToTen, 3)[1]!)).toBe(true);
  });

  it("ema de una serie lineal va un paso atrás", () => {
    const values = ema(oneToTen, 3);
    expect(values[2]).toBe(2);
    expect(values[9]).toBeCloseTo(9, 10);
  });
});

describe("rsi", () => {
  it("es 100 si sólo sube y 0 si sólo baja", () => {
    expect(lastValue(rsi(Array.from({ length: 30 }, (_, i) => 100 + i)))).toBe(100);
    expect(lastValue(rsi(Array.from({ length: 30 }, (_, i) => 100 - i)))).toBe(0);
  });

  it("oscila alrededor de 50 cuando las subidas y bajadas se compensan", () => {
    const zigzag = Array.from({ length: 41 }, (_, i) => (i % 2 === 0 ? 100 : 101));
    const values = rsi(zigzag);
    expect(values[14]).toBe(50);
    expect(lastValue(values)).toBeGreaterThan(40);
    expect(lastValue(values)).toBeLessThan(60);
  });
});

describe("atr", () => {
  it("coincide con el rango cuando no hay saltos entre velas", () => {
    const candles = Array.from({ length: 30 }, (_, i) => candle(100, i, 2));
    expect(lastValue(atr(candles))).toBeCloseTo(2, 10);
  });
});

describe("macd y bollinger", () => {
  it("macd es cero en una serie constante", () => {
    const m = macd(new Array(60).fill(50));
    expect(lastValue(m.macd)).toBe(0);
    expect(lastValue(m.histogram)).toBe(0);
  });

  it("las bandas se juntan cuando el precio no se mueve", () => {
    const bb = bollinger(new Array(25).fill(10));
    expect(lastValue(bb.upper)).toBe(10);
    expect(lastValue(bb.lower)).toBe(10);
  });
});

describe("pctChange", () => {
  it("calcula la variación desde hace n velas", () => {
    expect(pctChange([100, 110, 121], 2)).toBeCloseTo(21, 10);
    expect(Number.isNaN(pctChange([100], 1))).toBe(true);
  });
});

describe("technicalSnapshot", () => {
  it("detecta una tendencia alcista", () => {
    const candles = Array.from({ length: 120 }, (_, i) => candle(100 + i, i));
    const snap = technicalSnapshot(candles);
    expect(snap.trend).toBe("alcista");
    expect(snap.price).toBe(219);
    expect(snap.rsi14).toBe(100);
    expect(snap.ema200).toBeNull();
    expect(snap.atrPct).toBeGreaterThan(0);
  });

  it("detecta una tendencia bajista", () => {
    const candles = Array.from({ length: 120 }, (_, i) => candle(300 - i, i));
    expect(technicalSnapshot(candles).trend).toBe("bajista");
  });

  it("exige un mínimo de velas", () => {
    const candles = Array.from({ length: 10 }, (_, i) => candle(100, i));
    expect(() => technicalSnapshot(candles)).toThrow(RangeError);
  });
});

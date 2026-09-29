import { describe, expect, it } from "vitest";
import { MIN_PATTERN_OCCURRENCES, atr, candlePatternsAt, flagAt, patternVerdict, patternsAt, recentPatterns, studentTCdf, studyPatterns, type Candle } from "../src";

const DAY = 86_400_000;

/** Velas a partir de [apertura, máximo, mínimo, cierre]. */
function candles(rows: ReadonlyArray<[number, number, number, number]>): Candle[] {
  return rows.map(([open, high, low, close], i) => ({ openTime: i * DAY, closeTime: (i + 1) * DAY - 1, open, high, low, close, volume: 1, quoteVolume: 1 }));
}

/** Una caída de 6 días (de 110 a ~98) para darle contexto a los patrones alcistas. */
const decline: Array<[number, number, number, number]> = [
  [110, 111, 108, 108],
  [108, 109, 106, 106],
  [106, 107, 104, 104],
  [104, 105, 102, 102],
  [102, 103, 100, 100],
  [100, 101, 98, 98],
];
const rise: Array<[number, number, number, number]> = decline.map(([o, h, l, c]) => [200 - o, 200 - l, 200 - h, 200 - c]);

describe("patrones de velas", () => {
  it("encuentra un martillo después de una caída (y no sin la caída)", () => {
    // Cuerpo chico arriba (98 → 98,6) y una mecha larga abajo (hasta 94).
    const series = candles([...decline, [98, 98.8, 94, 98.6]]);
    expect(candlePatternsAt(series, 6, 3)).toEqual([{ id: "martillo", direction: "long" }]);
    const flat = candles([...decline.map(([, , , c]) => [98, 99, 97, 98] as [number, number, number, number]), [98, 98.8, 94, 98.6]]);
    expect(candlePatternsAt(flat, 6, 3).map((h) => h.id)).not.toContain("martillo");
  });

  it("encuentra la estrella fugaz y la envolvente bajista después de una subida", () => {
    expect(candlePatternsAt(candles([...rise, [102, 106, 101.8, 101.4]]), 6, 3).map((h) => h.id)).toContain("estrella_fugaz");
    // Una verde y después una roja más grande que cierra bajo la apertura de la verde.
    const engulf = candles([...rise, [102, 104, 101.5, 103.5], [103.5, 104, 100, 100.5]]);
    expect(candlePatternsAt(engulf, 7, 3)).toContainEqual({ id: "envolvente_bajista", direction: "short" });
    // En cripto la vela abre casi donde cerró la anterior, no exacto: unos centavos no la descartan.
    const nearly = candles([...rise, [102, 104, 101.5, 103.5], [103.42, 104, 100, 100.5]]);
    expect(candlePatternsAt(nearly, 7, 3)).toContainEqual({ id: "envolvente_bajista", direction: "short" });
    const farBelow = candles([...rise, [102, 104, 101.5, 103.5], [102.5, 103, 100, 100.5]]);
    expect(candlePatternsAt(farBelow, 7, 3).map((h) => h.id)).not.toContain("envolvente_bajista");
  });

  it("encuentra la estrella de la mañana y los tres soldados", () => {
    const morning = candles([...decline, [98, 98.5, 93.5, 94], [94, 94.8, 93, 94.3], [94.3, 97.8, 94, 97.5]]);
    expect(candlePatternsAt(morning, 8, 3).map((h) => h.id)).toContain("estrella_manana");
    const soldiers = candles([...decline, [98, 100.2, 97.8, 100], [100, 102.3, 99.8, 102], [102, 104.2, 101.8, 104]]);
    expect(candlePatternsAt(soldiers, 8, 3)).toContainEqual({ id: "tres_soldados", direction: "long" });
  });

  it("encuentra una bandera alcista: mástil, pausa estrecha y ruptura", () => {
    // Base plana, mástil de 100 a 120 en 5 velas, pausa entre 116 y 119,5, y hoy cierra en 121.
    const rows: Array<[number, number, number, number]> = [
      ...Array.from({ length: 20 }, () => [100, 101, 99, 100] as [number, number, number, number]),
      [100, 104, 99.5, 103.5],
      [103.5, 108, 103, 107.5],
      [107.5, 112, 107, 111.5],
      [111.5, 116, 111, 115.5],
      [115.5, 120, 115, 119.5],
      [119.5, 119.5, 117, 118],
      [118, 118.5, 116, 117],
      [117, 118, 116.5, 117.5],
      [117.5, 121.5, 117.2, 121],
    ];
    const series = candles(rows);
    const atrs = atr(series, 14);
    const flag = flagAt(series, atrs, series.length - 1)!;
    expect(flag).not.toBeNull();
    expect(flag.direction).toBe("long");
    expect(flag.poleHeight).toBeGreaterThan(15);
    expect(flag.flagHigh).toBe(119.5);
    // Un día antes (todavía en la pausa) no hay ruptura.
    expect(flagAt(series, atrs, series.length - 2)).toBeNull();
    // No mira el futuro: con o sin las velas siguientes, lo mismo.
    const withMore = candles([...rows, [121, 125, 120, 124]]);
    expect(flagAt(withMore, atr(withMore, 14), series.length - 1)).toEqual(flag);
  });

  it("la pausa empieza en el techo del mástil: un retroceso grande no se esconde dentro del mástil", () => {
    // Sube de 99,5 a 121, baja hasta 100,5 (más de 90 % de la subida), rebota a 114,5, hace una pausa entre 111 y 114,8 y
    // cierra en 117,5. La subida a 121 no es el mástil (devolvió casi todo); el mástil es el rebote de 100,5 a 114,5.
    const rows: Array<[number, number, number, number]> = [
      ...Array.from({ length: 15 }, () => [100, 101, 99, 100] as [number, number, number, number]),
      [100, 106, 99.5, 105.5],
      [105.5, 112, 105, 111.5],
      [111.5, 117, 111, 116.5],
      [116.5, 121, 116, 120],
      [120, 120.5, 112, 113],
      [113, 114, 104, 105],
      [105, 106, 100.5, 101.5],
      [101.5, 110, 101, 109.5],
      [109.5, 114.5, 109, 113.5],
      [113.5, 114.8, 111, 112],
      [112, 114.5, 111.5, 113],
      [113, 114, 111.2, 112.5],
      [112.5, 118, 112.3, 117.5],
    ];
    const series = candles(rows);
    const flag = flagAt(series, atr(series, 14), series.length - 1)!;
    expect(flag).toMatchObject({ direction: "long", poleStart: 100.5, poleEnd: 114.5, poleHeight: 14, flagFrom: 24 });
    // Sin el rebote (la pausa justo después de la caída), no hay bandera.
    const noBounce = candles([...rows.slice(0, 22), [101.5, 104, 101, 103], [103, 104.5, 102, 104], [104, 104.2, 102.5, 103.5], [103.5, 106, 103, 105.8]]);
    expect(flagAt(noBounce, atr(noBounce, 14), noBounce.length - 1)).toBeNull();
  });

  it("no mira el futuro: los patrones de una vela son los mismos con o sin las siguientes", () => {
    let price = 100;
    let state = 3;
    const next = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    const rows: Array<[number, number, number, number]> = Array.from({ length: 300 }, () => {
      const open = price;
      const close = open * (1 + (next() - 0.5) * 0.08);
      const high = Math.max(open, close) * (1 + next() * 0.03);
      const low = Math.min(open, close) * (1 - next() * 0.03);
      price = close;
      return [open, high, low, close];
    });
    const full = candles(rows);
    const fullAtr = atr(full, 14);
    let seen = 0;
    for (let i = 20; i < full.length; i += 7) {
      const part = full.slice(0, i + 1);
      const partAtr = atr(part, 14);
      expect(candlePatternsAt(part, i, partAtr[i]!)).toEqual(candlePatternsAt(full, i, fullAtr[i]!));
      expect(flagAt(part, partAtr, i)).toEqual(flagAt(full, fullAtr, i));
      seen += candlePatternsAt(full, i, fullAtr[i]!).length;
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("¿funcionan los patrones?", () => {
  let price = 100;
  let state = 11;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const coins = [0, 1, 2].map(() =>
    candles(
      Array.from({ length: 600 }, () => {
        const open = price;
        const close = open * (1 + (next() - 0.5) * 0.08);
        const high = Math.max(open, close) * (1 + next() * 0.03);
        const low = Math.min(open, close) * (1 - next() * 0.03);
        price = close;
        return [open, high, low, close] as [number, number, number, number];
      }),
    ),
  );
  const study = studyPatterns(coins.map((c) => ({ candles: c })));

  it("mide cada patrón contra días al azar, a 1, 3, 5 y 10 días", () => {
    expect(study.coins).toBe(3);
    expect(study.days).toBe(3 * (600 - 30 - 10));
    expect(study.stats.map((s) => s.id)).toEqual(expect.arrayContaining(["bandera_alcista", "bandera_bajista", "doji"]));
    const common = study.stats.filter((s) => s.occurrences >= MIN_PATTERN_OCCURRENCES);
    expect(common.length).toBeGreaterThan(0);
    for (const s of common) {
      expect(s.horizons.map((h) => h.days)).toEqual([1, 3, 5, 10]);
      for (const h of s.horizons) {
        expect(h.beatsRandomPct).not.toBeNull();
        expect(h.hitRatePct).toBeGreaterThanOrEqual(0);
        expect(h.hitRatePct).toBeLessThanOrEqual(100);
      }
      // Las dos mitades suman todas las veces.
      expect(s.halves[0]!.occurrences + s.halves[1]!.occurrences).toBe(s.occurrences);
      expect(s.verdict).not.toBe("pocos");
    }
    // Con precios al azar, ningún patrón debería ganarle al azar en las dos mitades.
    expect(study.stats.filter((s) => s.verdict === "le_gana").length).toBeLessThanOrEqual(1);
  });

  it("la bandera alcista y la bajista se miden por separado, y el doji en sus dos direcciones", () => {
    const up = study.stats.find((s) => s.id === "bandera_alcista")!;
    const down = study.stats.find((s) => s.id === "bandera_bajista")!;
    expect(up.occurrences + down.occurrences).toBeGreaterThan(0);
    expect(up.byDirection).toBeUndefined();
    const doji = study.stats.find((s) => s.id === "doji")!;
    expect(doji.byDirection?.map((d) => d.direction)).toEqual(["long", "short"]);
    expect(doji.byDirection!.reduce((sum, d) => sum + d.occurrences, 0)).toBe(doji.occurrences);
  });

  it("usa la t de Student (con muchos datos, la campana normal)", () => {
    expect(studentTCdf(0, 10)).toBeCloseTo(0.5, 10);
    expect(studentTCdf(2.228, 10)).toBeCloseTo(0.975, 3);
    expect(studentTCdf(1.697, 30)).toBeCloseTo(0.95, 3);
    expect(studentTCdf(12.706, 1)).toBeCloseTo(0.975, 3);
    expect(studentTCdf(-1.96, 1_000_000)).toBeCloseTo(0.025, 3);
    expect(studentTCdf(Number.POSITIVE_INFINITY, 5)).toBe(1);
  });

  it("las veces de un mismo tramo de tiempo cuentan juntas: tres monedas iguales no dan más confianza que una", () => {
    let price = 100;
    let state = 5;
    const next = () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
    const one = candles(
      Array.from({ length: 2500 }, () => {
        const open = price;
        const close = open * (1 + (next() - 0.5) * 0.08);
        const high = Math.max(open, close) * (1 + next() * 0.03);
        const low = Math.min(open, close) * (1 - next() * 0.03);
        price = close;
        return [open, high, low, close] as [number, number, number, number];
      }),
    );
    const single = studyPatterns([{ candles: one }]).stats.find((s) => s.id === "doji")!;
    const triple = studyPatterns([{ candles: one }, { candles: one }, { candles: one }]).stats.find((s) => s.id === "doji")!;
    const main = (s: typeof single) => s.horizons.find((h) => h.days === 5)!;
    expect(main(single).beatsRandomPct).not.toBeNull();
    expect(triple.occurrences).toBe(3 * single.occurrences);
    expect(main(triple).periods).toBe(main(single).periods);
    expect(main(triple).beatsRandomPct).toBeCloseTo(main(single).beatsRandomPct!, 6);
  });

  it("no depende de una semilla ni del orden de las monedas", () => {
    const reversed = studyPatterns([...coins].reverse().map((c) => ({ candles: c })));
    const byId = (s: typeof study) => Object.fromEntries(s.stats.map((x) => [x.id, x.horizons.map((h) => h.beatsRandomPct)]));
    const a = byId(study);
    const b = byId(reversed);
    for (const id of Object.keys(a)) {
      a[id]!.forEach((value, k) => (value === null ? expect(b[id]![k]).toBeNull() : expect(b[id]![k]).toBeCloseTo(value, 8)));
    }
  });

  it("parte el historial por la fecha que deja la mitad de los días a cada lado", () => {
    expect(study.splitTime).toBeGreaterThan(study.from);
    expect(study.splitTime).toBeLessThan(study.to);
  });

  it("sólo le gana al azar si se sostiene en las dos mitades", () => {
    const stat = (beats: number | null, occurrences = 100) => ({ days: 5, occurrences, hitRatePct: 50, avgPct: 0, baseHitRatePct: 50, baseAvgPct: 0, beatsRandomPct: beats });
    expect(patternVerdict(stat(97), [stat(90, 50), stat(80, 50)])).toBe("le_gana");
    // Gana en el total, pero no en las dos mitades: puede ser una casualidad de una época.
    expect(patternVerdict(stat(97), [stat(90, 50), stat(60, 50)])).toBe("inconstante");
    expect(patternVerdict(stat(97), [stat(90, 50), stat(null, 10)])).toBe("inconstante");
    expect(patternVerdict(stat(3), [stat(10, 50), stat(20, 50)])).toBe("peor");
    expect(patternVerdict(stat(3), [stat(10, 50), stat(40, 50)])).toBe("azar");
    expect(patternVerdict(stat(50), [stat(50, 50), stat(50, 50)])).toBe("azar");
    expect(patternVerdict(stat(null, 12), [])).toBe("pocos");
  });

  it("junta los patrones de velas y la bandera de una vela", () => {
    const i = coins[0]!.length - 1;
    const atrs = atr(coins[0]!, 14);
    const hits = patternsAt(coins[0]!, atrs, i);
    const flag = flagAt(coins[0]!, atrs, i);
    expect(hits).toEqual([
      ...candlePatternsAt(coins[0]!, i, atrs[i]!),
      ...(flag ? [{ id: flag.direction === "long" ? "bandera_alcista" : "bandera_bajista", direction: flag.direction, flag }] : []),
    ]);
  });
});

describe("patrones de los últimos días", () => {
  it("lista los de las últimas velas, con cuánto se movió desde entonces hacia donde anticipaban", () => {
    // Dos semanas planas (para el ATR), una caída, un martillo y dos días después el precio en 100 (desde 98,6: +1,4 %).
    const flat = Array.from({ length: 14 }, () => [110, 111, 109, 110] as [number, number, number, number]);
    const series = candles([...flat, ...decline, [98, 98.8, 94, 98.6], [98.6, 99.5, 98.2, 99.2], [99.2, 100.4, 99, 100]]);
    const recent = recentPatterns("TESTUSDT", "TEST", series);
    const hammer = recent.find((p) => p.id === "martillo")!;
    expect(hammer).toMatchObject({ symbol: "TESTUSDT", baseAsset: "TEST", direction: "long", age: 2, time: 20 * DAY, close: 98.6 });
    expect(hammer.sincePct).toBeCloseTo((100 / 98.6 - 1) * 100, 10);
    expect(recentPatterns("TESTUSDT", "TEST", series, 1).some((p) => p.id === "martillo")).toBe(false);
    expect(recentPatterns("TESTUSDT", "TEST", [])).toEqual([]);
  });
});

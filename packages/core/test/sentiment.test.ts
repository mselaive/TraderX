import { describe, expect, it } from "vitest";
import { parseFearGreedHistory, resultsBySentiment, sentimentBucket } from "../src";

const DAY = 86_400_000;

describe("según el sentimiento del mercado (Fear & Greed)", () => {
  it("clasifica el índice en los tramos de alternative.me", () => {
    expect([10, 24, 25, 45, 46, 54, 55, 74, 75, 99].map(sentimentBucket)).toEqual([
      "miedo_extremo",
      "miedo_extremo",
      "miedo",
      "miedo",
      "neutral",
      "neutral",
      "codicia",
      "codicia",
      "codicia_extrema",
      "codicia_extrema",
    ]);
  });

  it("lee el historial por día y agrupa las operaciones por el sentimiento del día de su señal", () => {
    // Como lo entrega la API: el valor como texto y la fecha en segundos (medianoche UTC).
    const history = parseFearGreedHistory({
      data: [
        { value: "20", timestamp: String((10 * DAY) / 1000) },
        { value: "80", timestamp: String((11 * DAY) / 1000) },
        { value: "x", timestamp: "1" },
      ],
    });
    expect([...history.entries()]).toEqual([
      [10 * DAY, 20],
      [11 * DAY, 80],
    ]);
    const rows = resultsBySentiment(
      [
        { signalTime: 10 * DAY, direction: "long", returnPct: 5 },
        { signalTime: 10 * DAY + 3_600_000, direction: "long", returnPct: -1 },
        { signalTime: 11 * DAY, direction: "long", returnPct: -4 },
        { signalTime: 11 * DAY, direction: "short", returnPct: 2 },
        // Un día sin dato no cuenta.
        { signalTime: 12 * DAY, direction: "long", returnPct: 100 },
      ],
      history,
    );
    const row = (bucket: string, direction: string) => rows.find((r) => r.bucket === bucket && r.direction === direction)!;
    expect(row("miedo_extremo", "long")).toMatchObject({ trades: 2, avgPct: 2, winRatePct: 50 });
    expect(row("codicia_extrema", "long")).toMatchObject({ trades: 1, avgPct: -4 });
    expect(row("codicia_extrema", "short")).toMatchObject({ trades: 1, avgPct: 2, winRatePct: 100 });
    expect(row("neutral", "short")).toMatchObject({ trades: 0, avgPct: null });
    expect(parseFearGreedHistory(null).size).toBe(0);
  });
});

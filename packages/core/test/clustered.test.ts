import { describe, expect, it } from "vitest";
import { clusteredEdge, studentTCdf } from "../src";

const WEEK = 7 * 86_400_000;

describe("certeza con datos que se mueven juntos", () => {
  it("la t de Student da los valores de las tablas", () => {
    expect(studentTCdf(0, 3)).toBeCloseTo(0.5, 10);
    expect(studentTCdf(3.182, 3)).toBeCloseTo(0.975, 3);
    expect(studentTCdf(-2.042, 30)).toBeCloseTo(0.025, 3);
    expect(Number.isNaN(studentTCdf(1, 0))).toBe(true);
  });

  it("repetir los datos dentro de un mismo tramo no da más certeza", () => {
    const samples = [1.5, -0.5, 2, 0.5, 1, -1, 3, 0.2].map((excess, k) => ({ time: k * WEEK, excess }));
    const once = clusteredEdge(samples, WEEK)!;
    const three = clusteredEdge([...samples, ...samples, ...samples], WEEK)!;
    expect(three.periods).toBe(once.periods);
    expect(three.edge).toBeCloseTo(once.edge, 12);
    expect(three.confidencePct).toBeCloseTo(once.confidencePct, 8);
  });

  it("sin diferencia, 50 de 100; con un solo tramo, no hay cómo medir", () => {
    const even = [1, -1, 1, -1].map((excess, k) => ({ time: k * WEEK, excess }));
    expect(clusteredEdge(even, WEEK)!.confidencePct).toBeCloseTo(50, 8);
    expect(clusteredEdge([{ time: 0, excess: 1 }, { time: 1000, excess: 2 }], WEEK)).toBeNull();
    expect(clusteredEdge([], WEEK)).toBeNull();
  });
});

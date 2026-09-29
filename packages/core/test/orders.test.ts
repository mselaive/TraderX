import { describe, expect, it } from "vitest";
import { stopTriggered, stopTriggerProblem } from "../src";

describe("órdenes stop de entrada", () => {
  it("el nivel va del lado de la ruptura y entre el stop y el objetivo", () => {
    // Long con el precio en 100, stop 95 y objetivo 110: se activa si sube a 103.
    expect(stopTriggerProblem("long", 103, 100, 95, 110)).toBeNull();
    expect(stopTriggerProblem("long", 99, 100, 95, 110)).toMatch(/sobre el precio de ahora/);
    expect(stopTriggerProblem("long", 100, 100, 95, 110)).toMatch(/sobre el precio de ahora/);
    expect(stopTriggerProblem("long", 111, 100, 95, 110)).toMatch(/entre el stop y el objetivo/);
    // Short: se activa si baja.
    expect(stopTriggerProblem("short", 97, 100, 105, 90)).toBeNull();
    expect(stopTriggerProblem("short", 101, 100, 105, 90)).toMatch(/bajo el precio de ahora/);
    expect(stopTriggerProblem("short", 89, 100, 105, 90)).toMatch(/entre el stop y el objetivo/);
    expect(stopTriggerProblem("long", 0, 100, 95, 110)).toMatch(/Escribe/);
  });

  it("se activa cuando el precio llega al nivel en su dirección", () => {
    expect(stopTriggered("long", 103, { high: 103, low: 99 })).toBe(true);
    expect(stopTriggered("long", 103, { high: 102.9, low: 90 })).toBe(false);
    expect(stopTriggered("short", 97, { high: 101, low: 97 })).toBe(true);
    expect(stopTriggered("short", 97, { high: 110, low: 97.1 })).toBe(false);
  });
});

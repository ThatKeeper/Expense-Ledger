import { describe, expect, it } from "vitest";
import { formatMinor, parseMinor } from "./money";

describe("importes", () => {
  it("escribe unidades menores sin errores de coma flotante", () => {
    expect(formatMinor(123456, 2, "comma")).toBe("1,234.56");
    expect(formatMinor(123456, 2, "point")).toBe("1.234,56");
    expect(formatMinor(-5, 2, "comma")).toBe("-0.05");
    expect(formatMinor(1234567, 0, "comma")).toBe("1,234,567");
  });
  it("lee lo que una persona escribe", () => {
    expect(parseMinor("1,234.5", 2, "comma")).toBe(123450);
    expect(parseMinor("1.234,5", 2, "point")).toBe(123450);
    expect(parseMinor(".5", 2, "comma")).toBe(50);
    expect(parseMinor("0.29", 2, "comma")).toBe(29);
    expect(parseMinor("1.15", 2, "comma")).toBe(115);
  });
  it("rechaza lo ambiguo en vez de adivinar", () => {
    for (const s of ["", "-", "abc", "1.234,56", "12,34", "1.999", "1e5", "99999999999999999"]) expect(parseMinor(s, 2, "comma"), s).toBeNull();
    expect(parseMinor("1.5", 0, "comma")).toBeNull();
  });
  it("ida y vuelta exacta en ambos formatos", () => {
    for (const nf of ["comma", "point"] as const) for (const n of [0, 1, 99, 100, 123456789, -4200]) expect(parseMinor(formatMinor(n, 2, nf), 2, nf)).toBe(n);
  });
});

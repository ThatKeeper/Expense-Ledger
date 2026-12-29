import { describe, expect, it } from "vitest";
import { addDays, diffDays, formatDate, monthEnd, monthStart, periodOf, relativeDay, shiftPeriod, weekStart } from "./dates";

describe("fechas", () => {
  it("respeta fin de mes y años bisiestos", () => {
    expect(monthEnd("2024-02-10")).toBe("2024-02-29");
    expect(monthEnd("2026-12-01")).toBe("2026-12-31");
    expect(monthStart("2026-03-31", -1)).toBe("2026-02-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(diffDays("2026-03-01", "2026-02-01")).toBe(-28);
  });
  it("la semana empieza donde diga la configuración", () => {
    expect(weekStart("2026-03-15", "monday")).toBe("2026-03-09");
    expect(weekStart("2026-03-15", "sunday")).toBe("2026-03-15");
  });
  it("avanza y retrocede periodos contiguos", () => {
    const m = periodOf("month", "2026-01-31", "monday");
    expect(shiftPeriod(m, 1, "monday")).toEqual({ kind: "month", from: "2026-02-01", to: "2026-02-28" });
    expect(shiftPeriod(m, -1, "monday")).toEqual({ kind: "month", from: "2025-12-01", to: "2025-12-31" });
    expect(shiftPeriod({ kind: "custom", from: "2026-03-01", to: "2026-03-10" }, -1, "monday")).toEqual({ kind: "custom", from: "2026-02-19", to: "2026-02-28" });
  });
  it("formatea", () => {
    expect(formatDate("2026-03-09", "dd/mm/yyyy")).toBe("09/03/2026");
    expect(formatDate("2026-03-09", "d mmm yyyy")).toBe("9 mar 2026");
    expect(relativeDay("2026-03-10", "2026-03-09")).toBe("mañana");
    expect(relativeDay("2026-03-01", "2026-03-09")).toBe("hace 8 días");
  });
});

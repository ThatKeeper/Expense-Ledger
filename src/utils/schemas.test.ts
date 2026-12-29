import { expect, it } from "vitest";
import { isoDate, optionalDate, optionalText, requiredText, webUrl } from "./schemas";

it("solo admite direcciones web http y https", () => {
  expect(webUrl.parse("https://ejemplo.com/cuenta?x=1")).toBe("https://ejemplo.com/cuenta?x=1");
  expect(webUrl.parse("")).toBeNull();
  for (const s of ["javascript:alert(1)", "file:///c:/windows", "ejemplo.com", "https://a b"]) expect(webUrl.safeParse(s).success, s).toBe(false);
});
it("normaliza textos y fechas vacías", () => {
  expect(requiredText("Nombre", 5).parse("  ana ")).toBe("ana");
  expect(requiredText("Nombre", 5).safeParse("   ").success).toBe(false);
  expect(optionalText(5).parse(" ")).toBeNull();
  expect(optionalDate.parse("")).toBeNull();
  expect(isoDate.safeParse("9/3/2026").success).toBe(false);
});

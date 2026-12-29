import { describe, expect, it } from "vitest";
import { brandByName, iconByName, inkOn, lookOf } from "./autoIcon";
import { BRANDS } from "./brands";
import { ICONS } from "./icons";

describe("icono según el nombre", () => {
  it.each([
    ["Netflix", "netflix"], ["NETFLIX.COM 866-579", "netflix"], ["Spotify Premium familiar", "spotify"], ["ChatGPT Plus", "openai"], ["Claude Max", "claude"], ["Max", "hbo-max"], ["HBO Max", "hbo-max"],
    ["Disney+", "disney-plus"], ["YouTube Music", "youtube-music"], ["YouTube Premium", "youtube"], ["Google Gemini", "gemini"], ["GitHub Copilot", "copilot"], ["GitHub", "github"], ["Amazon Prime Video", "prime-video"],
    ["PAYPAL *SPOTIFY", "spotify"], ["Apple Music", "apple-music"], ["iCloud+ 200 GB", "icloud"], ["Midjourney", "midjourney"], ["Crunchyroll", "crunchyroll"], ["PS Plus", "playstation"], ["Game Pass", "xbox"],
  ])("%s", (name, key) => expect(brandByName(name)?.key).toBe(key));

  it("no confunde palabras corrientes con marcas", () => {
    for (const n of ["Alquiler máximo", "Mediano plazo", "Clase x mes", "Regalo para Ana", "Medium rare en el restaurante", "Compra max"]) expect(brandByName(n), n).toBeUndefined();
  });
  it.each([["Salario mensual", "briefcase"], ["Factura de electricidad", "plug"], ["Café con Luis", "coffee"], ["Gimnasio", "dumbbell"], ["Supermercado Bravo", "cart"], ["Seguro del vehículo", "car"]])("%s usa un icono por palabra", (n, k) => expect(iconByName(n)).toBe(k));

  it("respeta lo elegido a mano y usa la categoría como último recurso", () => {
    expect(lookOf({ name: "Netflix", icon: "music" })).toEqual({ icon: "music" });
    expect(lookOf({ name: "Otra cosa", icon: "brand-spotify" }).brand?.key).toBe("spotify");
    expect(lookOf({ name: "Xyz", icon: "auto", fallback: "bag" })).toEqual({ brand: undefined, icon: "bag" });
  });
  it("el catálogo es coherente", () => {
    expect(new Set(BRANDS.map((b) => b.key)).size).toBe(BRANDS.length);
    for (const b of BRANDS) {
      expect(b.key, b.key).toMatch(/^[a-z0-9-]{1,34}$/); // cabe en el núcleo como «brand-…»
      expect(b.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(brandByName(b.name)?.key, b.name).toBe(b.key);
    }
    for (const n of ["droplet", "cart", "repeat"]) expect(ICONS[n]).toBeDefined();
    expect([inkOn("#1ed760"), inkOn("#e50914")]).toEqual(["#10131a", "#ffffff"]);
  });
});

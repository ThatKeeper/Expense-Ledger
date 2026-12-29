import { BRANDS, type Brand } from "./brands";

/** Minúsculas, sin acentos ni signos, con un espacio a cada lado para comparar palabras completas. */
const fold = (s: string) => ` ${s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\+/g, " plus ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim()} `;

/** Tiendas y medios de pago: si aparece otro servicio en el texto, el cobro es de ese otro. */
const CARRIERS = new Set(["paypal", "google", "apple", "amazon", "microsoft"]);

const NAMES = BRANDS.flatMap((b) => [b.exact ? `=${b.name}` : b.name, ...b.aliases].map((a) => ({ brand: b, exact: a.startsWith("="), text: fold(a.replace(/^=/, "")) })))
  .sort((a, b) => Number(CARRIERS.has(a.brand.key)) - Number(CARRIERS.has(b.brand.key)) || b.text.length - a.text.length);
const BY_KEY = new Map(BRANDS.map((b) => [`brand-${b.key}`, b]));

export const brandByKey = (icon?: string | null): Brand | undefined => BY_KEY.get(icon ?? "");
export function brandByName(name: string): Brand | undefined {
  const t = fold(name);
  return NAMES.find((n) => (n.exact ? t === n.text : t.includes(n.text)))?.brand;
}

/** Palabras corrientes de gastos e ingresos. Se prueban en orden: primero lo más específico. */
const WORDS: [icon: string, words: string][] = [
  ["briefcase", "salario|sueldo|nomina|quincena|payroll|salary|honorarios|bono"],
  ["house", "alquiler|renta|hipoteca|condominio|rent|mortgage|vivienda"],
  ["plug", "luz|electricidad|energia|edenorte|edesur|edeeste|electricity"],
  ["droplet", "agua|acueducto|caasd|water"],
  ["wifi", "internet|wifi|fibra|claro|altice|router|starlink"],
  ["phone", "telefono|celular|movil|recarga|phone"],
  ["cart", "supermercado|colmado|mercado|comestibles|despensa|groceries|supermarket|compra semanal"],
  ["coffee", "cafe|cafeteria|coffee"],
  ["utensils", "restaurante|comida|almuerzo|cena|desayuno|pizza|hamburguesa|delivery|restaurant|food|lunch|dinner"],
  ["fuel", "gasolina|combustible|gasoil|gas|fuel"],
  ["plane", "vuelo|viaje|hotel|vacaciones|aerolinea|flight|travel"],
  ["car", "taxi|transporte|pasaje|carro|vehiculo|peaje|parqueo|metro|autobus|guagua|bus|parking"],
  ["dumbbell", "gimnasio|gym|crossfit|entrenador"],
  ["heart", "medico|doctor|doctora|farmacia|dentista|hospital|clinica|salud|medicina|consulta|pharmacy"],
  ["graduation", "universidad|curso|colegio|matricula|escuela|estudios|clase|course|tuition"],
  ["book", "libro|libreria|book"],
  ["film", "cine|pelicula|movie|teatro"],
  ["music", "musica|concierto|music"],
  ["gamepad", "juego|videojuego|game"],
  ["shirt", "ropa|zapato|camisa|clothes"],
  ["gift", "regalo|cumpleanos|gift|donacion"],
  ["paw", "mascota|veterinario|veterinaria|perro|gato|pet"],
  ["shield", "seguro|poliza|insurance"],
  ["wrench", "reparacion|taller|mantenimiento|repuesto|repair"],
  ["piggy-bank", "ahorro|savings"],
  ["credit-card", "prestamo|cuota|tarjeta|loan"],
  ["landmark", "impuesto|banco|comision|itbis|tax|bank"],
  ["cloud", "hosting|servidor|nube|dominio|server|cloud"],
  ["tv", "television|cable|streaming|tv"],
  ["news", "periodico|revista|news"],
  ["laptop", "freelance|computadora|laptop|proyecto|cliente|software|app"],
  ["store", "venta|negocio|tienda|sale|store"],
  ["banknote", "remesa|efectivo|cajero|cash"],
];
const RULES = WORDS.map(([icon, words]) => ({ icon, test: new RegExp(` (${words})(s|es)? `) }));
export const iconByName = (name: string): string | undefined => RULES.find((r) => r.test.test(fold(name)))?.icon;

export interface Look {
  brand?: Brand;
  icon: string;
}
/** Icono que corresponde a un elemento: el elegido a mano o, en automático, el que sugiere su nombre. */
export function lookOf({ name, icon, fallback }: { name?: string | null; icon?: string | null; fallback?: string | null }): Look {
  if (icon && icon !== "auto") {
    const brand = brandByKey(icon);
    return brand ? { brand, icon: "circle" } : { icon };
  }
  const brand = name ? brandByName(name) : undefined;
  return { brand, icon: (name && iconByName(name)) || fallback || "circle" };
}

/** Blanco o casi negro, lo que mejor se lea sobre el color de la marca. */
export function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#10131a" : "#ffffff";
}

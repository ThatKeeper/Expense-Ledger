import {
  Banknote, BookOpen, Briefcase, Car, Circle, Cloud, Code, Coffee, CreditCard, Droplet, Dumbbell, Film, Fuel, Gamepad2, Gift, GraduationCap, Hammer, HeartPulse,
  House, Landmark, Laptop, Music, Newspaper, PawPrint, Phone, PiggyBank, Plane, Plug, Shield, Repeat, Shirt, ShoppingBag, ShoppingCart, Store, Target, Tv, Umbrella, Utensils, Wallet, Wifi, Wrench,
  type LucideIcon,
} from "lucide-react";

/** Iconos elegibles. Las claves se guardan en la base de datos: no deben renombrarse. */
export const ICONS: Record<string, LucideIcon> = {
  wallet: Wallet, banknote: Banknote, landmark: Landmark, "credit-card": CreditCard, "piggy-bank": PiggyBank, briefcase: Briefcase, hammer: Hammer, store: Store,
  gift: Gift, utensils: Utensils, coffee: Coffee, car: Car, fuel: Fuel, plane: Plane, house: House, plug: Plug, wifi: Wifi, phone: Phone, graduation: GraduationCap,
  book: BookOpen, film: Film, tv: Tv, music: Music, gamepad: Gamepad2, news: Newspaper, laptop: Laptop, code: Code, cloud: Cloud, heart: HeartPulse,
  dumbbell: Dumbbell, bag: ShoppingBag, shirt: Shirt, paw: PawPrint, shield: Shield, umbrella: Umbrella, wrench: Wrench, target: Target, circle: Circle, droplet: Droplet, cart: ShoppingCart, repeat: Repeat,
};
export const iconFor = (key?: string | null): LucideIcon => ICONS[key ?? ""] ?? Circle;

/** Orden validado para que los colores contiguos se distingan también con daltonismo. */
export const COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263", "#7c8aa0"];

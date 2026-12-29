import { CalendarDays, ChartColumn, LayoutDashboard, PiggyBank, ReceiptText, Repeat, Settings, SlidersHorizontal, Wallet } from "lucide-react";

export const SECTIONS = [
  { path: "/", en: "Overview", es: "Resumen", icon: LayoutDashboard },
  { path: "/transactions", en: "Transactions", es: "Movimientos", icon: ReceiptText },
  { path: "/accounts", en: "Accounts", es: "Cuentas", icon: Wallet },
  { path: "/budgets", en: "Budgets", es: "Presupuestos", icon: SlidersHorizontal },
  { path: "/savings", en: "Savings Goals", es: "Objetivos de ahorro", icon: PiggyBank },
  { path: "/subscriptions", en: "Subscriptions", es: "Suscripciones", icon: Repeat },
  { path: "/calendar", en: "Calendar", es: "Calendario", icon: CalendarDays },
  { path: "/reports", en: "Reports", es: "Informes", icon: ChartColumn },
  { path: "/settings", en: "Settings", es: "Configuración", icon: Settings },
] as const;
export type SectionPath = (typeof SECTIONS)[number]["path"];
export const sectionName = (path: SectionPath, lang: "en" | "es" = "en") => SECTIONS.find((s) => s.path === path)![lang];

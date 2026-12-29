import { useEffect, useRef } from "react";
import { SECTIONS } from "./sections";

/** Pide el foco para el buscador de la barra superior. */
export const FOCUS_SEARCH = "finance-desk:search";

export interface Shortcut {
  id: string;
  /** Teclas tal como se muestran. Cada opción es una combinación completa. */
  keys: string[][];
  label: string;
  group: "Crear" | "Ir a" | "Periodo" | "Aplicación";
  match: (e: KeyboardEvent) => boolean;
  /** Funciona también al escribir en un campo. */
  typing?: boolean;
}
const mod = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;
const ctrl = (key: string, shift = false) => (e: KeyboardEvent) => mod(e) && !e.altKey && e.shiftKey === shift && e.key.toLowerCase() === key;
/** Se compara la tecla física: con Alt, algunos teclados escriben otro carácter. */
const alt = (code: string) => (e: KeyboardEvent) => e.altKey && !mod(e) && !e.shiftKey && e.code === code;

export const SHORTCUTS: Shortcut[] = [
  { id: "new", keys: [["Ctrl", "N"]], label: "Nueva transacción", group: "Crear", match: ctrl("n"), typing: true },
  { id: "new-expense", keys: [["Alt", "G"]], label: "Nuevo gasto", group: "Crear", match: alt("KeyG") },
  { id: "new-income", keys: [["Alt", "I"]], label: "Nuevo ingreso", group: "Crear", match: alt("KeyI") },
  { id: "new-transfer", keys: [["Alt", "T"]], label: "Nueva transferencia", group: "Crear", match: alt("KeyT") },
  { id: "new-subscription", keys: [["Alt", "S"]], label: "Nueva suscripción", group: "Crear", match: alt("KeyS") },
  { id: "new-recurring", keys: [["Alt", "R"]], label: "Nuevo recurrente o salario", group: "Crear", match: alt("KeyR") },
  ...SECTIONS.map((s, i): Shortcut => ({ id: `go:${s.path}`, keys: [["Ctrl", String(i + 1)]], label: s.es, group: "Ir a", match: (e) => mod(e) && !e.altKey && !e.shiftKey && (e.code === `Digit${i + 1}` || e.code === `Numpad${i + 1}`), typing: true })),
  { id: "period-prev", keys: [["Alt", "←"]], label: "Periodo anterior", group: "Periodo", match: alt("ArrowLeft") },
  { id: "period-next", keys: [["Alt", "→"]], label: "Periodo siguiente", group: "Periodo", match: alt("ArrowRight") },
  { id: "period-today", keys: [["Alt", "H"]], label: "Volver a hoy", group: "Periodo", match: alt("KeyH") },
  { id: "search", keys: [["Ctrl", "K"], ["/"]], label: "Buscar", group: "Aplicación", match: (e) => ctrl("k")(e) },
  { id: "sync", keys: [["Ctrl", "Mayús", "S"]], label: "Sincronizar ahora", group: "Aplicación", match: ctrl("s", true), typing: true },
  { id: "sidebar", keys: [["Ctrl", "B"]], label: "Contraer o expandir la barra lateral", group: "Aplicación", match: ctrl("b") },
  { id: "theme", keys: [["Ctrl", "Mayús", "L"]], label: "Cambiar de tema", group: "Aplicación", match: ctrl("l", true) },
  { id: "help", keys: [["F1"], ["?"]], label: "Ver los atajos", group: "Aplicación", match: (e) => e.key === "F1", typing: true },
];
/** Los que gestiona cada ventana o lista, solo para mostrarlos en la ayuda. */
export const IN_DIALOGS: { keys: string[][]; label: string }[] = [
  { keys: [["Ctrl", "Intro"]], label: "Guardar el formulario abierto" },
  { keys: [["Esc"]], label: "Cerrar la ventana o el menú" },
  { keys: [["↑"], ["↓"]], label: "Moverse por los resultados y menús" },
];
/** Texto para los globos de ayuda: «Ctrl+N». */
export const hint = (id: string) => SHORTCUTS.find((s) => s.id === id)!.keys[0]!.join("+");

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable=true]");

/** Un único oyente para toda la aplicación. No actúa con una ventana abierta. */
export function useShortcuts(run: (id: string) => void) {
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const dialog = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (dialog) {
        if (mod(e) && e.key === "Enter") {
          e.preventDefault();
          if (!e.repeat) [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1)?.querySelector("form")?.requestSubmit();
        }
        return;
      }
      const typing = isTyping(e.target);
      const plain = !typing && !mod(e) && !e.altKey;
      const hit = plain && e.key === "/" ? "search" : plain && e.key === "?" ? "help" : SHORTCUTS.find((s) => (!typing || s.typing || s.id === "search") && s.match(e))?.id;
      if (!hit) return;
      e.preventDefault();
      if (!e.repeat || hit.startsWith("period-")) latest.current(hit);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
}

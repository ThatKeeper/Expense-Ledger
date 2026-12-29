import { CircleAlert, CircleCheck, X } from "lucide-react";
import { Exit } from "./motion";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";

interface Item {
  id: number;
  text: string;
  error: boolean;
}
const Ctx = createContext<{ show: (t: string) => void; error: (t: string) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const next = useRef(1);
  const drop = useCallback((id: number) => setItems((l) => l.filter((i) => i.id !== id)), []);
  const add = useCallback(
    (text: string, error: boolean) => {
      const id = next.current++;
      setItems((l) => [...l.slice(-2), { id, text, error }]);
      setTimeout(() => drop(id), error ? 9000 : 3500);
    },
    [drop],
  );
  const value = useMemo(() => ({ show: (t: string) => add(t, false), error: (t: string) => add(t, true) }), [add]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-50 flex flex-col items-end gap-2">
        {items.map((i) => (
          <div key={i.id} role={i.error ? "alert" : "status"} className="toast pointer-events-auto relative flex max-w-md items-start gap-2.5 rounded-lg border border-line bg-raised px-3.5 py-2.5 shadow-lg">
            <Exit />
            {i.error ? <CircleAlert size={18} className="mt-px shrink-0 text-neg" aria-hidden /> : <CircleCheck size={18} className="tick mt-px shrink-0 text-pos" aria-hidden />}
            <span className="selectable break-words">{i.text}</span>
            <button type="button" aria-label="Cerrar aviso" onClick={() => drop(i.id)} className="mt-0.5 text-soft hover:text-ink"><X size={15} /></button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const v = useContext(Ctx);
  if (!v) throw new Error("ToastProvider ausente");
  return v;
}

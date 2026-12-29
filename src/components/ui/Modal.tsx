import { X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toApiError } from "@/services/api";
import { Button, IconButton, cx } from "./basics";
import { Exit } from "./motion";

const SIZES = { sm: "max-w-[440px]", md: "max-w-[580px]", lg: "max-w-[780px]" };

/** Ventana modal sobre <dialog>: el navegador gestiona foco, Escape y bloqueo del fondo. */
export function Modal({ title, onClose, children, footer, size = "md", onSubmit }: {
  title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: keyof typeof SIZES; onSubmit?: (e: FormEvent) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  const body = (
    <>
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
        <h2 id={id} className="min-w-0 truncate text-base font-semibold">{title}</h2>
        <IconButton icon={X} label="Cerrar" onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
    </>
  );
  const shell = "flex max-h-[min(88vh,860px)] flex-col";
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={cx("modal m-auto w-[calc(100vw-32px)] overflow-hidden rounded-xl border border-line bg-surface p-0 text-ink shadow-2xl", SIZES[size])}>
      <Exit backdrop />
      {onSubmit ? <form noValidate onSubmit={onSubmit} className={shell}>{body}</form> : <div className={shell}>{body}</div>}
    </dialog>
  );
}

export interface ConfirmOptions {
  title: string;
  body: ReactNode;
  confirm: string;
  danger?: boolean;
  /** La ventana queda abierta y muestra el error si la acción falla. */
  action: () => Promise<unknown>;
}
const ConfirmCtx = createContext<((o: ConfirmOptions) => void) | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [o, setO] = useState<ConfirmOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const open = useCallback((x: ConfirmOptions) => { setError(""); setO(x); }, []);
  async function go() {
    if (!o || busy) return;
    setBusy(true);
    setError("");
    try {
      await o.action();
      setO(null);
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ConfirmCtx.Provider value={open}>
      {children}
      {o && (
        <Modal size="sm" title={o.title} onClose={() => !busy && setO(null)}
          footer={<>
            <Button onClick={() => setO(null)} disabled={busy}>Volver</Button>
            <Button variant={o.danger ? "danger" : "primary"} busy={busy} onClick={go}>{o.confirm}</Button>
          </>}>
          <div className="text-soft">{o.body}</div>
          {error && <p role="alert" className="mt-3 text-neg">{error}</p>}
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}
export function useConfirm() {
  const v = useContext(ConfirmCtx);
  if (!v) throw new Error("ConfirmProvider ausente");
  return v;
}

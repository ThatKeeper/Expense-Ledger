import { Fragment } from "react";
import { Modal } from "@/components/ui/Modal";
import { IN_DIALOGS, SHORTCUTS } from "./shortcuts";

export function Keys({ keys }: { keys: string[][] }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-soft">
      {keys.map((k, i) => <Fragment key={i}>{i > 0 && <span className="text-xs">o</span>}<span className="flex gap-1">{k.map((x) => <kbd key={x} className="kbd">{x}</kbd>)}</span></Fragment>)}
    </span>
  );
}

export function ShortcutsHelp({ onClose }: { onClose: () => void }) {
  const groups = [...(["Crear", "Ir a", "Periodo", "Aplicación"] as const).map((g) => ({ name: g, items: SHORTCUTS.filter((s) => s.group === g) })), { name: "En ventanas y listas", items: IN_DIALOGS }];
  return (
    <Modal title="Atajos de teclado" size="lg" onClose={onClose}>
      <div className="columns-2 gap-8 max-[640px]:columns-1">
        {groups.map((g) => (
          <section key={g.name} className="mb-5 break-inside-avoid">
            <h3 className="mb-1.5 font-semibold">{g.name}</h3>
            <ul>{g.items.map((s) => <li key={s.label} className="flex min-h-8 items-center justify-between gap-3 border-b border-line/50 py-1 last:border-0"><span>{s.label}</span><Keys keys={s.keys} /></li>)}</ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}

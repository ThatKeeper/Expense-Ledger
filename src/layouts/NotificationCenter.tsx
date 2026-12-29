import { Bell, CheckCheck, CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button, IconButton, cx } from "@/components/ui/basics";
import { Exit } from "@/components/ui/motion";
import { usePopover } from "@/components/ui/Menu";
import { useAct, useCmd } from "@/services/queries";
import type { Notice } from "@/types/models";

const LEVEL = {
  critical: { icon: CircleAlert, className: "text-neg" }, warning: { icon: TriangleAlert, className: "text-warn" },
  good: { icon: CircleCheck, className: "text-pos" }, info: { icon: Info, className: "text-info" },
};

export function NotificationCenter() {
  const { open, setOpen, ref } = usePopover();
  const list = useCmd<Notice[]>("notifications_list").data ?? [];
  const act = useAct();
  const navigate = useNavigate();
  const unread = list.filter((n) => !n.is_read);
  const mark = (keys: string[], state: "read" | "dismissed") => act("notifications_mark", { keys, state });
  return (
    <div ref={ref} className="relative">
      <IconButton icon={Bell} label={unread.length ? `Notificaciones: ${unread.length} sin leer` : "Notificaciones"} aria-expanded={open} className="size-9" size={18} onClick={() => setOpen(!open)} />
      {unread.length > 0 && <span key={unread.length} aria-hidden className="tick num pointer-events-none absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#c23b40] px-1 text-[11px] font-semibold text-white">{unread.length > 99 ? "99+" : unread.length}</span>}
      {open && (
        <section aria-label="Notificaciones" className="pop absolute top-full right-0 z-40 mt-2 flex max-h-[70vh] w-[min(400px,calc(100vw-90px))] flex-col rounded-lg border border-line bg-raised shadow-xl">
          <Exit />
          <header className="flex items-center justify-between gap-2 border-b border-line py-2 pr-2 pl-4">
            <h2 className="font-semibold">Notificaciones</h2>
            {unread.length > 0 && <Button small variant="ghost" icon={CheckCheck} onClick={() => void mark(unread.map((n) => n.key), "read")}>Marcar como leídas</Button>}
          </header>
          {list.length === 0 && <p className="px-4 py-8 text-center text-soft">No hay avisos pendientes</p>}
          <ul className="overflow-y-auto">
            {list.map((n) => {
              const L = LEVEL[n.level];
              return (
                <li key={n.key} className="flex items-start gap-1 border-b border-line/60 last:border-0 hover:bg-surface">
                  <button type="button" className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left" onClick={() => { setOpen(false); void mark([n.key], "read"); navigate(n.route); }}>
                    <L.icon size={17} className={cx("mt-0.5 shrink-0", L.className)} aria-hidden />
                    <span className="min-w-0">
                      <span className={cx("block", n.is_read ? "text-soft" : "font-medium")}>{n.title}</span>
                      <span className="block text-[13px] text-soft">{n.body}</span>
                    </span>
                  </button>
                  <IconButton icon={X} size={15} label={`Descartar: ${n.title}`} className="mt-2 mr-2" onClick={() => void mark([n.key], "dismissed")} />
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

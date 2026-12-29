import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { NavLink } from "react-router-dom";
import { SECTIONS } from "@/app/sections";
import { IconButton, cx } from "@/components/ui/basics";
import { useAct } from "@/services/queries";
import type { Settings } from "@/types/models";

export function Sidebar({ settings }: { settings: Settings }) {
  const act = useAct();
  const small = settings.is_sidebar_collapsed;
  return (
    <aside className={cx("flex shrink-0 flex-col border-r border-line bg-side", small ? "w-[60px]" : "w-[216px] max-[1040px]:w-[60px]")}>
      <div className="flex h-14 items-center gap-2.5 px-4">
        <svg viewBox="0 0 28 28" className="size-7 shrink-0" aria-hidden>
          <rect x="1" y="5" width="15" height="4.6" rx="2.3" fill="var(--pos)" />
          <rect x="1" y="12" width="26" height="4.6" rx="2.3" fill="var(--info)" />
          <rect x="1" y="19" width="9.5" height="4.6" rx="2.3" fill="var(--ink)" />
          <circle cx="23" cy="7.3" r="2.9" fill="none" stroke="var(--ink)" strokeWidth="2" />
        </svg>
        <span className={cx("text-[15px] font-semibold whitespace-nowrap", small ? "sr-only" : "max-[1040px]:sr-only")}>Finance Desk</span>
      </div>
      <nav aria-label="Secciones" className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">
        {SECTIONS.map((s) => (
          <NavLink key={s.path} to={s.path} end={s.path === "/"} title={s[settings.section_names]}
            className={({ isActive }) => cx("flex h-9 items-center gap-3 rounded-[7px] px-2.5 font-medium", isActive ? "bg-raised text-ink" : "text-soft hover:text-ink", s.path === "/settings" && "mt-4")}>
            <s.icon size={18} className="shrink-0" aria-hidden />
            <span className={cx("truncate", small ? "sr-only" : "max-[1040px]:sr-only")}>{s[settings.section_names]}</span>
          </NavLink>
        ))}
      </nav>
      <div className="p-2.5 max-[1040px]:hidden">
        <IconButton icon={small ? PanelLeftOpen : PanelLeftClose} label={small ? "Expandir barra lateral" : "Contraer barra lateral"}
          onClick={() => void act("settings_update", { is_sidebar_collapsed: !small })} />
      </div>
    </aside>
  );
}

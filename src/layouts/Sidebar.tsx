import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { SECTIONS } from "@/app/sections";
import { hint } from "@/app/shortcuts";
import { IconButton, cx } from "@/components/ui/basics";
import { Slider } from "@/components/ui/motion";
import { useAct } from "@/services/queries";
import type { Settings } from "@/types/models";

export function Sidebar({ settings }: { settings: Settings }) {
  const act = useAct();
  const { pathname } = useLocation();
  const small = settings.is_sidebar_collapsed;
  return (
    <aside className={cx("flex shrink-0 flex-col overflow-hidden transition-[width] duration-200 border-r border-line bg-side", small ? "w-[60px]" : "w-[216px] max-[1040px]:w-[60px]")}>
      <div className="flex h-14 items-center gap-2.5 px-4">
        <img src="/icon.svg" alt="" className="logo -ml-0.5 size-8 shrink-0" draggable={false} />
        <span className={cx("text-[15px] font-semibold whitespace-nowrap", small ? "sr-only" : "max-[1040px]:sr-only")}>Finance Desk</span>
      </div>
      <nav aria-label="Secciones" className="relative flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2">
        <Slider active={pathname} className="rounded-[7px] bg-raised" />
        {SECTIONS.map((s, i) => (
          <NavLink key={s.path} to={s.path} end={s.path === "/"} title={`${s[settings.section_names]} (Ctrl+${i + 1})`}
            className={({ isActive }) => cx("nav-link relative flex h-9 items-center gap-3 rounded-[7px] px-2.5 font-medium transition-colors", isActive ? "text-ink" : "text-soft hover:text-ink", s.path === "/settings" && "mt-4")}>
            <s.icon size={18} className="shrink-0" aria-hidden />
            <span className={cx("truncate", small ? "sr-only" : "max-[1040px]:sr-only")}>{s[settings.section_names]}</span>
          </NavLink>
        ))}
      </nav>
      <div className="p-2.5 max-[1040px]:hidden">
        <IconButton icon={small ? PanelLeftOpen : PanelLeftClose} label={small ? "Expandir barra lateral" : "Contraer barra lateral"} title={`${small ? "Expandir" : "Contraer"} barra lateral (${hint("sidebar")})`}
          onClick={() => void act("settings_update", { is_sidebar_collapsed: !small })} />
      </div>
    </aside>
  );
}

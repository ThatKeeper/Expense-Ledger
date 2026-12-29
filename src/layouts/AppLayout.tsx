import { useEffect, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import type { Settings } from "@/types/models";
import { AppShortcuts } from "./AppShortcuts";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { ErrorBoundary } from "./ErrorBoundary";

export function AppLayout({ settings, children }: { settings: Settings; children: ReactNode }) {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  useEffect(() => { main.current?.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="flex h-full">
      <AppShortcuts settings={settings} />
      <Sidebar settings={settings} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar path={pathname} />
        <main ref={main} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1360px] px-6 py-6 max-[900px]:px-4"><ErrorBoundary key={pathname}><div className="page">{children}</div></ErrorBoundary></div>
        </main>
      </div>
    </div>
  );
}

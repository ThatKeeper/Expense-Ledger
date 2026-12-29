import { useSearchParams } from "react-router-dom";
import { sectionName } from "@/app/sections";
import { PageHeader, Tabs } from "@/components/ui/basics";
import { useSettings } from "@/services/queries";
import { CategoriesTab } from "./CategoriesTab";
import { CurrenciesTab } from "./CurrenciesTab";
import { DataTab } from "./DataTab";
import { GeneralTab } from "./GeneralTab";
import { NotificationsTab } from "./NotificationsTab";
import { SyncTab } from "./SyncTab";

const TABS = [{ value: "general", label: "General" }, { value: "currencies", label: "Monedas" }, { value: "categories", label: "Categorías" }, { value: "notifications", label: "Notificaciones" }, { value: "data", label: "Datos y copias" }, { value: "sync", label: "Sincronización" }] as const;
type Tab = (typeof TABS)[number]["value"];

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const s = useSettings().data;
  const tab = TABS.find((t) => t.value === params.get("tab"))?.value ?? "general";
  if (!s) return null;
  return (
    <>
      <PageHeader title={sectionName("/settings", s.section_names)} />
      <Tabs<Tab> label="Configuración" value={tab} onChange={(t) => setParams({ tab: t })} items={[...TABS]} />
      <div className="max-w-[860px]">
        {tab === "general" && <GeneralTab s={s} />}
        {tab === "currencies" && <CurrenciesTab s={s} />}
        {tab === "categories" && <CategoriesTab />}
        {tab === "notifications" && <NotificationsTab s={s} />}
        {tab === "data" && <DataTab s={s} />}
        {tab === "sync" && <SyncTab />}
      </div>
    </>
  );
}

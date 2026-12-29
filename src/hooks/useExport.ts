import { useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { api, toApiError } from "@/services/api";

/** Guarda una exportación donde elija la persona. Cancelar el diálogo no es un error. */
export function useExport() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function save(args: object) {
    setBusy(true);
    try {
      const path = await api<string | null>("export_file", args);
      if (path) toast.show(`Exportado en ${path}`);
    } catch (e) {
      toast.error(toApiError(e).message);
    } finally {
      setBusy(false);
    }
  }
  return { save, busy };
}

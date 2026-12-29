import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useToast } from "@/components/ui/Toast";
import type { Account, Category, Currency, Settings } from "@/types/models";
import { api, toApiError, type ApiError } from "./api";

/** Se emite tras guardar algo, para sincronizarlo poco después. */
export const DATA_CHANGED = "finance-desk:changed";

export function useCmd<T>(cmd: string, args: object = {}, enabled = true) {
  return useQuery<T, ApiError>({ queryKey: [cmd, args], queryFn: () => api<T>(cmd, args), enabled, placeholderData: keepPreviousData });
}

/**
 * Ejecuta un comando que modifica datos y refresca todas las consultas: los módulos
 * comparten cifras y la base es local, así que recalcular es barato y siempre coherente.
 */
export function useRun() {
  const client = useQueryClient();
  const toast = useToast();
  return useCallback(
    async <T = unknown>(cmd: string, args: object = {}, success?: string): Promise<T> => {
      const out = await api<T>(cmd, args);
      await client.invalidateQueries();
      if (!cmd.startsWith("sync_")) window.dispatchEvent(new Event(DATA_CHANGED));
      if (success) toast.show(success);
      return out;
    },
    [client, toast],
  );
}

/** Variante para acciones sin formulario: muestra el error en un aviso y devuelve si tuvo éxito. */
export function useAct() {
  const run = useRun();
  const toast = useToast();
  return useCallback(
    async (cmd: string, args: object = {}, success?: string): Promise<boolean> => {
      try {
        await run(cmd, args, success);
        return true;
      } catch (e) {
        toast.error(toApiError(e).message);
        return false;
      }
    },
    [run, toast],
  );
}

export const useSettings = () => useCmd<Settings>("settings_get");
export const useAccounts = () => useCmd<Account[]>("accounts_list").data ?? [];
export const useCategories = (kind?: "income" | "expense") =>
  (useCmd<Category[]>("categories_list").data ?? []).filter((c) => !kind || c.kind === kind);
export const useCurrencies = () => useCmd<Currency[]>("currencies_list").data ?? [];

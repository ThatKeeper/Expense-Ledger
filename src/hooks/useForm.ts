import { useState, type FormEvent } from "react";
import type { z } from "zod";
import { toApiError } from "@/services/api";

type Errors = Record<string, string>;

/** Estado, validación con Zod y envío. Los errores del núcleo se asignan a su campo. */
export function useForm<V extends object, O>(initial: V, schema: z.ZodType<O, V>, onSubmit: (out: O, values: V) => Promise<unknown>) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  function set<K extends keyof V>(key: K, value: V[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => {
      if (!e[key as string] && !e.form) return e;
      const { [key as string]: _, form: __, ...rest } = e;
      return rest;
    });
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return; // Un segundo envío mientras se guarda duplicaría la operación.
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const next: Errors = {};
      for (const i of parsed.error.issues) next[String(i.path[0] ?? "form")] ??= i.message;
      setErrors(next);
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await onSubmit(parsed.data, values);
    } catch (err) {
      const x = toApiError(err);
      const key = [x.field, x.field?.replace(/_minor$/, "")].find((k) => k && k in values);
      setErrors({ [key ?? "form"]: x.message });
    } finally {
      setBusy(false);
    }
  }

  return { values, set, setValues, errors, busy, submit };
}

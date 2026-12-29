import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** El ajuste de la aplicación apaga las animaciones; el del sistema manda siempre. */
export const motionOn = () => document.documentElement.dataset.motion !== "off" && !matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Se coloca dentro de un elemento flotante para despedirlo con una animación: al desmontarse
 * deja una copia inerte, sin foco ni lectura, que se retira al terminar. El contenido real ya
 * no existe, así que no retrasa ninguna acción.
 */
export function Exit({ backdrop }: { backdrop?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    return () => {
      if (!motionOn()) return;
      const r = el.getBoundingClientRect();
      queueMicrotask(() => {
        if (el.isConnected || !r.width) return; // En desarrollo React repite el efecto sin desmontar.
        const ghost = document.createElement("div");
        ghost.className = `${el.className} ghost`;
        ghost.innerHTML = el.innerHTML;
        Object.assign(ghost.style, { position: "fixed", inset: "auto", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0" });
        ghost.querySelectorAll("[id],[name]").forEach((n) => { n.removeAttribute("id"); n.removeAttribute("name"); });
        const layer = document.createElement("div");
        layer.inert = true;
        layer.setAttribute("aria-hidden", "true");
        layer.className = backdrop ? "ghost-layer ghost-backdrop" : "ghost-layer";
        layer.append(ghost);
        document.body.append(layer);
        setTimeout(() => layer.remove(), 170);
      });
    };
  }, [backdrop]);
  return <span ref={ref} hidden />;
}

/** Cifra que avanza hasta su valor. Los lectores de pantalla reciben solo el importe final. */
export function Count({ value, format }: { value: number; format: (n: number) => ReactNode }) {
  const [shown, setShown] = useState<number | null>(null);
  const last = useRef(0);
  useEffect(() => {
    const from = last.current;
    last.current = value;
    if (from === value || !motionOn()) return;
    const start = performance.now();
    let id = requestAnimationFrame(function step(t) {
      const p = Math.min(1, (t - start) / 600);
      setShown(p < 1 ? Math.round(from + (value - from) * (1 - (1 - p) ** 3)) : null);
      if (p < 1) id = requestAnimationFrame(step);
    });
    return () => { cancelAnimationFrame(id); setShown(null); };
  }, [value]);
  if (shown === null) return <>{format(value)}</>;
  return <><span aria-hidden>{format(shown)}</span><span className="sr-only">{format(value)}</span></>;
}

/** Marcador que se desliza hasta la opción activa dentro de su contenedor. */
export function Slider({ active, className }: { active: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    // Se busca desde el propio marcador: la referencia del contenedor aún no existe al montar.
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const place = () => {
      const on = parent.querySelector<HTMLElement>('[aria-selected="true"], [aria-checked="true"], [aria-current="page"]');
      el.style.opacity = on ? "1" : "0";
      if (!on) return;
      Object.assign(el.style, { transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)`, width: `${on.offsetWidth}px`, height: `${on.offsetHeight}px` });
    };
    place();
    // La primera colocación es instantánea; las siguientes se deslizan.
    const t = requestAnimationFrame(() => { el.dataset.ready = "true"; });
    const o = new ResizeObserver(place);
    o.observe(parent);
    return () => { cancelAnimationFrame(t); o.disconnect(); };
  }, [active]);
  return <span ref={ref} aria-hidden className={`slider ${className}`} />;
}

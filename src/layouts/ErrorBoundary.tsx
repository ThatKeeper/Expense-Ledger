import { Component, type ReactNode } from "react";
import { Button } from "@/components/ui/basics";

/** Un fallo de dibujo en una pantalla no debe dejar la ventana en blanco ni ocultar el menú. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { message: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div role="alert" className="panel mx-auto mt-10 max-w-lg p-6">
        <h1 className="text-lg font-semibold">Esta pantalla no se pudo mostrar</h1>
        <p className="mt-1 mb-4 text-soft">Tus datos están a salvo en el disco. Vuelve a cargarla o abre otra sección.</p>
        <p className="selectable mb-4 text-[13px] text-faint">{this.state.message}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>Volver a cargar</Button>
      </div>
    );
  }
}

"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/*
 * Port de components/Modal.jsx.
 *
 * El aspecto es el mismo hasta la clase. Lo que se agrega es el comportamiento
 * de diálogo que el original no tenía: cierre con Escape, foco atrapado adentro
 * y devuelto al elemento que abrió el modal, y role/aria para lectores de
 * pantalla. Nada de eso pinta un pixel distinto.
 *
 * Única clase que cambia de nombre: el fondo usa `backdrop-blur-xs` en vez de
 * `backdrop-blur-sm`. Tailwind 4 corrió la escala de desenfoque un escalón, así
 * que el `-sm` de acá son 8px y el del original eran 4. `-xs` son esos 4px.
 */

export type TamañoModal = "sm" | "md" | "lg" | "xl";

export type PropsModal = {
  /** Con false no se renderiza nada, igual que el original. */
  abierto: boolean;
  /** Se dispara con la X, con Escape y con click en el fondo. */
  alCerrar: () => void;
  /** Si no se pasa, el header entero (título + X) no se renderiza. */
  titulo?: string;
  /** Ancho máximo del panel. */
  tamaño?: TamañoModal;
  children: ReactNode;
};

const anchoPorTamaño: Record<TamañoModal, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
};

/*
 * Las animaciones vivían en un <style> inline dentro del JSX, que además pisaba
 * a dos clases del mismo nombre definidas en index.css con otras duraciones.
 * Acá van con href + precedence, que React 19 sube al <head> y deduplica por
 * más modales que se monten, y con nombres propios para que no dependan de lo
 * que haya o deje de haber en globals.css.
 */
const CSS_MODAL = `
@keyframes modal-fondo-entra {
  from { opacity: 0 }
  to { opacity: 1 }
}
@keyframes modal-panel-entra {
  from { opacity: 0; transform: scale(0.95) }
  to { opacity: 1; transform: scale(1) }
}
.modal-fondo { animation: modal-fondo-entra 0.2s ease-out }
.modal-panel { animation: modal-panel-entra 0.2s ease-out }
@media (prefers-reduced-motion: reduce) {
  .modal-fondo, .modal-panel { animation: none }
}
`;

const SELECTOR_ENFOCABLES = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/*
 * Pila de modales abiertos, a nivel de módulo. Resuelve dos cosas que se rompen
 * si cada modal se maneja por su cuenta:
 *   1. Escape tiene que cerrar sólo el de más arriba (un ConfirmModal montado
 *      sobre un modal de formulario no puede cerrar los dos de un saque).
 *   2. El scroll del body sólo vuelve cuando se cerró el último. El original
 *      escribía overflow = 'unset' en el cleanup, así que cerrar el
 *      ConfirmModal dejaba scrolleable el fondo con el otro modal abierto.
 */
const pilaModales: symbol[] = [];
let overflowPrevio = "";

export function Modal({
  abierto,
  alCerrar,
  titulo,
  tamaño = "md",
  children,
}: PropsModal) {
  const refPanel = useRef<HTMLDivElement>(null);
  const refCerrar = useRef(alCerrar);
  const refPresionoElFondo = useRef(false);
  const idTitulo = useId();

  // El efecto de abajo corre una sola vez por apertura; si dependiera de
  // `alCerrar` se volvería a ejecutar en cada render del padre (que casi nunca
  // memoriza la función) y el modal se re-apilaría de más.
  useEffect(() => {
    refCerrar.current = alCerrar;
  });

  useEffect(() => {
    if (!abierto) return;

    const token = Symbol("modal");
    pilaModales.push(token);
    if (pilaModales.length === 1) {
      overflowPrevio = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }

    const elementoPrevio = document.activeElement as HTMLElement | null;
    refPanel.current?.focus({ preventScroll: true });

    const enfocables = (): HTMLElement[] => {
      const panel = refPanel.current;
      if (!panel) return [];
      return Array.from(
        panel.querySelectorAll<HTMLElement>(SELECTOR_ENFOCABLES),
      ).filter((el) => el.offsetWidth > 0 || el.offsetHeight > 0);
    };

    const alPresionarTecla = (evento: KeyboardEvent) => {
      // Sólo responde el modal de más arriba de la pila.
      if (pilaModales[pilaModales.length - 1] !== token) return;

      if (evento.key === "Escape") {
        evento.stopPropagation();
        refCerrar.current();
        return;
      }
      if (evento.key !== "Tab") return;

      const panel = refPanel.current;
      if (!panel) return;

      const candidatos = enfocables();
      if (candidatos.length === 0) {
        evento.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }

      const primero = candidatos[0];
      const ultimo = candidatos[candidatos.length - 1];
      const activo = document.activeElement;
      const afuera = !activo || activo === panel || !panel.contains(activo);

      if (evento.shiftKey && (afuera || activo === primero)) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && (afuera || activo === ultimo)) {
        evento.preventDefault();
        primero.focus();
      }
    };

    // En fase de captura para ganarle a cualquier handler de Escape que una
    // pantalla haya puesto sobre el documento.
    document.addEventListener("keydown", alPresionarTecla, true);

    return () => {
      document.removeEventListener("keydown", alPresionarTecla, true);

      const posicion = pilaModales.indexOf(token);
      if (posicion !== -1) pilaModales.splice(posicion, 1);
      if (pilaModales.length === 0) {
        document.body.style.overflow = overflowPrevio;
        overflowPrevio = "";
      }

      // Devolver el foco sólo si el elemento sigue existiendo: si el modal
      // se abrió desde un botón de una fila que la acción acaba de borrar,
      // ese nodo ya no está en el documento.
      if (elementoPrevio && document.contains(elementoPrevio)) {
        elementoPrevio.focus({ preventScroll: true });
      }
    };
  }, [abierto]);

  if (!abierto) return null;

  return (
    <div
      className="modal-fondo fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onMouseDown={(evento) => {
        refPresionoElFondo.current = evento.target === evento.currentTarget;
      }}
      onClick={(evento) => {
        // El click cierra sólo si el gesto empezó Y terminó en el fondo. Con el
        // stopPropagation del original, arrastrar para seleccionar texto adentro
        // del modal y soltar afuera lo cerraba y se perdía lo escrito.
        if (evento.target === evento.currentTarget && refPresionoElFondo.current) {
          alCerrar();
        }
        refPresionoElFondo.current = false;
      }}
    >
      <style href="estilos-modal" precedence="componentes">
        {CSS_MODAL}
      </style>

      <div
        ref={refPanel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titulo ? idTitulo : undefined}
        aria-label={titulo ? undefined : "Diálogo"}
        tabIndex={-1}
        className={`modal-panel bg-white rounded-2xl shadow-2xl w-full ${anchoPorTamaño[tamaño]} max-h-[90vh] overflow-hidden border border-slate-200 focus:outline-none`}
      >
        {titulo && (
          <div className="flex items-center justify-between p-6 border-b border-slate-200">
            <h2 id={idTitulo} className="text-xl font-bold text-slate-800">
              {titulo}
            </h2>
            <button
              type="button"
              onClick={alCerrar}
              className="p-2 hover:bg-slate-100 rounded-lg transition-colors"
              aria-label="Cerrar modal"
            >
              <X className="w-5 h-5 text-slate-600" />
            </button>
          </div>
        )}

        <div className="p-6 overflow-y-auto max-h-[calc(90vh-120px)]">
          {children}
        </div>
      </div>
    </div>
  );
}

export default Modal;

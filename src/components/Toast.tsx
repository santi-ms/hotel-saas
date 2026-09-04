"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
// CircleCheckBig, CircleX y CircleAlert son los nombres actuales en lucide de
// los mismos glifos que el original importaba como CheckCircle, XCircle y
// AlertCircle. El dibujo es idéntico; los nombres viejos quedaron como alias
// deprecados y no vale la pena arrastrarlos.
import { CircleAlert, CircleCheckBig, CircleX, Info, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/*
 * Port de components/Toast.jsx + components/ToastContainer.jsx en un archivo.
 *
 * El original montaba <ToastProvider> alrededor de <App/> en main.jsx, o sea
 * envolviendo también al login. Acá el equivalente es <ProveedorToast> en el
 * layout raíz, por fuera del grupo (panel), por el mismo motivo: el login
 * necesita poder mostrar "Credenciales inválidas".
 *
 * La API del contexto se conserva tal cual (showToast / success / error /
 * warning), aunque rompa con el castellano del resto del proyecto: las doce
 * pantallas que faltan portear llaman a esos nombres y traducirlos sólo
 * agregaría errores de tipeo sin ganar nada.
 */

export type TipoToast = "success" | "error" | "warning" | "info";

/** Id del toast creado. Sirve para nada por ahora; se devuelve como en el original. */
export type IdToast = number;

export type ApiToast = {
  /** duracion en ms; <= 0 desactiva el auto-cierre. Por defecto 4000. */
  showToast: (mensaje: string, tipo?: TipoToast, duracion?: number) => IdToast;
  success: (mensaje: string, duracion?: number) => IdToast;
  error: (mensaje: string, duracion?: number) => IdToast;
  warning: (mensaje: string, duracion?: number) => IdToast;
  /** No existía en el original, pero el estilo azul ya estaba dibujado. */
  info: (mensaje: string, duracion?: number) => IdToast;
};

const ContextoToast = createContext<ApiToast | null>(null);

export function useToast(): ApiToast {
  const contexto = useContext(ContextoToast);
  if (!contexto) {
    throw new Error("useToast debe usarse dentro de ProveedorToast");
  }
  return contexto;
}

const DURACION_POR_DEFECTO = 4000;

const iconoPorTipo: Record<TipoToast, LucideIcon> = {
  success: CircleCheckBig,
  error: CircleX,
  warning: CircleAlert,
  info: Info,
};

const clasesPorTipo: Record<TipoToast, string> = {
  success: "bg-green-50 text-green-700 border-green-200",
  error: "bg-red-50 text-red-700 border-red-200",
  warning: "bg-yellow-50 text-yellow-700 border-yellow-200",
  info: "bg-blue-50 text-blue-700 border-blue-200",
};

/*
 * Mismas animaciones del original, con nombres propios y una sola inserción en
 * el <head> gracias a href + precedence, en vez de un <style> por cada toast
 * montado.
 */
const CSS_TOAST = `
@keyframes toast-entra {
  from { opacity: 0; transform: translateX(120%) }
  to { opacity: 1; transform: translateX(0) }
}
@keyframes toast-icono-entra {
  from { opacity: 0; transform: scale(0) }
  to { opacity: 1; transform: scale(1) }
}
.toast-entra { animation: toast-entra 0.4s cubic-bezier(0.16, 1, 0.3, 1) }
.toast-icono { animation: toast-icono-entra 0.3s cubic-bezier(0.16, 1, 0.3, 1) 0.1s both }
@media (prefers-reduced-motion: reduce) {
  .toast-entra, .toast-icono { animation: none }
}
`;

type ToastEnPantalla = {
  id: IdToast;
  mensaje: string;
  tipo: TipoToast;
  duracion: number;
};

type PropsToast = {
  mensaje: string;
  tipo: TipoToast;
  duracion: number;
  alCerrar: () => void;
};

function Toast({ mensaje, tipo, duracion, alCerrar }: PropsToast) {
  const refCerrar = useRef(alCerrar);
  const Icono = iconoPorTipo[tipo];

  useEffect(() => {
    refCerrar.current = alCerrar;
  });

  useEffect(() => {
    if (duracion <= 0) return;
    // El temporizador depende sólo de la duración. En el original dependía
    // también de onClose, que el provider recreaba en cada render: mostrar un
    // toast nuevo reiniciaba la cuenta regresiva de todos los que ya estaban.
    const temporizador = setTimeout(() => refCerrar.current(), duracion);
    return () => clearTimeout(temporizador);
  }, [duracion]);

  return (
    <div
      role="alert"
      className={`toast-entra pointer-events-auto flex items-center gap-3 p-4 rounded-xl border shadow-xl min-w-[300px] max-w-[500px] backdrop-blur-xs ${clasesPorTipo[tipo]}`}
    >
      <div className="toast-icono shrink-0">
        <Icono className="w-5 h-5" aria-hidden="true" />
      </div>
      <div className="flex-1 font-medium text-sm">{mensaje}</div>
      <button
        type="button"
        onClick={alCerrar}
        className="shrink-0 hover:opacity-70 transition-opacity p-1 rounded-lg hover:bg-black/5"
        aria-label="Cerrar notificación"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

/*
 * Contador de ids. El original usaba Date.now() + Math.random(), que en el
 * mejor de los casos alcanza; un contador no puede repetir la key de React ni
 * depender del reloj.
 */
let ultimoId = 0;

export function ProveedorToast({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastEnPantalla[]>([]);

  const quitarToast = useCallback((id: IdToast) => {
    setToasts((anteriores) => anteriores.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (
      mensaje: string,
      tipo: TipoToast = "success",
      duracion: number = DURACION_POR_DEFECTO,
    ): IdToast => {
      const id = ++ultimoId;
      setToasts((anteriores) => [...anteriores, { id, mensaje, tipo, duracion }]);
      return id;
    },
    [],
  );

  const api = useMemo<ApiToast>(
    () => ({
      showToast,
      success: (mensaje, duracion) => showToast(mensaje, "success", duracion),
      error: (mensaje, duracion) => showToast(mensaje, "error", duracion),
      warning: (mensaje, duracion) => showToast(mensaje, "warning", duracion),
      info: (mensaje, duracion) => showToast(mensaje, "info", duracion),
    }),
    [showToast],
  );

  return (
    <ContextoToast.Provider value={api}>
      {children}

      <style href="estilos-toast" precedence="componentes">
        {CSS_TOAST}
      </style>

      {/*
       * pointer-events-none en la pila y auto en cada toast: la esquina
       * superior derecha es donde vive el botón de cerrar sesión de la topbar y
       * no puede quedar tapada por un contenedor invisible.
       */}
      <div className="fixed top-4 right-4 z-50 space-y-2 pointer-events-none">
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            mensaje={toast.mensaje}
            tipo={toast.tipo}
            duracion={toast.duracion}
            alCerrar={() => quitarToast(toast.id)}
          />
        ))}
      </div>
    </ContextoToast.Provider>
  );
}

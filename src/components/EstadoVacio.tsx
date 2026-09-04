"use client";

import { Inbox } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/*
 * Port de components/EmptyState.jsx, renombrado al castellano del resto del
 * proyecto.
 *
 * Un cambio sobre el original: allá `icon` no tenía default y el componente
 * reventaba al renderizar <Icon/> si no se lo pasaban. Acá cae en Inbox, que
 * es un ícono neutro: una pantalla sin resultados no puede tirar abajo el
 * árbol de React por un prop olvidado.
 */

export type TamañoEstadoVacio = "sm" | "md" | "lg";

export type AccionEstadoVacio = {
  etiqueta: string;
  alHacerClick: () => void;
};

export type PropsEstadoVacio = {
  /** Icono de lucide-react (el componente, sin instanciar): icono={CalendarX}. */
  icono?: LucideIcon;
  titulo: string;
  descripcion?: string;
  /** Botón azul opcional debajo del texto. */
  accion?: AccionEstadoVacio;
  tamaño?: TamañoEstadoVacio;
  /** Se suma al wrapper, para ajustar el padding cuando va adentro de una card. */
  className?: string;
};

type ClasesTamaño = { icono: string; titulo: string; descripcion: string };

const clasesPorTamaño: Record<TamañoEstadoVacio, ClasesTamaño> = {
  sm: { icono: "w-8 h-8", titulo: "text-base", descripcion: "text-sm" },
  md: { icono: "w-12 h-12", titulo: "text-lg", descripcion: "text-sm" },
  lg: { icono: "w-16 h-16", titulo: "text-xl", descripcion: "text-base" },
};

/*
 * El original tomaba `animate-fade-in` de index.css. Ese archivo no se portó
 * como utilidades globales, así que la animación viaja con el componente y con
 * un nombre propio que no puede chocar con nada.
 */
const CSS_ESTADO_VACIO = `
@keyframes estado-vacio-entra {
  from { opacity: 0 }
  to { opacity: 1 }
}
.estado-vacio-icono { animation: estado-vacio-entra 0.3s ease-out }
@media (prefers-reduced-motion: reduce) {
  .estado-vacio-icono { animation: none }
}
`;

export function EstadoVacio({
  icono: Icono = Inbox,
  titulo,
  descripcion,
  accion,
  tamaño = "md",
  className = "",
}: PropsEstadoVacio) {
  const clases = clasesPorTamaño[tamaño];

  return (
    <div
      className={`flex flex-col items-center justify-center p-12 text-center ${className}`}
    >
      <style href="estilos-estado-vacio" precedence="componentes">
        {CSS_ESTADO_VACIO}
      </style>

      <div className="estado-vacio-icono mb-4 p-4 bg-slate-100 rounded-full">
        <Icono className={`${clases.icono} text-slate-400`} aria-hidden="true" />
      </div>

      <h3 className={`${clases.titulo} font-semibold text-slate-700 mb-2`}>
        {titulo}
      </h3>

      {descripcion && (
        <p className={`${clases.descripcion} text-slate-500 max-w-md mb-6`}>
          {descripcion}
        </p>
      )}

      {accion && (
        <button
          type="button"
          onClick={accion.alHacerClick}
          className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-all duration-200 hover:scale-105 active:scale-95"
        >
          {accion.etiqueta}
        </button>
      )}
    </div>
  );
}

export default EstadoVacio;

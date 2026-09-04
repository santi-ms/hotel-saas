/*
 * Port de components/Skeleton.jsx.
 *
 * No lleva "use client": no tiene estado, efectos ni handlers, así que sirve
 * igual desde un componente de servidor y desde uno de cliente.
 *
 * Recordatorio de globals.css: la escala de radios está pisada. El `rounded`
 * por defecto de acá son 2px, no 4, igual que en el original.
 */

export type PropsSkeleton = {
  className?: string;
  /** Va directo a style.width. Para anchos fijos que no entran en la escala de Tailwind. */
  ancho?: string | number;
  /** Va directo a style.height. */
  alto?: string | number;
  /** Clase de radio de Tailwind. Se pasa acá y no en className para que no queden dos utilidades de border-radius peleando. */
  redondeo?: string;
};

export function Skeleton({
  className = "",
  ancho,
  alto,
  redondeo = "rounded",
}: PropsSkeleton) {
  return (
    <div
      // Es un placeholder decorativo: que un lector de pantalla anuncie una
      // ristra de cajas vacías mientras carga no le sirve a nadie.
      aria-hidden="true"
      className={`bg-slate-200 animate-pulse ${redondeo} ${className}`}
      style={{ width: ancho, height: alto }}
    />
  );
}

/** Placeholder de una card de KPI: título, icono redondo, número grande y pie. */
export function SkeletonCard() {
  return (
    <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
      <div className="flex items-center justify-between mb-4">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-10" redondeo="rounded-full" />
      </div>
      <Skeleton className="h-8 w-24 mb-2" />
      <Skeleton className="h-4 w-16" />
    </div>
  );
}

export type PropsSkeletonTable = {
  filas?: number;
  columnas?: number;
};

/** Placeholder de tabla: una fila de encabezado más `filas` de datos. */
export function SkeletonTable({
  filas = 5,
  columnas = 6,
}: PropsSkeletonTable) {
  return (
    <div className="space-y-3">
      <div className="flex gap-4 pb-3 border-b border-slate-200">
        {Array.from({ length: columnas }).map((_, i) => (
          <Skeleton key={i} className="h-4 flex-1" />
        ))}
      </div>
      {Array.from({ length: filas }).map((_, indiceFila) => (
        <div key={indiceFila} className="flex gap-4 py-3">
          {Array.from({ length: columnas }).map((_, indiceColumna) => (
            <Skeleton key={indiceColumna} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Placeholder de la grilla de cuatro KPIs que encabeza varias pantallas. */
export function SkeletonStats() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
      {Array.from({ length: 4 }).map((_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

export default Skeleton;

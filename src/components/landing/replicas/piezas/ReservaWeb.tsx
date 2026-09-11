import { ArrowRight, BedDouble, Sparkles } from "lucide-react";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Pieza estática de la página pública de reservas (src/app/h/[slug]/reservar)
 * para la landing: la tarjeta con la que el huésped ve UNA habitación
 * disponible con su precio y el botón para elegirla.
 *
 * ES LA TARJETA, NO UN DIBUJO DE ELLA. El JSX está copiado tal cual de
 * TarjetaOpcion en pasos.tsx —mismos wrappers, mismas clases, mismos iconos,
 * mismos textos— y lo único que cambia es que los datos son constantes en vez
 * de salir de opcionesPorTipo(). Si la tarjeta real cambia de aspecto, esto
 * tiene que cambiar con ella.
 *
 * LA IDENTIDAD ES LA DE LA PÁGINA PÚBLICA, NO LA DEL PANEL. Azul
 * primary-container sobre blanco, radios chicos de globals.css (rounded-2xl
 * son 12px, rounded-xl 8px, rounded-lg 4px), botón de ancho completo y alto de
 * dedo porque esa pantalla se usa desde el celular. No se "arregla" para que
 * parezca el panel: el punto es que se reconozca la página que el hotel le
 * manda a sus huéspedes.
 *
 * Es un server component a propósito: sin hooks, sin fetch, sin handlers. El
 * botón es inerte. La tarjeta no tiene prefijos responsive ni nada pegado al
 * viewport, así que no hay nada que traducir a contenedor.
 *
 * TARJETA y BOTON_PRIMARIO son las mismas cadenas que pasos.tsx define a nivel
 * de módulo. Ese archivo es "use client" y no las exporta, así que van
 * copiadas acá letra por letra.
 */

/* ─────────── DATOS DE EJEMPLO ─────────── */

/*
 * Los mismos de toda la landing: Hotel Los Álamos, una Doble para dos
 * personas, del 20 al 22 de septiembre de 2026. Los $ 84.000 por noche son el
 * precio dinámico que el sistema calcula con el hotel al 80 % de ocupación.
 *
 * El total sale de la misma regla que opcionesPorTipo() en contrato.ts:
 * `precio * noches`, sin más. La seña no aparece en esta tarjeta —el huésped
 * la ve recién en la confirmación, y la calcula el servidor—, y el recargo por
 * mascota tampoco: se suma después.
 *
 * `recomendada` va en true porque para dos personas la Doble es la de
 * capacidad más ajustada, que es exactamente lo que el servidor señala con
 * "La que mejor te queda". La descripción va en null: no todas las
 * habitaciones tienen y la tarjeta se ve completa sin ella.
 */

const MONEDA = "ARS";

const NOCHES: number = 2;

const OPCION = {
  tipo: "Doble",
  capacidad: 2,
  libres: 3,
  precioPorNoche: 84000,
  total: 84000 * NOCHES,
  recomendada: true,
  descripcion: null as string | null,
};

/* ─────────── CLASES COMPARTIDAS (copiadas de pasos.tsx) ─────────── */

const TARJETA =
  "bg-surface-container-lowest rounded-2xl border border-outline-variant shadow-sm";

const BOTON_PRIMARIO =
  "w-full inline-flex items-center justify-center gap-2 bg-primary-container hover:bg-primary " +
  "text-white font-bold py-4 px-6 rounded-xl transition-colors text-base " +
  "disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:bg-primary-container";

/* ─────────── LA PIEZA ─────────── */

export function PiezaReservaWeb() {
  const opcion = OPCION;
  const noches = NOCHES;

  return (
    <div className={`${TARJETA} p-5`}>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 shrink-0 grid place-items-center rounded-xl bg-surface-container">
          <BedDouble className="w-5 h-5 text-primary-container" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-on-surface">{opcion.tipo}</h3>
            {opcion.recomendada ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-primary bg-surface-container px-2 py-0.5 rounded-lg">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                La que mejor te queda
              </span>
            ) : null}
          </div>
          <p className="text-sm text-on-surface-variant mt-0.5">
            Hasta {opcion.capacidad}{" "}
            {opcion.capacidad === 1 ? "persona" : "personas"} ·{" "}
            {opcion.libres} {opcion.libres === 1 ? "disponible" : "disponibles"}
          </p>
          {opcion.descripcion ? (
            <p className="text-sm text-on-surface-variant mt-2 leading-relaxed">
              {opcion.descripcion}
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-outline-variant">
        <p className="text-2xl font-extrabold text-on-surface tracking-tight">
          {formatearMoneda(opcion.total, MONEDA)}
        </p>
        <p className="text-sm text-on-surface-variant">
          {noches} {noches === 1 ? "noche" : "noches"} ·{" "}
          {formatearMoneda(opcion.precioPorNoche, MONEDA)} por noche
        </p>

        <button type="button" className={`${BOTON_PRIMARIO} mt-4`}>
          Elegir esta habitación
          <ArrowRight className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

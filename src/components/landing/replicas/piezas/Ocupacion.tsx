import { Home } from "lucide-react";

/*
 * Pieza suelta para la landing: la tarjeta "Tasa de Ocupación" de
 * src/app/(panel)/analytics/page.tsx (la tercera de los cuatro KPIs del mes en
 * curso, líneas 833–846).
 *
 * NO ES UNA ILUSTRACIÓN DE LA TARJETA: ES LA TARJETA. El JSX está copiado tal
 * cual de la página real —mismos wrappers, mismas clases, mismo icono de
 * lucide, mismos textos— y lo único que cambia es que los datos son constantes
 * en vez de venir de GET /api/analytics/dashboard. La idea es que un dueño que
 * ya usa el sistema mire la landing y reconozca su tablero. Si la página real
 * cambia de aspecto, esto tiene que cambiar con ella.
 *
 * Es un server component a propósito: sin hooks, sin fetch, sin handlers.
 * Quedan afuera el skeleton (SkeletonStats) y el cartel de error, que no se
 * ven cuando el dueño entra y la pantalla ya cargó.
 *
 * La tarjeta no lleva prefijos responsive ni ancho propio: es una celda de la
 * grilla y ocupa lo que le dé el contenedor, así que dentro del marco de la
 * landing se estira sola a los 268px que le tocan.
 *
 * Por qué el pie dice el mes y no "14 de 20 habitaciones": el tablero real no
 * muestra el conteo de habitaciones ni la variación contra el mes anterior.
 * La tercera línea es `resumen.periodo`, la etiqueta que arma etiquetaPeriodo()
 * en src/app/api/analytics/_comun.ts ("Septiembre 2026", con la inicial en
 * mayúscula). Inventarle un renglón que la página no tiene rompería la regla
 * de que esto es la pantalla, no algo inspirado en ella.
 */

/* ─────────── DATOS DE EJEMPLO ─────────── */

/*
 * El mismo hotel de toda la landing, en septiembre de 2026. La tasa es la que
 * devuelve la API: un número que la tarjeta imprime seguido de "%", sin
 * formatear. Es la del MES (noches ocupadas sobre noches posibles), no la de
 * hoy: por eso no coincide exactamente con el 14 de 20 (70 %) que muestran
 * las piezas del día, y está bien que no coincida.
 */
const TASA_OCUPACION = 71;
const PERIODO = "Septiembre 2026";

export function PiezaOcupacion() {
  return (
    <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
      <div className="flex items-center justify-between">
        <div className="flex-1">
          <p className="text-sm text-slate-600 font-medium">Tasa de Ocupación</p>
          <p className="text-3xl font-bold text-blue-600">{TASA_OCUPACION}%</p>
          <p className="text-xs text-slate-500 mt-1">{PERIODO}</p>
        </div>
        <div className="bg-blue-100 p-3 rounded-xl">
          <Home className="w-8 h-8 text-blue-600" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

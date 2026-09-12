import { Calendar, Home, TrendingUp, X } from "lucide-react";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Réplica estática de la Lista de Precios
 * (src/app/(panel)/configuracion-precios/page.tsx) para la landing: "así se ve
 * el sistema".
 *
 * Es el JSX de la página real con el estado reemplazado por constantes: mismos
 * wrappers, mismas clases, mismos iconos y mismos textos. No hay hooks, ni
 * fetch, ni handlers: los botones y los inputs no hacen nada. Si la página
 * cambia de aspecto, esto tiene que cambiar con ella; si no, la landing muestra
 * una pantalla que el sistema ya no tiene.
 *
 * Vive adentro de un `@container`, no del viewport: por eso los prefijos
 * responsive son `@3xl:` donde la página dice `md:`.
 *
 * QUÉ SE MUESTRA. La página como la ve el dueño, con un rango de fechas ya
 * elegido. Es a propósito: sin fechas la tabla muestra el precio configurado y
 * nada más; con fechas trae el precio dinámico calculado (la flecha, la leyenda
 * "Precio dinámico calculado" y la marca en la barra del rango), que es lo que
 * la landing promete.
 *
 * QUÉ QUEDA AFUERA, y por qué:
 *   - La configuración masiva por capacidad: en su estado normal es una
 *     cabecera plegada con un botón "Configurar". Ocupa 100px para no decir
 *     nada de precios.
 *   - El tipo de cambio, la calculadora de vuelto y las columnas USD/BRL: salen
 *     de dos APIs externas y cambian todos los días; un número fijo acá sería
 *     una cotización inventada. Además, con ocho columnas la tabla no entra en
 *     1000px y el scroll horizontal la cortaría justo en el rango de precios.
 *     Es la misma vista que tiene un hotel que no cobra en ARS.
 *   - Los filtros (búsqueda y tipo): altura. La réplica tiene que entrar en una
 *     pantalla y la tabla importa más que el buscador.
 *   - El modal de edición, el skeleton, el error y los estados vacíos: no son la
 *     pantalla en su estado normal.
 *
 * LOS PRECIOS SALEN DE LA FÓRMULA DE VERDAD. Con fechas elegidas el backend
 * calcula cada precio con calcularPrecioDinamico() de src/lib/precios.ts:
 * mínimo + (máximo − mínimo) × (1 − disponibilidad). Acá la cuenta está
 * replicada, no importada: @/lib/precios arrastra drizzle y el schema de la
 * base, y si el marco que embebe esta réplica resulta ser un client component,
 * eso rompe el bundle del navegador. El resto de la landing dice "doble, rango
 * 60.000–90.000, al 80 % de ocupación cobra 84.000"; ese número tiene que salir
 * de esta misma cuenta o la landing se contradice.
 */

type Habitacion = {
  numero: number;
  tipo: string;
  /**
   * Precio fijo cargado en la habitación. Con fechas elegidas no se ve (la
   * tabla muestra el calculado), pero es lo que tiene guardado la fila.
   */
  precio: number;
  precioMinimo: number;
  precioMaximo: number;
  capacidad: number;
};

const MONEDA = "ARS";

/** El hotel tiene 20; acá van las primeras filas, el marco corta el resto. */
const TOTAL_HABITACIONES = 20;

const HABITACIONES: Habitacion[] = [
  { numero: 4, tipo: "Doble", precio: 75000, precioMinimo: 60000, precioMaximo: 90000, capacidad: 2 },
  { numero: 5, tipo: "Simple", precio: 52000, precioMinimo: 45000, precioMaximo: 65000, capacidad: 1 },
  { numero: 9, tipo: "Doble", precio: 75000, precioMinimo: 60000, precioMaximo: 90000, capacidad: 2 },
  { numero: 12, tipo: "Familiar", precio: 110000, precioMinimo: 95000, precioMaximo: 130000, capacidad: 4 },
  { numero: 15, tipo: "Suite", precio: 140000, precioMinimo: 120000, precioMaximo: 170000, capacidad: 2 },
];

/*
 * Fechas fijas, no `new Date()`: cualquier cosa que dependa del reloj se
 * renderiza distinto en el servidor y en el navegador. Un fin de semana largo
 * de octubre, para que el 80 % de ocupación sea creíble.
 */
const FECHA_CHECKIN = "2026-10-09";
const FECHA_CHECKOUT = "2026-10-11";

/** 80 % del hotel ocupado ⇒ tasa de disponibilidad 0,2. */
const OCUPACION = 0.8;
const TASA_DISPONIBILIDAD = 1 - OCUPACION;

/** La misma cuenta que calcularPrecioDinamico(), con los mismos nombres. */
function precioDinamico(precioMinimo: number, precioMaximo: number): number {
  const dinamico =
    precioMinimo + (precioMaximo - precioMinimo) * (1 - TASA_DISPONIBILIDAD);
  return Math.round(dinamico);
}

function plural(cantidad: number, singular: string, varios: string): string {
  return cantidad === 1 ? singular : varios;
}

const CLASE_CAMPO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent";

/**
 * La fila de una habitación, apilada, para el muestrario de la landing.
 *
 * Son las tres celdas reales de la tabla —nombre con su pill de tipo, el
 * precio calculado con la flecha y la leyenda, y el rango con su barra—
 * puestas una debajo de la otra en vez de en fila, porque en 268px de ancho
 * la fila no entra. Las clases de cada celda son las de la tabla; lo único
 * que cambia es que no hay <tr> alrededor.
 */
export function PiezaPrecio() {
  const hab = HABITACIONES[0]; // la 4, la doble de 60.000 a 90.000
  const precioActual = precioDinamico(hab.precioMinimo, hab.precioMaximo);
  const posicion =
    ((precioActual - hab.precioMinimo) / (hab.precioMaximo - hab.precioMinimo)) * 100;

  return (
    <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
      <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Home className="w-5 h-5 text-orange-500" aria-hidden="true" />
          <span className="font-medium text-slate-900">Habitación {hab.numero}</span>
        </div>
        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800 capitalize">
          {hab.tipo}
        </span>
      </div>

      <div className="px-6 py-4 border-b border-slate-200">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-slate-700">Precio ARS</span>
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-red-500" aria-label="Por encima del mínimo" />
            <span className="text-lg font-bold text-green-600">
              {formatearMoneda(precioActual, MONEDA)}
            </span>
          </div>
        </div>
        <p className="text-xs text-slate-500 mt-1 text-right">Precio dinámico calculado</p>
      </div>

      <div className="px-6 py-4">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-medium text-slate-700">Rango</span>
          <div className="text-slate-700">
            <span className="text-green-600">{formatearMoneda(hab.precioMinimo, MONEDA)}</span>
            <span className="mx-2 text-slate-400">-</span>
            <span className="text-red-600">{formatearMoneda(hab.precioMaximo, MONEDA)}</span>
          </div>
        </div>
        <div
          className="relative w-full bg-slate-200 rounded-full h-2 mt-2"
          title={`El precio vigente está al ${Math.round(posicion)}% del rango`}
        >
          <div className="bg-gradient-to-r from-green-500 to-red-500 h-2 w-full rounded-full" />
          <span
            className="absolute top-1/2 w-1 h-4 -translate-y-1/2 -translate-x-1/2 rounded-full bg-slate-800 ring-2 ring-white"
            style={{ left: `${posicion}%` }}
            aria-hidden="true"
          />
        </div>
      </div>
    </div>
  );
}

export function ReplicaPrecios() {
  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Selector de fechas para precios dinámicos */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="flex items-center gap-2 mb-4">
          <Calendar className="w-5 h-5 text-orange-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-slate-800">
            Calcular precios dinámicos
          </h2>
        </div>
        <p className="text-sm text-slate-600 mb-4">
          Elegí un rango de fechas para ver los precios calculados según la
          disponibilidad. Los precios aumentan cuando hay menos habitaciones libres.
        </p>
        <div className="grid grid-cols-1 @3xl:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="replica-precios-checkin"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Fecha check-in
            </label>
            {/*
             * La página real le pone `min` con el "hoy" del hotel; acá no,
             * porque "hoy" cambia entre servidor y navegador.
             */}
            <input
              id="replica-precios-checkin"
              type="date"
              defaultValue={FECHA_CHECKIN}
              readOnly
              className={CLASE_CAMPO}
            />
          </div>
          <div>
            <label
              htmlFor="replica-precios-checkout"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Fecha check-out
            </label>
            <input
              id="replica-precios-checkout"
              type="date"
              defaultValue={FECHA_CHECKOUT}
              readOnly
              className={CLASE_CAMPO}
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              className="w-full px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-all duration-200 flex items-center justify-center gap-2"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              Limpiar fechas
            </button>
          </div>
        </div>
      </section>

      {/* Lista de habitaciones */}
      <section className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
            <Home className="w-6 h-6 text-orange-600" aria-hidden="true" />
            Habitaciones ({TOTAL_HABITACIONES})
          </h3>
        </div>

        <div className="overflow-x-auto">
          {/*
            Las celdas van con px-4 y no con el px-6 de la página. Es la
            única clase cambiada en toda la réplica, y por medida: la tabla
            con px-6 mide 757px y el área de contenido de la ventana, 711;
            se cortaba en "Capaci…". Con px-4 mide 677 y entra entera. Ocho
            píxeles menos de aire por celda no se notan; una columna cortada
            por la mitad, sí.
          */}
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-4 py-4 text-left text-sm font-medium text-slate-700">
                  Habitación
                </th>
                <th className="px-4 py-4 text-left text-sm font-medium text-slate-700">
                  Tipo
                </th>
                <th className="px-4 py-4 text-right text-sm font-medium text-slate-700">
                  Precio {MONEDA}
                </th>
                <th className="px-4 py-4 text-right text-sm font-medium text-slate-700">
                  Rango de precios
                </th>
                <th className="px-4 py-4 text-center text-sm font-medium text-slate-700">
                  Capacidad
                </th>
                {/*
                  La columna "Acciones" (el lápiz de editar) no está: en la
                  ventana de la landing el contenido mide 776px y la tabla
                  entera mide 864; sin esa columna entra. Es la única columna
                  que no informa nada, y así se ve la fila completa —precio,
                  rango, capacidad— en vez de cortada en "Capaci".
                */}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {HABITACIONES.map((hab) => {
                // Con fechas elegidas la página muestra `precioCalculado`, que
                // el backend arma con esta misma cuenta.
                const precioActual = precioDinamico(hab.precioMinimo, hab.precioMaximo);

                // Todas las habitaciones de ejemplo tienen rango cargado, así
                // que la rama "Sin rango configurado" de la página no aparece.
                const posicion = Math.min(
                  100,
                  Math.max(
                    0,
                    ((precioActual - hab.precioMinimo) /
                      (hab.precioMaximo - hab.precioMinimo)) *
                      100,
                  ),
                );

                return (
                  <tr
                    key={hab.numero}
                    className="hover:bg-slate-50 transition-colors duration-200"
                  >
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-2">
                        <Home className="w-5 h-5 text-orange-500" aria-hidden="true" />
                        <span className="font-medium text-slate-900">
                          Habitación {hab.numero}
                        </span>
                      </div>
                    </td>

                    <td className="px-4 py-4">
                      <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800 capitalize">
                        {hab.tipo}
                      </span>
                    </td>

                    <td className="px-4 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {/*
                         * Al 80 % el precio siempre está por encima del mínimo:
                         * la flecha para abajo de la página (precio en el piso
                         * del rango) no se da con estos datos.
                         */}
                        <TrendingUp
                          className="w-4 h-4 text-red-500"
                          aria-label="Por encima del mínimo"
                        />
                        <span className="text-lg font-bold text-green-600">
                          {formatearMoneda(precioActual, MONEDA)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">Precio dinámico calculado</p>
                    </td>

                    <td className="px-4 py-4 text-right">
                      <div>
                        <div className="text-sm text-slate-700">
                          <span className="text-green-600">
                            {formatearMoneda(hab.precioMinimo, MONEDA)}
                          </span>
                          <span className="mx-2 text-slate-400">-</span>
                          <span className="text-red-600">
                            {formatearMoneda(hab.precioMaximo, MONEDA)}
                          </span>
                        </div>
                        <div
                          className="relative w-full bg-slate-200 rounded-full h-2 mt-2"
                          title={`El precio vigente está al ${Math.round(posicion)}% del rango`}
                        >
                          <div className="bg-gradient-to-r from-green-500 to-red-500 h-2 w-full rounded-full" />
                          <span
                            className="absolute top-1/2 w-1 h-4 -translate-y-1/2 -translate-x-1/2 rounded-full bg-slate-800 ring-2 ring-white"
                            style={{ left: `${posicion}%` }}
                            aria-hidden="true"
                          />
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-4 text-center">
                      <span className="text-sm text-slate-700">
                        {hab.capacidad} {plural(hab.capacidad, "persona", "personas")}
                      </span>
                    </td>

                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

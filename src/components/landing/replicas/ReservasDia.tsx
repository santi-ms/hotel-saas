import {
  ArrowLeft,
  CircleCheckBig,
  Clock,
  CreditCard,
  DollarSign,
  History,
  House,
  Printer,
  User,
  Users,
  X,
} from "lucide-react";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Réplica estática de src/app/(panel)/reservas-dia/page.tsx para la landing.
 *
 * NO ES UNA ILUSTRACIÓN DE LA PANTALLA: ES LA PANTALLA. El JSX de la grilla
 * está copiado tal cual de la página real —mismos wrappers, mismas clases,
 * mismos iconos, mismos textos— y lo único que cambia es que los datos son
 * constantes en vez de venir de la API. La idea es que un dueño que ya usa el
 * sistema mire la landing y reconozca su tablero, no algo "inspirado" en él.
 * Si la página real cambia de aspecto, esto tiene que cambiar con ella.
 *
 * Es un server component a propósito: sin hooks, sin fetch, sin handlers. Los
 * botones son inertes. Lo que no se ve en el estado normal de la página con
 * datos cargados queda afuera: el formulario de alta, el skeleton, el estado
 * vacío, el cartel de error, los diálogos (confirmación de checkout y de
 * cancelación, historial, forma de pago, instrucciones de impresión) y el
 * ticket. Ninguno se muestra cuando el recepcionista entra y mira el día.
 *
 * LOS PREFIJOS RESPONSIVE SON DE CONTENEDOR, NO DE VIEWPORT. La réplica vive
 * adentro de un marco con `@container` que puede medir 1000px en una ventana
 * de 1400, así que `sm:` → `@2xl:`, `md:` → `@3xl:`, `lg:` → `@5xl:`,
 * `xl:` → `@7xl:`. El `2xl:` (96rem) de la grilla no tiene equivalente con
 * nombre y va como `@min-[96rem]:`.
 *
 * LAS FECHAS VAN YA FORMATEADAS. La página las pasa por fechaCorta() de
 * TicketTermico, que es un módulo "use client" y no se puede importar desde
 * acá. Como el formato es dd/mm/aaaa y las fechas son fijas, se escriben así
 * directamente. La moneda sí usa el helper compartido: es el mismo "$ 186.000"
 * que ve el hotel.
 */

/* ─────────── DATOS DE EJEMPLO ─────────── */

/*
 * Los mismos de toda la landing (María G. en la 4, Carlos R. en la 9, la
 * familia Sosa en la 12, la 5 libre). El tablero es del jueves 11 de
 * septiembre de 2026.
 *
 * `formaPago` lleva los valores REALES que guarda el backend, porque la
 * tarjeta los muestra crudos: "Seña Pendiente" es lo que escribe
 * PATCH /actualizar-sena y las reservas web con seña, y "efectivo" es una de
 * las tres formas cobradas. Con "Seña Pendiente" la página pinta el badge en
 * ámbar y ofrece "Marcar como pagado"; con "efectivo" lo pinta en verde y no.
 * El tipo de habitación también va crudo ("estándar", en minúscula y con
 * tilde) porque así lo guarda agregar-habitacion y así lo imprime la tarjeta.
 */

type ReservaEjemplo = {
  huesped: string;
  /** dd/mm/aaaa, como lo devuelve fechaCorta(). */
  checkin: string;
  checkout: string;
  personas: number;
  total: number;
  seña: number;
  formaPago: string;
};

type HabitacionEjemplo = {
  numero: number;
  tipo: string;
  capacidad: number;
  reserva: ReservaEjemplo | null;
};

const MONEDA = "ARS";

const HABITACIONES: HabitacionEjemplo[] = [
  {
    numero: 4,
    tipo: "estándar",
    capacidad: 2,
    reserva: {
      huesped: "María G.",
      checkin: "12/09/2026",
      checkout: "15/09/2026",
      personas: 2,
      total: 186000,
      seña: 60000,
      formaPago: "Seña Pendiente",
    },
  },
  {
    numero: 5,
    tipo: "estándar",
    capacidad: 2,
    reserva: null,
  },
  {
    numero: 9,
    tipo: "confort",
    capacidad: 2,
    reserva: {
      huesped: "Carlos R.",
      checkin: "10/09/2026",
      checkout: "13/09/2026",
      personas: 1,
      total: 174000,
      seña: 0,
      formaPago: "efectivo",
    },
  },
  {
    numero: 12,
    tipo: "suite",
    capacidad: 4,
    reserva: {
      huesped: "Familia Sosa",
      checkin: "11/09/2026",
      checkout: "14/09/2026",
      personas: 4,
      total: 248000,
      seña: 80000,
      formaPago: "Seña Pendiente",
    },
  },
];

/* ─────────── AYUDAS (copiadas de la página) ─────────── */

/** Misma regla que la página: se mira la palabra, no la cadena entera. */
function pagoPendiente(formaPago: string): boolean {
  return formaPago.toLowerCase().includes("pendiente");
}

function IconoPago({ formaPago }: { formaPago: string }) {
  const f = formaPago.toLowerCase();
  if (f.includes("efectivo")) return <DollarSign className="w-4 h-4" />;
  if (f.includes("tarjeta") || f.includes("transferencia")) {
    return <CreditCard className="w-4 h-4" />;
  }
  return <Clock className="w-4 h-4" />;
}

/* ─────────── BARRA SUPERIOR ─────────── */

/*
 * Lo que la página inyecta en el header con <AccionesTopbar>: el selector de
 * fecha y el botón de alta. Va aparte para que el marco lo ubique en su
 * cabecera, que es donde lo ve el usuario. El input es de solo lectura con la
 * fecha del tablero fija: sin onChange no hay nada que cambiar.
 */
export function AccionesReservasDia() {
  return (
    <>
      <label htmlFor="replica-fecha-tablero" className="sr-only">
        Fecha del tablero
      </label>
      <input
        id="replica-fecha-tablero"
        type="date"
        defaultValue="2026-09-11"
        readOnly
        className="bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
      />
      <button
        type="button"
        className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          add
        </span>
        Nueva Reserva
      </button>
    </>
  );
}

/* ─────────── PANTALLA ─────────── */

/*
 * Se muestra la vista del dueño (con "Cancelar Reserva"), que es quien lee
 * la landing. Todas las reservas están activas porque /api/reservas/dia no
 * devuelve canceladas y el checkout las saca del tablero al confirmarse: en
 * un día normal no hay otro estado para ver.
 */
export function ReplicaReservasDia() {
  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* ─────────── GRILLA ─────────── */}
      <div className="grid grid-cols-1 @2xl:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-4 @min-[96rem]:grid-cols-5 gap-4">
        {HABITACIONES.map((hab) => {
          const datos = hab.reserva;
          const ocupada = Boolean(datos);

          return (
            <div
              key={hab.numero}
              className={`relative overflow-hidden rounded-2xl shadow-lg border transition-all duration-300 hover:shadow-xl hover:scale-105 ${
                ocupada
                  ? "bg-gradient-to-br from-red-50 to-red-100 border-red-200"
                  : "bg-gradient-to-br from-emerald-50 to-emerald-100 border-emerald-200"
              }`}
            >
              <span
                className={`absolute top-3 right-3 w-3 h-3 rounded-full ${
                  ocupada ? "bg-red-500" : "bg-emerald-500"
                }`}
                aria-hidden="true"
              />

              <div className="p-5">
                <div className="flex items-center gap-2 mb-4">
                  <div
                    className={`p-2 rounded-lg ${
                      ocupada ? "bg-red-600" : "bg-emerald-600"
                    }`}
                  >
                    <House className="w-4 h-4 text-white" />
                  </div>
                  <h3 className="font-bold text-lg text-slate-800">
                    Hab. {hab.numero}
                  </h3>
                </div>

                {datos ? (
                  <div className="space-y-3">
                    <div className="bg-white/60 backdrop-blur-sm rounded-lg p-3">
                      <div className="flex items-center gap-2 mb-2">
                        <User className="w-4 h-4 text-slate-600" />
                        <span className="font-medium text-slate-800">
                          {datos.huesped}
                        </span>
                      </div>

                      <div className="space-y-1 text-sm text-slate-600">
                        <div>Check-in: {datos.checkin}</div>
                        <div>Check-out: {datos.checkout}</div>
                        <div className="flex items-center gap-1">
                          <Users className="w-3 h-3" />
                          {datos.personas} persona
                          {datos.personas !== 1 ? "s" : ""}
                        </div>
                        <div className="font-semibold text-slate-800">
                          {formatearMoneda(datos.total, MONEDA)}
                        </div>
                        {datos.seña > 0 && (
                          <div className="flex items-center gap-1 text-amber-600 font-medium mt-1">
                            <Clock className="w-3 h-3" />
                            <span>
                              Seña: {formatearMoneda(datos.seña, MONEDA)}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 mt-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                            pagoPendiente(datos.formaPago)
                              ? "text-amber-600 bg-amber-50"
                              : "text-emerald-600 bg-emerald-50"
                          }`}
                        >
                          <IconoPago formaPago={datos.formaPago} />
                          {datos.formaPago}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                          Activa
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        className="w-full bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                      >
                        <Printer className="w-4 h-4" />
                        Imprimir Ticket
                      </button>

                      {pagoPendiente(datos.formaPago) && (
                        <button
                          type="button"
                          className="w-full bg-amber-500 hover:bg-amber-600 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200"
                        >
                          Marcar como pagado
                        </button>
                      )}

                      <button
                        type="button"
                        className="w-full bg-slate-800 hover:bg-slate-900 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                      >
                        <CircleCheckBig className="w-4 h-4" />
                        Checkout
                      </button>

                      <button
                        type="button"
                        className="w-full bg-red-600 hover:bg-red-700 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                      >
                        <X className="w-4 h-4" />
                        Cancelar Reserva
                      </button>

                      <button
                        type="button"
                        className="w-full bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                        aria-label={`Ver historial de la reserva de la habitación ${hab.numero}`}
                      >
                        <History className="w-4 h-4" />
                        Ver historial
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-8">
                    <div className="bg-emerald-600 w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3">
                      <CircleCheckBig className="w-6 h-6 text-white" />
                    </div>
                    <p className="text-emerald-700 font-medium">Disponible</p>
                    <p className="text-emerald-700/70 text-xs mt-1">
                      {hab.tipo} · {hab.capacidad} personas
                    </p>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className="inline-flex items-center gap-2 text-slate-600 hover:text-slate-800 transition-colors duration-200"
      >
        <ArrowLeft className="w-4 h-4" />
        Volver atrás
      </button>
    </div>
  );
}

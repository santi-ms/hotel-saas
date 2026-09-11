import {
  BarChart3,
  Clock,
  Coffee,
  CreditCard,
  DollarSign,
  Edit3,
  ExternalLink,
  Home,
  Minus,
  Plus,
  Printer,
  Save,
  Trash2,
  TrendingUp,
  XCircle,
} from "lucide-react";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Réplica estática de src/app/(panel)/registrar-pedido/page.tsx para la
 * landing: la caja del restobar con un pedido a medio cargar y los pedidos del
 * día ya registrados.
 *
 * NO ES UNA ILUSTRACIÓN DE LA PANTALLA: ES LA PANTALLA. El JSX está copiado
 * tal cual de la página real —mismos wrappers, mismas clases, mismos iconos,
 * mismos textos— y lo único que cambia es que el estado y los datos son
 * constantes en vez de venir de React y de la API. Un dueño que ya usa el
 * sistema tiene que mirar esto y reconocer su caja, no algo "parecido". Si la
 * página real cambia de aspecto, esto tiene que cambiar con ella.
 *
 * Es un server component a propósito: sin hooks, sin fetch, sin handlers. Los
 * botones son inertes y los campos van con defaultValue y readOnly. Lo que no
 * se ve en el estado normal de la página con datos queda afuera: el cartel de
 * "Editando pedido", el desplegable del autocompletado (sólo existe mientras
 * se está tecleando una descripción), el aviso de catálogo no disponible, el
 * skeleton, el estado vacío, el cartel de error, los diálogos (confirmación de
 * baja, cobro, instrucciones de impresión) y el ticket térmico, que es un
 * portal a <body> y sale por @media print. Ninguno está en pantalla cuando la
 * recepción abre la caja y carga un pedido.
 *
 * SE MUESTRA LA VISTA DEL DUEÑO, que es quien lee la landing: con las tres
 * tarjetas de resumen del día, "Pedidos del Día" como título de la tabla y la
 * columna "Fecha" (fecha arriba, hora abajo). El empleado ve lo mismo sin las
 * tarjetas y con la columna "Hora".
 *
 * LOS PREFIJOS RESPONSIVE SON DE CONTENEDOR, NO DE VIEWPORT. La réplica vive
 * adentro de un marco con `@container` que puede medir 1000px en una ventana
 * de 1400, así que `sm:` → `@2xl:` y `md:` → `@3xl:`. La página no usa `lg:`
 * ni `xl:`.
 *
 * LA FECHA Y LA HORA VAN YA FORMATEADAS. La página las pasa por fechaCorta() y
 * horaCorta() de TicketTermico, que es un módulo "use client" y no se puede
 * importar desde acá. Como el formato es dd/mm/aaaa y HH:mm y los valores son
 * fijos, se escriben así directamente. La moneda sí usa el helper compartido:
 * es el mismo "$ 18.400" que ve el hotel.
 */

/* ─────────── DATOS DE EJEMPLO ─────────── */

/*
 * Los mismos de toda la landing: el jueves 11 de septiembre de 2026 en el
 * Hotel Los Álamos. La recepción está cargando el pedido de María G. (Hab. 4)
 * y ya registró el desayuno de Carlos R. (Hab. 9, cobrado en efectivo) y el
 * almuerzo de la familia Sosa (Hab. 12, a la cuenta de la habitación).
 *
 * Los nombres de los huéspedes no aparecen en esta pantalla: la caja del
 * restobar trabaja por número de habitación, y la tabla no tiene columna de
 * huésped. Quedan acá como referencia para que los datos cierren con el resto
 * de la landing.
 *
 * "A la cuenta de la habitación" en el vocabulario de la página es un pedido
 * PENDIENTE: se guarda con "Guardar Pendiente", la tabla lo pinta en ámbar,
 * no muestra forma de pago y ofrece el botón de cobrar. Se cobra en el checkout
 * o desde acá.
 */

const MONEDA = "ARS";

const dinero = (valor: number) => formatearMoneda(valor, MONEDA);

/** Una línea del carrito, con los mismos campos que FilaItem en la página. */
type FilaItem = { clave: string; descripcion: string; cantidad: number; precio: number };

/** El pedido a medio cargar: María G., Hab. 4. */
const ITEMS: FilaItem[] = [
  { clave: "fila-1", descripcion: "Milanesa", cantidad: 2, precio: 8000 },
  { clave: "fila-2", descripcion: "Agua 500", cantidad: 1, precio: 2400 },
];

const HABITACION = "4";

/** Misma cuenta que hace la página: 2 × 8.000 + 1 × 2.400 = 18.400. */
const TOTAL = ITEMS.reduce((suma, item) => suma + item.cantidad * item.precio, 0);

const FORMAS_DE_PAGO = ["efectivo", "tarjeta", "transferencia"] as const;

type ItemPedido = { descripcion: string; cantidad: number; precio: number };

/**
 * Un pedido del día, con los nombres de `PedidoSerializado` (snake_case,
 * `habitacion_id` es el NÚMERO de habitación) para que el JSX de la tabla sea
 * el mismo que el de la página. La fecha y la hora ya vienen formateadas.
 */
type PedidoEjemplo = {
  id: string;
  items: ItemPedido[];
  monto: number;
  habitacion_id: number | null;
  externo: boolean;
  forma_pago: string | null;
  estado: "PAGADO" | "PENDIENTE";
  /** dd/mm/aaaa, como lo devuelve fechaCorta(). */
  fecha: string;
  /** HH:mm, como lo devuelve horaCorta(). */
  hora: string;
};

const PEDIDOS: PedidoEjemplo[] = [
  {
    // Carlos R., Hab. 9: 2 × 1.800 + 2 × 2.500 = 8.600, cobrado en efectivo.
    id: "pedido-hab-9",
    items: [
      { descripcion: "Café", cantidad: 2, precio: 1800 },
      { descripcion: "Medialunas", cantidad: 2, precio: 2500 },
    ],
    monto: 8600,
    habitacion_id: 9,
    externo: false,
    forma_pago: "efectivo",
    estado: "PAGADO",
    fecha: "11/09/2026",
    hora: "08:42",
  },
  {
    // Familia Sosa, Hab. 12: 4.500 + 6.500 = 11.000, a la cuenta de la habitación.
    id: "pedido-hab-12",
    items: [
      { descripcion: "Cerveza", cantidad: 1, precio: 4500 },
      { descripcion: "Ensalada", cantidad: 1, precio: 6500 },
    ],
    monto: 11000,
    habitacion_id: 12,
    externo: false,
    forma_pago: null,
    estado: "PENDIENTE",
    fecha: "11/09/2026",
    hora: "13:20",
  },
];

/* Las tres tarjetas del dueño, con la misma cuenta que hace la página. */
const INGRESOS_DEL_DIA = PEDIDOS.reduce((suma, pedido) => suma + pedido.monto, 0);
const PEDIDOS_EXTERNOS = PEDIDOS.filter((pedido) => pedido.externo).length;

/* ─────────── PIEZAS DE LA TABLA (copiadas de la página) ─────────── */

function IconoFormaPago({ formaPago }: { formaPago: string }) {
  if (formaPago.includes("efectivo")) return <DollarSign className="w-4 h-4" aria-hidden="true" />;
  if (formaPago.includes("tarjeta")) return <CreditCard className="w-4 h-4" aria-hidden="true" />;
  return <Clock className="w-4 h-4" aria-hidden="true" />;
}

/*
 * La página tiene además la rama CANCELADO (gris). Acá no está porque un
 * pedido cancelado no aparece en un día normal de caja y el tipo de `estado`
 * no lo admite: si se agrega, TypeScript avisa.
 */
function BadgeEstado({ estado }: { estado: PedidoEjemplo["estado"] }) {
  if (estado === "PAGADO") {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-700">
        Pagado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
      Pendiente
    </span>
  );
}

/* ─────────── BARRA SUPERIOR ─────────── */

/*
 * Lo que la página inyecta en el header con <AccionesTopbar>: el botón que
 * abre y cierra el formulario. Con el formulario abierto —que es el estado de
 * la réplica— dice "Cancelar" con la cruz; cerrado diría "Nuevo Pedido" con el
 * más. Va aparte para que el marco lo ubique en su cabecera.
 */
export function AccionesRestobar() {
  return (
    <>
      <button
        type="button"
        className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          close
        </span>
        Cancelar
      </button>
    </>
  );
}

/* ─────────── PANTALLA ─────────── */

/**
 * El cuadro violeta del total, tal cual lo dibuja el formulario.
 *
 * Exportado como pieza suelta para el muestrario de la landing: "Total del
 * Pedido: $ 18.400" es la línea que cierra la historia del pedido de la 4, y
 * sola, en ese violeta, ya se reconoce como el restobar.
 */
export function TotalDelPedido({ className = "" }: { className?: string }) {
  return (
    <div className={`${className} bg-purple-50 border border-purple-200 rounded-xl p-4`.trim()}>
      <div className="flex justify-between items-center gap-4">
        <span className="text-lg font-semibold text-purple-800">Total del Pedido:</span>
        <span className="text-2xl font-bold text-purple-700">{dinero(TOTAL)}</span>
      </div>
    </div>
  );
}

export function ReplicaRestobar() {
  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* ─── Formulario ─── */}
      <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-slate-800">Items del Pedido</h3>
            <button
              type="button"
              className="flex items-center gap-2 px-4 py-2 bg-green-500 hover:bg-green-600 text-white rounded-lg transition-colors duration-200"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Agregar Item
            </button>
          </div>

          <div className="space-y-4">
            {ITEMS.map((item) => (
              <div key={item.clave} className="bg-slate-50 rounded-xl p-4 border border-slate-200">
                <div className="grid grid-cols-1 @3xl:grid-cols-12 gap-4 items-center">
                  <div className="@3xl:col-span-5 relative">
                    <label
                      htmlFor={`replica-pedido-descripcion-${item.clave}`}
                      className="block text-sm font-medium text-slate-700 mb-1"
                    >
                      Descripción *
                      {/* Se ve siempre que el catálogo de bebidas cargó, que es lo normal. */}
                      <span className="text-xs text-slate-500 ml-2 font-normal">
                        (autocompletado desde stock)
                      </span>
                    </label>
                    <div className="relative">
                      <input
                        id={`replica-pedido-descripcion-${item.clave}`}
                        type="text"
                        placeholder="Ej: Hamburguesa completa o buscar bebida..."
                        defaultValue={item.descripcion}
                        readOnly
                        className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent placeholder-slate-400"
                      />
                    </div>
                  </div>

                  <div className="@3xl:col-span-2">
                    <label
                      htmlFor={`replica-pedido-cantidad-${item.clave}`}
                      className="block text-sm font-medium text-slate-700 mb-1"
                    >
                      Cantidad
                    </label>
                    <input
                      id={`replica-pedido-cantidad-${item.clave}`}
                      type="number"
                      min="1"
                      step="1"
                      defaultValue={item.cantidad}
                      readOnly
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                    />
                  </div>

                  <div className="@3xl:col-span-2">
                    <label
                      htmlFor={`replica-pedido-precio-${item.clave}`}
                      className="block text-sm font-medium text-slate-700 mb-1"
                    >
                      Precio c/u
                    </label>
                    <input
                      id={`replica-pedido-precio-${item.clave}`}
                      type="number"
                      min="0"
                      step="0.01"
                      defaultValue={item.precio}
                      readOnly
                      className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
                    />
                  </div>

                  <div className="@3xl:col-span-2">
                    <span className="block text-sm font-medium text-slate-700 mb-1">Subtotal</span>
                    <div className="bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-green-700 font-semibold">
                      {dinero(item.cantidad * item.precio)}
                    </div>
                  </div>

                  <div className="@3xl:col-span-1 flex justify-center">
                    {/* Con más de una línea, todas tienen el botón de sacarla. */}
                    <button
                      type="button"
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200"
                      title="Eliminar item"
                      aria-label="Eliminar item"
                    >
                      <Minus className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <TotalDelPedido className="mt-6" />
        </div>

        <div className="grid grid-cols-1 @3xl:grid-cols-2 gap-6 mb-6">
          <div>
            <label
              htmlFor="replica-pedido-habitacion"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Habitación (opcional)
            </label>
            <div className="relative">
              <Home
                className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="replica-pedido-habitacion"
                type="number"
                min="1"
                step="1"
                placeholder="Número de habitación"
                defaultValue={HABITACION}
                readOnly
                className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent placeholder-slate-400"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="replica-pedido-forma-pago"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Forma de pago
            </label>
            {/*
              Sin elegir todavía: el pedido va a la cuenta de la habitación con
              "Guardar Pendiente", que no necesita forma de pago.
            */}
            <select
              id="replica-pedido-forma-pago"
              defaultValue=""
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
            >
              <option value="">Seleccionar forma de pago</option>
              {FORMAS_DE_PAGO.map((forma) => (
                <option key={forma} value={forma}>
                  {forma.charAt(0).toUpperCase() + forma.slice(1)}
                </option>
              ))}
              <option value="pendiente">Pendiente</option>
            </select>
          </div>

          <div className="flex items-center">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                defaultChecked={false}
                readOnly
                className="w-5 h-5 text-purple-600 bg-slate-50 border-slate-300 rounded focus:ring-purple-500 focus:ring-2"
              />
              <span className="flex items-center gap-2">
                <ExternalLink className="w-5 h-5 text-slate-600" aria-hidden="true" />
                <span className="text-sm font-medium text-slate-700">Pedido Externo</span>
              </span>
            </label>
          </div>
        </div>

        <div className="flex flex-col @2xl:flex-row flex-wrap gap-3">
          <button
            type="button"
            className="flex items-center justify-center gap-2 bg-purple-600 hover:bg-purple-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
          >
            <Save className="w-5 h-5" aria-hidden="true" />
            Registrar Pedido
          </button>

          <button
            type="button"
            className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
          >
            <Printer className="w-5 h-5" aria-hidden="true" />
            Registrar e Imprimir
          </button>

          <button
            type="button"
            className="flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            title="Guarda el pedido sin cobrar (queda pendiente)"
          >
            <Clock className="w-5 h-5" aria-hidden="true" />
            Guardar Pendiente
          </button>

          <button
            type="button"
            className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            title="Imprimir ticket sin registrar (vista previa)"
          >
            <Printer className="w-5 h-5" aria-hidden="true" />
            Vista Previa / Imprimir
          </button>

          <button
            type="button"
            className="flex items-center justify-center gap-2 bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-3 rounded-xl font-medium transition-all duration-200"
          >
            <XCircle className="w-5 h-5" aria-hidden="true" />
            Cancelar
          </button>
        </div>
      </div>

      {/* ─── Resumen del día (sólo dueño) ─── */}
      <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="grid grid-cols-1 @3xl:grid-cols-3 gap-6">
          <div className="bg-gradient-to-r from-purple-50 to-purple-100 p-4 rounded-xl">
            <div className="flex items-center gap-3">
              <Coffee className="w-8 h-8 text-purple-600" aria-hidden="true" />
              <div>
                <p className="text-sm text-purple-600 font-medium">Total Pedidos</p>
                <p className="text-2xl font-bold text-purple-700">{PEDIDOS.length}</p>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-r from-green-50 to-green-100 p-4 rounded-xl">
            <div className="flex items-center gap-3">
              <TrendingUp className="w-8 h-8 text-green-600" aria-hidden="true" />
              <div>
                <p className="text-sm text-green-600 font-medium">Total Ingresos</p>
                <p className="text-2xl font-bold text-green-700">{dinero(INGRESOS_DEL_DIA)}</p>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-r from-blue-50 to-blue-100 p-4 rounded-xl">
            <div className="flex items-center gap-3">
              <BarChart3 className="w-8 h-8 text-blue-600" aria-hidden="true" />
              <div>
                <p className="text-sm text-blue-600 font-medium">Pedidos Externos</p>
                <p className="text-2xl font-bold text-blue-700">{PEDIDOS_EXTERNOS}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Pedidos del día ─── */}
      <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
            <Coffee className="w-6 h-6 text-purple-600" aria-hidden="true" />
            Pedidos del Día ({PEDIDOS.length})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Items</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Total</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                  Habitación
                </th>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                  Forma de Pago
                </th>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Estado</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Tipo</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Fecha</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {PEDIDOS.map((pedido) => {
                // Misma regla que la página: la forma de pago se muestra sólo
                // en los pedidos cobrados; en los pendientes va un guion.
                const formaPago = (pedido.forma_pago ?? "").trim().toLowerCase();
                const muestraFormaPago = pedido.estado === "PAGADO" && formaPago !== "";

                return (
                  <tr key={pedido.id} className="hover:bg-slate-50 transition-colors duration-200">
                    <td className="px-6 py-4">
                      <div className="space-y-1">
                        {pedido.items.map((item, indice) => (
                          <div key={`${pedido.id}-${indice}`} className="text-sm">
                            <span className="font-medium text-slate-900">
                              {item.cantidad}x {item.descripcion}
                            </span>
                            <span className="text-slate-500 ml-2">({dinero(item.precio)} c/u)</span>
                          </div>
                        ))}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-lg font-bold text-green-600">{dinero(pedido.monto)}</span>
                    </td>
                    <td className="px-6 py-4">
                      {pedido.habitacion_id ? (
                        <div className="flex items-center gap-1 text-sm text-slate-600">
                          <Home className="w-4 h-4" aria-hidden="true" />
                          {pedido.habitacion_id}
                        </div>
                      ) : (
                        <span className="text-sm text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {muestraFormaPago ? (
                          <>
                            <IconoFormaPago formaPago={formaPago} />
                            <span className="text-sm text-slate-700 capitalize">
                              {pedido.forma_pago}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm text-slate-400 italic">-</span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <BadgeEstado estado={pedido.estado} />
                    </td>
                    <td className="px-6 py-4">
                      {pedido.externo ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          Externo
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium bg-purple-100 text-purple-700">
                          <Home className="w-3 h-3" aria-hidden="true" />
                          Interno
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <div>
                        <span className="text-sm text-slate-700">{pedido.fecha}</span>
                        <div className="text-xs text-slate-500 mt-1">{pedido.hora}</div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {pedido.estado !== "PAGADO" && (
                          <button
                            type="button"
                            className="p-2 text-amber-700 hover:bg-amber-50 rounded-lg transition-colors duration-200"
                            title="Cobrar pedido"
                            aria-label="Cobrar pedido"
                          >
                            <DollarSign className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors duration-200"
                          title="Imprimir ticket"
                          aria-label="Imprimir ticket"
                        >
                          <Printer className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors duration-200"
                          title="Editar pedido"
                          aria-label="Editar pedido"
                        >
                          <Edit3 className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200"
                          title="Eliminar pedido"
                          aria-label="Eliminar pedido"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

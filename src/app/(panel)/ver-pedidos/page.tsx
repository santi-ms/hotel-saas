"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Calendar,
  CircleAlert,
  Clock,
  Coffee,
  CreditCard,
  DollarSign,
  Edit3,
  ExternalLink,
  Filter,
  Home,
  LoaderCircle,
  MapPin,
  PieChart,
  Printer,
  Search,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Modal } from "@/components/Modal";
import { SkeletonStats, SkeletonTable } from "@/components/Skeleton";
import TicketTermico, {
  fechaCorta,
  fechaHoraCorta,
  horaCorta,
  numeroCorto,
  type PedidoImprimible,
} from "@/components/TicketTermico";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { formatearYMD, hoyEn } from "@/lib/fechas";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Histórico completo de pedidos. Port de src/VerPedidos.jsx (664 líneas).
 *
 * Se conserva todo lo que hacía el original: las cuatro tarjetas de KPIs sobre
 * el histórico entero, los dos paneles de distribución, los cinco filtros en el
 * cliente, la tabla item por item, la impresión del ticket térmico, la edición
 * que redirige a Registrar Pedido, la baja con confirmación y el botón verde de
 * Exportar CSV en la barra superior.
 *
 * ────────── LO QUE CAMBIA RESPECTO DEL ORIGINAL ──────────
 *
 * 1. EL BUG DEL CAMPO `detalle`. El original filtraba por texto y armaba la
 *    columna Detalle del CSV con `pedido.detalle`, un campo que la API no
 *    devolvía nunca: la búsqueda por texto no encontraba jamás un consumo y el
 *    CSV salía con "N/A" en toda la columna. Ahora los items vienen en `items[]`
 *    (ver conItems() en src/app/api/pedidos/_lib.ts) y de ahí salen las dos
 *    cosas. `detalle` sigue existiendo en la base como compatibilidad, pero esta
 *    pantalla ya no lo mira.
 *
 * 2. CSV BIEN FORMADO. Se escapan comas y comillas y se antepone el BOM. El
 *    original unía las celdas con join(",") sin comillas, así que la lista de
 *    items ("Coca x2, Agua x1") y la fecha en formato es-AR corrían las columnas
 *    de lugar en cada fila. Además se libera el object URL, que quedaba colgado.
 *
 * 3. FECHAS POR ZONA DEL HOTEL. El original traía una función local de 68
 *    líneas (extraerFechaArgentina) con America/Argentina/Buenos_Aires fijo en
 *    el código para recortar el día que comparan los filtros. Acá la zona sale
 *    de `hoteles.zona_horaria` y el recorte lo hace formatearYMD() de
 *    @/lib/fechas. Para los pedidos el resultado es idéntico —el backend
 *    serializa con toISOString(), o sea siempre con Z, que era justamente la
 *    rama que aquella función resolvía con Intl— pero deja de estar mal para un
 *    hotel que no esté en Argentina.
 *
 * 4. UN SOLO CRITERIO PARA LA FORMA DE PAGO. El original usaba includes() para
 *    contar las tarjetas de estadísticas e igualdad exacta para filtrar, así que
 *    un pedido cargado como "Tarjeta débito" sumaba en la tarjeta pero
 *    desaparecía al filtrar por tarjeta. Ahora los dos caminos pasan por
 *    formaPagoEfectiva() + includes().
 *
 * 5. LA OPCIÓN "PENDIENTE" DEL FILTRO AHORA FILTRA ALGO. Antes comparaba
 *    forma_pago === "pendiente"; el backend nuevo guarda NULL en vez de ese
 *    sentinel, así que la opción no habría devuelto nunca una fila. Pasa a
 *    filtrar por lo que la persona quiere ver: los pedidos que no están cobrados.
 *
 * 6. ESTADO Y COBRO. El backend tiene estado (PENDIENTE | PAGADO | CANCELADO) y
 *    PATCH /pedidos/{id}/pagar. Esta pantalla es la única que ve el histórico
 *    completo —Registrar Pedido sólo lista el día—, así que es el único lugar
 *    desde donde se puede cobrar un pendiente de días anteriores: se agrega la
 *    columna Estado y el botón de cobrar. Un CANCELADO no se puede cobrar (la
 *    API responde 409), por eso ahí no se ofrece el botón.
 *
 * 7. IDS UUID. El id dejó de ser un entero: en pantalla se muestran los primeros
 *    8 caracteres (numeroCorto), igual que en el ticket y en Registrar Pedido.
 *    El CSV se lleva el uuid completo, que es lo que sirve para cruzar datos.
 *
 * 8. EDITAR SIN location.state. El original pasaba el pedido entero por el state
 *    de react-router. En App Router no existe: se manda el id por query param
 *    (/registrar-pedido?editar=<id>) y esa pantalla lo resuelve buscando primero
 *    entre los del día y después en el histórico.
 *
 * 9. LOS ERRORES SE VEN. El original tapaba la falla del GET con un toast
 *    genérico y dejaba la tabla vacía, como si el hotel no hubiera vendido nada.
 *    Acá se muestra el mensaje real de la API con un botón de reintentar.
 *
 * Lo que NO cambia, aunque el mapa lo marque como deuda: las tarjetas de KPIs
 * siguen calculándose sobre el histórico completo y no sobre lo filtrado. Son
 * los números que el dueño ya conoce; lo que se agrega es el cartel que aclara
 * que los filtros de abajo no las tocan.
 */

/* ─────────── CONTRATO CON LA API ─────────── */

/** Item tal cual lo devuelve `conItems()` en src/app/api/pedidos/_lib.ts. */
type ItemPedido = { descripcion: string; cantidad: number; precio: number };

/** `PedidoSerializado`: snake_case, y `habitacion_id` es el NÚMERO de habitación. */
type Pedido = {
  id: string;
  items: ItemPedido[];
  monto: number;
  habitacion_id: number | null;
  externo: boolean;
  forma_pago: string | null;
  estado: string;
  pagado_at: string | null;
  /** ISO con Z: el backend serializa con toISOString(). */
  fecha: string;
};

type RespuestaCobro = {
  mensaje: string;
  id: string;
  estado: string;
  forma_pago: string | null;
  pagado_at: string | null;
};

/* ─────────── FILTROS ─────────── */

type FiltroTipo = "todos" | "internos" | "externos";
type FiltroPago = "todos" | "efectivo" | "tarjeta" | "transferencia" | "pendiente";

const FORMAS_DE_PAGO = ["efectivo", "tarjeta", "transferencia"] as const;

/**
 * Valores que están guardados en forma_pago pero no son una forma de pago real.
 * El backend viejo usaba "" como sentinel de "sin cobrar" y quedaron filas así.
 */
const FORMAS_PAGO_INVALIDAS = new Set(["", "pendiente", "null", "undefined"]);

/** Forma de pago efectiva en minúsculas, o "" si el pedido no tiene una real. */
function formaPagoEfectiva(pedido: Pedido): string {
  const forma = (pedido.forma_pago ?? "").trim().toLowerCase();
  return FORMAS_PAGO_INVALIDAS.has(forma) ? "" : forma;
}

/** Día calendario del pedido en la zona del hotel ("YYYY-MM-DD"), o "" si no parsea. */
function diaDelPedido(iso: string, zonaHoraria: string): string {
  const instante = new Date(iso);
  return Number.isNaN(instante.getTime()) ? "" : formatearYMD(instante, zonaHoraria);
}

/* ─────────── ESTADO DEL PEDIDO ─────────── */

const ETIQUETA_ESTADO: Record<string, string> = {
  PAGADO: "Pagado",
  PENDIENTE: "Pendiente",
  CANCELADO: "Cancelado",
};

function etiquetaEstado(estado: string): string {
  const clave = estado.trim().toUpperCase();
  return ETIQUETA_ESTADO[clave] ?? estado;
}

function BadgeEstado({ estado }: { estado: string }) {
  const clase =
    estado === "PAGADO"
      ? "bg-green-100 text-green-700"
      : estado === "CANCELADO"
        ? "bg-slate-100 text-slate-600"
        : "bg-amber-100 text-amber-700";

  return (
    <span
      className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${clase}`}
    >
      {etiquetaEstado(estado)}
    </span>
  );
}

function IconoFormaPago({ formaPago }: { formaPago: string }) {
  if (formaPago.includes("efectivo")) return <DollarSign className="w-4 h-4" aria-hidden="true" />;
  if (formaPago.includes("tarjeta")) return <CreditCard className="w-4 h-4" aria-hidden="true" />;
  return <Clock className="w-4 h-4" aria-hidden="true" />;
}

/* ─────────── CSV ─────────── */

/** U+FEFF, el marcador que le dice a Excel que el archivo viene en UTF-8. */
const BOM_UTF8 = String.fromCharCode(0xfeff);

type CeldaCsv = string | number;

/** Escapa una celda. El original no lo hacía y una coma partía la fila entera. */
function celdaCsv(valor: CeldaCsv | null | undefined): string {
  const texto = valor === null || valor === undefined ? "" : String(valor);
  return /[",;\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/* ═════════════════ PANTALLA ═════════════════ */

export default function PaginaVerPedidos() {
  const router = useRouter();
  const toast = useToast();
  const { hotel, esDueño } = useSesion();

  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filtroTexto, setFiltroTexto] = useState("");
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>("todos");
  const [filtroPago, setFiltroPago] = useState<FiltroPago>("todos");
  const [filtroFecha, setFiltroFecha] = useState("");
  const [filtroMes, setFiltroMes] = useState("");

  const [pedidoAEliminar, setPedidoAEliminar] = useState<Pedido | null>(null);
  const [pedidoAImprimir, setPedidoAImprimir] = useState<PedidoImprimible | null>(null);
  const [pedidoACobrar, setPedidoACobrar] = useState<Pedido | null>(null);
  const [formaPagoCobro, setFormaPagoCobro] = useState<string>("efectivo");
  const [cobrando, setCobrando] = useState(false);

  const moneda = hotel?.moneda ?? "ARS";
  const zona = hotel?.zonaHoraria ?? "America/Argentina/Buenos_Aires";
  const dinero = useCallback(
    (valor: number | string | null | undefined) => formatearMoneda(valor, moneda),
    [moneda],
  );

  /* ─────────── CARGA ─────────── */

  const cargarPedidos = useCallback(async () => {
    setCargando(true);
    try {
      const datos = await api.get<Pedido[]>("/api/pedidos");
      setPedidos(datos);
      setError(null);
    } catch (excepcion: unknown) {
      setError(mensajeDeError(excepcion, "No se pudieron cargar los pedidos"));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarPedidos();
  }, [cargarPedidos]);

  /* ─────────── FILTRADO ─────────── */

  /*
   * El original mantenía `pedidosFiltrados` en un useState que recalculaba un
   * useEffect: cada tecla del buscador provocaba dos renders y la lista quedaba
   * un frame desincronizada del filtro. Es derivado de los filtros, así que va
   * en un useMemo.
   */
  const filtrados = useMemo(() => {
    const texto = filtroTexto.trim().toLowerCase();

    return pedidos.filter((pedido) => {
      if (texto) {
        // Acá estaba el bug: el original buscaba en `pedido.detalle`, que la API
        // no devolvía. Ahora se busca donde están de verdad los consumos.
        const enItems = pedido.items.some((item) =>
          item.descripcion.toLowerCase().includes(texto),
        );
        const enHabitacion =
          pedido.habitacion_id !== null && String(pedido.habitacion_id).includes(texto);
        // El id ya no es un entero tipeable, pero el corto sí: es el que se ve
        // en la tabla y el que sale impreso en el ticket.
        const enId = numeroCorto(pedido.id).toLowerCase().includes(texto);
        if (!enItems && !enHabitacion && !enId) return false;
      }

      if (filtroTipo !== "todos" && (filtroTipo === "externos") !== pedido.externo) {
        return false;
      }

      if (filtroPago !== "todos") {
        const forma = formaPagoEfectiva(pedido);
        if (filtroPago === "pendiente") {
          if (forma !== "") return false;
        } else if (!forma.includes(filtroPago)) {
          return false;
        }
      }

      if (filtroFecha || filtroMes) {
        const dia = diaDelPedido(pedido.fecha, zona);
        if (filtroFecha && dia !== filtroFecha) return false;
        if (filtroMes && dia.slice(0, 7) !== filtroMes) return false;
      }

      return true;
    });
  }, [pedidos, filtroTexto, filtroTipo, filtroPago, filtroFecha, filtroMes, zona]);

  const hayFiltros =
    filtroTexto !== "" ||
    filtroTipo !== "todos" ||
    filtroPago !== "todos" ||
    filtroFecha !== "" ||
    filtroMes !== "";

  const limpiarFiltros = () => {
    setFiltroTexto("");
    setFiltroTipo("todos");
    setFiltroPago("todos");
    setFiltroFecha("");
    setFiltroMes("");
  };

  /* ─────────── ESTADÍSTICAS (SOBRE EL HISTÓRICO COMPLETO) ─────────── */

  const estadisticas = useMemo(() => {
    const totalMonto = pedidos.reduce((suma, pedido) => suma + pedido.monto, 0);
    return {
      total: pedidos.length,
      totalMonto,
      internos: pedidos.filter((pedido) => !pedido.externo).length,
      externos: pedidos.filter((pedido) => pedido.externo).length,
      efectivo: pedidos.filter((pedido) => formaPagoEfectiva(pedido).includes("efectivo")).length,
      tarjeta: pedidos.filter((pedido) => formaPagoEfectiva(pedido).includes("tarjeta")).length,
      promedio: pedidos.length > 0 ? totalMonto / pedidos.length : 0,
    };
  }, [pedidos]);

  /* ─────────── ACCIONES ─────────── */

  const exportarCSV = () => {
    // Las dos filas tipadas igual para que [encabezados, ...filas] quede en un
    // solo tipo y el .map() no tenga que resolver una unión de arrays.
    const encabezados: CeldaCsv[] = [
      "ID",
      "Detalle",
      "Monto",
      "Habitación",
      "Tipo",
      "Estado",
      "Forma de Pago",
      "Fecha",
    ];

    const filas: CeldaCsv[][] = filtrados.map((pedido) => [
      pedido.id,
      pedido.items.map((item) => `${item.descripcion} x${item.cantidad}`).join(", ") || "N/A",
      // Sin formatear: así Excel lo suma. Formateado entraría como texto.
      pedido.monto,
      pedido.habitacion_id ?? "N/A",
      pedido.externo ? "Externo" : "Interno",
      etiquetaEstado(pedido.estado),
      // `||` y no `??`: las filas viejas guardan "" cuando no se cobró.
      pedido.forma_pago || "N/A",
      // El original usaba toLocaleString('es-ES') con la zona del dispositivo.
      fechaHoraCorta(pedido.fecha, zona),
    ]);

    const csv = [encabezados, ...filas]
      .map((fila) => fila.map(celdaCsv).join(","))
      .join("\r\n");

    // Sin el BOM, Excel en es-AR abre el archivo como ANSI y rompe todos los
    // acentos. Va por String.fromCharCode y no como carácter literal para que no
    // quede un invisible dando vueltas en el código.
    const blob = new Blob([BOM_UTF8 + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    // El nombre del archivo también sale de la zona del hotel, no de UTC.
    enlace.download = `pedidos_${hoyEn(zona)}.csv`;
    enlace.click();
    URL.revokeObjectURL(url);
  };

  const imprimirTicket = (pedido: Pedido) => {
    setPedidoAImprimir({
      id: pedido.id,
      items: pedido.items,
      monto: pedido.monto,
      habitacion_id: pedido.habitacion_id,
      externo: pedido.externo,
      forma_pago: pedido.forma_pago || "PENDIENTE",
      fecha: pedido.fecha,
    });
  };

  const editarPedido = (pedido: Pedido) => {
    router.push(`/registrar-pedido?editar=${encodeURIComponent(pedido.id)}`);
  };

  const eliminarPedido = async () => {
    if (!pedidoAEliminar) return;
    // Sin try/catch a propósito: ConfirmModal espera la promesa y, si la API
    // rechaza, deja el diálogo abierto con el mensaje real del servidor.
    const id = pedidoAEliminar.id;
    await api.delete<{ mensaje: string }>(`/api/pedidos/${id}`);
    // El original volvía a bajarse el histórico entero para sacar una fila. Es
    // el mismo resultado en pantalla y una consulta menos sobre una tabla que
    // no tiene paginación.
    setPedidos((previo) => previo.filter((pedido) => pedido.id !== id));
    toast.success("Pedido eliminado correctamente");
    // El cierre lo hace ConfirmModal cuando esta promesa resuelve.
  };

  const abrirCobro = (pedido: Pedido) => {
    setPedidoACobrar(pedido);
    setFormaPagoCobro("efectivo");
  };

  const confirmarCobro = async () => {
    if (!pedidoACobrar) return;

    setCobrando(true);
    try {
      const respuesta = await api.patch<RespuestaCobro>(
        `/api/pedidos/${pedidoACobrar.id}/pagar`,
        { forma_pago: formaPagoCobro },
      );
      setPedidos((previo) =>
        previo.map((pedido) =>
          pedido.id === pedidoACobrar.id
            ? {
                ...pedido,
                estado: respuesta.estado,
                forma_pago: respuesta.forma_pago,
                pagado_at: respuesta.pagado_at ?? pedido.pagado_at,
              }
            : pedido,
        ),
      );
      toast.success(`Pedido #${numeroCorto(pedidoACobrar.id)} cobrado (${formaPagoCobro})`);
      setPedidoACobrar(null);
    } catch (excepcion: unknown) {
      toast.error(mensajeDeError(excepcion, "No se pudo cobrar el pedido"));
    } finally {
      setCobrando(false);
    }
  };

  /* ═════════════════ RENDER ═════════════════ */

  return (
    <>
      <AccionesTopbar>
        <button
          type="button"
          onClick={exportarCSV}
          disabled={cargando || filtrados.length === 0}
          className="flex items-center gap-2 px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            download
          </span>
          Exportar CSV
        </button>
      </AccionesTopbar>

      <div className="space-y-6 max-w-7xl mx-auto">
        {/*
          Recarga fallida con datos ya en pantalla: se avisa acá arriba y la
          tabla sigue mostrando lo último que sí llegó. Cuando no hay nada
          cargado, el error va adentro de la card, en lugar de la tabla.
        */}
        {error && pedidos.length > 0 && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3"
          >
            <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-sm font-medium flex-1">{error}</span>
            <button
              type="button"
              onClick={() => void cargarPedidos()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* ─── Estadísticas del histórico completo ─── */}
        {cargando && pedidos.length === 0 ? (
          <SkeletonStats />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl shadow-lg p-4 border border-slate-200">
              <div className="flex items-center gap-3">
                <Coffee className="w-8 h-8 text-purple-600" aria-hidden="true" />
                <div>
                  <p className="text-sm text-slate-600 font-medium">Total Pedidos</p>
                  <p className="text-2xl font-bold text-slate-800">{estadisticas.total}</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-lg p-4 border border-slate-200">
              <div className="flex items-center gap-3">
                <TrendingUp className="w-8 h-8 text-green-600" aria-hidden="true" />
                <div>
                  <p className="text-sm text-green-600 font-medium">Ingresos Totales</p>
                  <p className="text-2xl font-bold text-green-700">
                    {dinero(estadisticas.totalMonto)}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-lg p-4 border border-slate-200">
              <div className="flex items-center gap-3">
                <BarChart3 className="w-8 h-8 text-blue-600" aria-hidden="true" />
                <div>
                  <p className="text-sm text-blue-600 font-medium">Promedio</p>
                  {/*
                    El original hacía `$${x.toLocaleString()}` sobre la división,
                    así que el ticket promedio salía con seis decimales.
                  */}
                  <p className="text-2xl font-bold text-blue-700">
                    {dinero(estadisticas.promedio)}
                  </p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-lg p-4 border border-slate-200">
              <div className="flex items-center gap-3">
                <PieChart className="w-8 h-8 text-orange-600" aria-hidden="true" />
                <div>
                  <p className="text-sm text-orange-600 font-medium">Externos</p>
                  <p className="text-2xl font-bold text-orange-700">{estadisticas.externos}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ─── Distribución ─── */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
            <h3 className="text-lg font-semibold text-slate-800 mb-4 flex items-center gap-2">
              <MapPin className="w-5 h-5 text-purple-600" aria-hidden="true" />
              Distribución por Ubicación
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center p-3 bg-purple-50 rounded-lg">
                <Home className="w-6 h-6 text-purple-600 mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm text-purple-600 font-medium">Internos</p>
                <p className="text-xl font-bold text-purple-700">{estadisticas.internos}</p>
              </div>
              <div className="text-center p-3 bg-blue-50 rounded-lg">
                <ExternalLink className="w-6 h-6 text-blue-600 mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm text-blue-600 font-medium">Externos</p>
                <p className="text-xl font-bold text-blue-700">{estadisticas.externos}</p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
            <h3 className="text-lg font-semibold text-slate-800 mb-4 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-green-600" aria-hidden="true" />
              Formas de Pago
            </h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center p-3 bg-green-50 rounded-lg">
                <DollarSign className="w-6 h-6 text-green-600 mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm text-green-600 font-medium">Efectivo</p>
                <p className="text-xl font-bold text-green-700">{estadisticas.efectivo}</p>
              </div>
              <div className="text-center p-3 bg-amber-50 rounded-lg">
                <CreditCard className="w-6 h-6 text-amber-600 mx-auto mb-2" aria-hidden="true" />
                <p className="text-sm text-amber-600 font-medium">Tarjeta</p>
                <p className="text-xl font-bold text-amber-700">{estadisticas.tarjeta}</p>
              </div>
            </div>
          </div>
        </div>

        {/* ─── Filtros ─── */}
        <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
          <div className="flex items-center gap-2 mb-1">
            <Filter className="w-5 h-5 text-slate-600" aria-hidden="true" />
            <h3 className="text-lg font-semibold text-slate-800">Filtros Avanzados</h3>
          </div>
          {/*
            El mapa marca como confuso que las tarjetas de arriba no reaccionen a
            los filtros. Se conservan los números (son los KPIs del histórico que
            el dueño ya conoce) y se aclara acá, que es donde nace la confusión.
          */}
          <p className="text-sm text-slate-500 mb-4">
            Los filtros afectan sólo la tabla y la exportación. Las tarjetas de arriba resumen
            siempre el histórico completo.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label
                htmlFor="filtro-texto"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Buscar pedido
              </label>
              <div className="relative">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="filtro-texto"
                  type="text"
                  placeholder="Item, habitación o #id..."
                  value={filtroTexto}
                  onChange={(e) => setFiltroTexto(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent placeholder-slate-400"
                />
              </div>
            </div>

            <div>
              <label htmlFor="filtro-tipo" className="block text-sm font-medium text-slate-700 mb-2">
                Tipo de pedido
              </label>
              <select
                id="filtro-tipo"
                value={filtroTipo}
                onChange={(e) => setFiltroTipo(e.target.value as FiltroTipo)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              >
                <option value="todos">Todos</option>
                <option value="internos">Internos</option>
                <option value="externos">Externos</option>
              </select>
            </div>

            <div>
              <label htmlFor="filtro-pago" className="block text-sm font-medium text-slate-700 mb-2">
                Forma de pago
              </label>
              <select
                id="filtro-pago"
                value={filtroPago}
                onChange={(e) => setFiltroPago(e.target.value as FiltroPago)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              >
                <option value="todos">Todas</option>
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="transferencia">Transferencia</option>
                <option value="pendiente">Pendiente</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="filtro-fecha"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Fecha específica
              </label>
              <input
                id="filtro-fecha"
                type="date"
                value={filtroFecha}
                onChange={(e) => setFiltroFecha(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              />
            </div>

            <div>
              <label htmlFor="filtro-mes" className="block text-sm font-medium text-slate-700 mb-2">
                Mes
              </label>
              <input
                id="filtro-mes"
                type="month"
                value={filtroMes}
                onChange={(e) => setFiltroMes(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent"
              />
            </div>
          </div>

          {hayFiltros && (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="mt-4 px-4 py-2 text-sm text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-all duration-200"
            >
              Limpiar todos los filtros
            </button>
          )}
        </div>

        {/* ─── Tabla ─── */}
        <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
              <Coffee className="w-6 h-6 text-purple-600" aria-hidden="true" />
              Pedidos Registrados ({filtrados.length})
            </h3>
          </div>

          {cargando && pedidos.length === 0 ? (
            <div className="p-8">
              <SkeletonTable filas={5} columnas={9} />
            </div>
          ) : error && pedidos.length === 0 ? (
            /*
             * El original se comía este caso con un toast y dejaba la tabla
             * vacía, que se lee igual que "el hotel no vendió nada".
             */
            <div className="p-8 text-center" role="alert">
              <CircleAlert className="w-10 h-10 text-red-500 mx-auto mb-3" aria-hidden="true" />
              <p className="text-red-700 font-medium">{error}</p>
              <button
                type="button"
                onClick={() => void cargarPedidos()}
                className="mt-4 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg font-medium transition-colors"
              >
                Reintentar
              </button>
            </div>
          ) : pedidos.length === 0 ? (
            <EstadoVacio
              icono={Coffee}
              titulo="Todavía no hay pedidos registrados"
              descripcion="Los consumos del restobar aparecen acá apenas se cargan desde la caja."
              accion={{
                etiqueta: "Registrar Pedido",
                alHacerClick: () => router.push("/registrar-pedido"),
              }}
            />
          ) : filtrados.length === 0 ? (
            <EstadoVacio
              icono={Search}
              titulo="No se encontraron pedidos con los filtros aplicados"
              descripcion="Probá con otro texto, otra fecha o limpiá los filtros para ver el histórico completo."
              accion={{ etiqueta: "Limpiar filtros", alHacerClick: limpiarFiltros }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">ID</th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Detalle
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Monto</th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Habitación
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Tipo</th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Forma de Pago
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Estado
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">Fecha</th>
                    <th className="px-6 py-4 text-center text-sm font-medium text-slate-700">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filtrados.map((pedido) => {
                    const estado = pedido.estado.trim().toUpperCase();
                    const formaPago = formaPagoEfectiva(pedido);
                    const sePuedeCobrar = estado !== "PAGADO" && estado !== "CANCELADO";

                    return (
                      <tr
                        key={pedido.id}
                        className="hover:bg-slate-50 transition-colors duration-200"
                      >
                        <td className="px-6 py-4">
                          <span
                            className="text-sm font-medium text-slate-900"
                            title={pedido.id}
                          >
                            #{numeroCorto(pedido.id)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-sm text-slate-900 max-w-xs">
                            {pedido.items.length > 0 ? (
                              <div className="space-y-1">
                                {pedido.items.map((item, indice) => (
                                  <div key={`${pedido.id}-${indice}`} className="text-xs">
                                    {item.descripcion} x{item.cantidad} — {dinero(item.precio)}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">Sin items</span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm font-semibold text-green-600">
                            {dinero(pedido.monto)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          {pedido.habitacion_id !== null ? (
                            <div className="flex items-center gap-1 text-sm text-slate-600">
                              <Home className="w-4 h-4" aria-hidden="true" />
                              {pedido.habitacion_id}
                            </div>
                          ) : (
                            <span className="text-sm text-slate-400">-</span>
                          )}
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
                          <div className="flex items-center gap-2">
                            {formaPago !== "" ? (
                              <>
                                <IconoFormaPago formaPago={formaPago} />
                                <span className="text-sm text-slate-700 capitalize">
                                  {pedido.forma_pago}
                                </span>
                              </>
                            ) : (
                              <span className="text-sm text-slate-400">No especificado</span>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <BadgeEstado estado={estado} />
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-slate-500" aria-hidden="true" />
                            <span className="text-sm text-slate-700">
                              {fechaCorta(pedido.fecha, zona)}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 mt-1">
                            {horaCorta(pedido.fecha, zona)}
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center justify-center gap-2">
                            {sePuedeCobrar && (
                              <button
                                type="button"
                                onClick={() => abrirCobro(pedido)}
                                className="p-2 text-amber-700 hover:bg-amber-50 rounded-lg transition-colors"
                                title="Cobrar pedido"
                                aria-label="Cobrar pedido"
                              >
                                <DollarSign className="w-4 h-4" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => imprimirTicket(pedido)}
                              className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                              title="Imprimir ticket"
                              aria-label="Imprimir ticket"
                            >
                              <Printer className="w-4 h-4" aria-hidden="true" />
                            </button>
                            {/*
                              La ruta original era exclusiva del dueño; en el
                              destino /ver-pedidos no está en SOLO_DUEÑO de
                              proxy.ts, así que este gate dejó de ser redundante:
                              es lo único que separa lo que puede tocar un
                              empleado que entre por URL.
                            */}
                            {esDueño && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => editarPedido(pedido)}
                                  className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                  title="Editar pedido"
                                  aria-label="Editar pedido"
                                >
                                  <Edit3 className="w-4 h-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPedidoAEliminar(pedido)}
                                  className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                  title="Eliminar pedido"
                                  aria-label="Eliminar pedido"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ─── Confirmación de baja ─── */}
      <ConfirmModal
        abierto={pedidoAEliminar !== null}
        alCerrar={() => setPedidoAEliminar(null)}
        alConfirmar={eliminarPedido}
        titulo="Eliminar Pedido"
        mensaje="¿Estás seguro de que deseas eliminar este pedido? Esta acción no se puede deshacer. El stock descontado vuelve al inventario."
        textoConfirmar="Eliminar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />

      {/* ─── Cobro de un pendiente ─── */}
      <Modal
        abierto={pedidoACobrar !== null}
        alCerrar={() => {
          if (!cobrando) setPedidoACobrar(null);
        }}
        titulo={pedidoACobrar ? `Cobrar pedido #${numeroCorto(pedidoACobrar.id)}` : "Cobrar pedido"}
        tamaño="sm"
      >
        <p className="text-slate-600 mb-4">
          Total:{" "}
          <span className="font-semibold text-green-700">{dinero(pedidoACobrar?.monto ?? 0)}</span>
        </p>
        <label htmlFor="forma-pago-cobro" className="block text-sm font-medium text-slate-700 mb-2">
          Forma de pago
        </label>
        <select
          id="forma-pago-cobro"
          value={formaPagoCobro}
          onChange={(e) => setFormaPagoCobro(e.target.value)}
          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 focus:border-transparent mb-5"
        >
          {FORMAS_DE_PAGO.map((forma) => (
            <option key={forma} value={forma}>
              {forma.charAt(0).toUpperCase() + forma.slice(1)}
            </option>
          ))}
        </select>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => void confirmarCobro()}
            disabled={cobrando}
            className="flex-1 flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {cobrando && <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" />}
            Confirmar cobro
          </button>
          <button
            type="button"
            onClick={() => setPedidoACobrar(null)}
            disabled={cobrando}
            className="flex-1 bg-slate-200 hover:bg-slate-300 text-slate-700 px-4 py-2 rounded-lg font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
          >
            Cancelar
          </button>
        </div>
      </Modal>

      {/* ─── Ticket térmico ─── */}
      {pedidoAImprimir && (
        <TicketTermico
          pedido={pedidoAImprimir}
          hotel={hotel}
          onClose={() => setPedidoAImprimir(null)}
        />
      )}
    </>
  );
}

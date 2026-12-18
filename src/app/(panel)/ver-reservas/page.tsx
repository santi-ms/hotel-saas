"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Calendar,
  CalendarDays,
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  DollarSign,
  Eye,
  FileText,
  Filter,
  History,
  Home,
  MessageCircle,
  PawPrint,
  Pencil,
  Search,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { HistorialReserva } from "@/components/HistorialReserva";
import { Modal } from "@/components/Modal";
import { SkeletonStats, SkeletonTable } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { hoyEn } from "@/lib/fechas";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Histórico de reservas. Port de src/VerReservas.jsx.
 *
 * Se conserva todo lo que hacía el original: las cinco tarjetas de estadísticas,
 * los tres filtros, la paginación de a 20 en el cliente, el modal de detalle con
 * el botón de WhatsApp, la disponibilidad de habitaciones calculada acá contra
 * la lista ya cargada, la cancelación sólo para el dueño y la exportación a CSV
 * de lo que esté filtrado en pantalla.
 *
 * Diferencias deliberadas, todas por un motivo:
 *
 *   - FECHAS SIN UTC. El original hacía new Date(fecha).toISOString() para
 *     filtrar y para nombrar el CSV, o sea que normalizaba a UTC: una reserva
 *     con check-in de madrugada caía en el día anterior. La API ya manda
 *     "YYYY-MM-DDTHH:mm:ss" EN LA ZONA DEL HOTEL (ver fechaLocalISO en
 *     src/app/api/reservas/_lib/comun.ts), así que se comparan y se recortan los
 *     strings tal cual y el día no se corre nunca. El "hoy" sale de hoyEn() con
 *     la zona del hotel, no de la del dispositivo.
 *
 *   - CANCELAR NO BORRA LA FILA. DELETE /api/reservas/{id} es una baja lógica:
 *     deja la reserva con estado "cancelada" y GET /reservas la sigue
 *     devolviendo. El original la sacaba del array local, así que desaparecía de
 *     la pantalla y reaparecía al recargar. Acá se la marca como cancelada, que
 *     es lo que realmente pasó.
 *
 *   - NADA DE alert(). El original mezclaba alert() nativos con toasts. Todo va
 *     por toast, y con el mensaje real que devuelve la API (los conflictos de
 *     habitación, por ejemplo, vienen con el detalle de qué reserva pisa).
 *
 *   - CSV BIEN FORMADO. Se escapan comas y comillas y se antepone el BOM: un
 *     huésped apellidado "Pérez, Ana" ya no rompe el archivo ni le arruina los
 *     acentos a Excel.
 *
 *   - CAMPOS NUEVOS. mascota, observaciones y cantidad_personas existen en la
 *     base desde el port del backend y no se veían en ninguna pantalla. Van en
 *     la tabla (columna Huéspedes), en el detalle, en el CSV y son editables.
 *
 * El estado "finalizada" sigue siendo una invención del frontend para las
 * reservas viejas que pasaron su checkout sin que nadie las marcara: no existe
 * en el backend (estado es activa | completada | cancelada) y se muestra como
 * "Completada", igual que siempre.
 */

/* ─────────── CONTRATO CON LA API ─────────── */

type EstadoReserva = "activa" | "completada" | "cancelada";

/** La forma exacta que devuelve serializarReserva() en GET /api/reservas. */
type Reserva = {
  id: string;
  cliente_id: string | null;
  habitacion_id: string;
  /** "YYYY-MM-DDTHH:mm:ss" ya en la zona horaria del hotel, sin offset. */
  fecha_checkin: string;
  fecha_checkout: string;
  /** Con ñ: es la clave canónica del backend, no un error de tipeo. */
  seña: number;
  total_estadia: number;
  forma_pago: string;
  nombre_huesped: string | null;
  origen: string | null;
  estado: EstadoReserva;
  observaciones: string | null;
  mascota: boolean;
  cantidad_personas: number | null;
  codigo_confirmacion: string | null;
  checkout_automatico: boolean;
  checkout_realizado_en: string | null;
  creado_en: string;
  /** Estas tres se OMITEN cuando la reserva no tiene cliente o habitación. */
  cliente_nombre?: string | null;
  cliente_celular?: string | null;
  habitacion_numero?: number;
};

/** GET /api/habitaciones devuelve las filas de la tabla, en camelCase. */
type Habitacion = {
  id: string;
  numero: number;
  tipo: string;
  capacidad: number;
};

/** Los cuatro valores exactos que acepta PATCH /reservas/{id}/actualizar-sena. */
const ESTADOS_SENA = [
  "Seña Recibida",
  "Seña Pendiente",
  "Pagado Completo",
  "Cancelado",
] as const;

type EstadoSena = (typeof ESTADOS_SENA)[number];

type RespuestaSena = {
  mensaje: string;
  reserva_id: string;
  estado_anterior: string;
  estado_nuevo: string;
  seña: number;
  total: number;
  estado_reserva: EstadoReserva;
};

/* ─────────── ESTADO CALCULADO ─────────── */

type EstadoCalculado =
  | "pendiente"
  | "activa"
  | "completada"
  | "finalizada"
  | "cancelada";

type FiltroEstado = "todas" | "pendiente" | "activa" | "completada" | "cancelada";

const ITEMS_POR_PAGINA = 20;

/**
 * Mismo algoritmo que obtenerEstadoReserva() del original, pero comparando
 * "YYYY-MM-DD" contra "YYYY-MM-DD" en vez de instanciar Date y normalizar a
 * medianoche del dispositivo. Las tres fechas están en la zona del hotel, así
 * que la comparación lexicográfica es exactamente la cronológica.
 */
function calcularEstado(reserva: Reserva, hoy: string): EstadoCalculado {
  if (reserva.estado === "cancelada") return "cancelada";

  const checkin = reserva.fecha_checkin.slice(0, 10);
  const checkout = reserva.fecha_checkout.slice(0, 10);

  if (hoy >= checkout) {
    return reserva.estado === "completada" ? "completada" : "finalizada";
  }
  if (hoy < checkin) return "pendiente";

  return reserva.estado === "completada" ? "completada" : "activa";
}

const ETIQUETA_ESTADO: Record<EstadoCalculado, string> = {
  pendiente: "Pendiente",
  activa: "Activa",
  completada: "Completada",
  // El sintético se muestra como completada, igual que en el original.
  finalizada: "Completada",
  cancelada: "Cancelada",
};

const COLOR_ESTADO: Record<EstadoCalculado, string> = {
  pendiente:
    "bg-gradient-to-r from-amber-50 to-amber-100 text-amber-800 border-amber-300",
  activa:
    "bg-gradient-to-r from-blue-50 to-blue-100 text-blue-800 border-blue-300",
  completada:
    "bg-gradient-to-r from-green-50 to-green-100 text-green-800 border-green-300",
  finalizada:
    "bg-gradient-to-r from-green-50 to-green-100 text-green-800 border-green-300",
  cancelada:
    "bg-gradient-to-r from-red-50 to-red-100 text-red-800 border-red-300",
};

function IconoEstado({ estado }: { estado: EstadoCalculado }) {
  const clase = "w-4 h-4";
  if (estado === "pendiente") return <Clock className={clase} />;
  if (estado === "cancelada") return <CircleX className={clase} />;
  if (estado === "activa" || estado === "completada" || estado === "finalizada") {
    return <CircleCheck className={clase} />;
  }
  return <CircleAlert className={clase} />;
}

function Badge({ estado }: { estado: EstadoCalculado }) {
  return (
    <span
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border shadow-sm ${COLOR_ESTADO[estado]}`}
    >
      <IconoEstado estado={estado} />
      {ETIQUETA_ESTADO[estado]}
    </span>
  );
}

/* ─────────── FECHAS ─────────── */

const PARTES_FECHA = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/;

/** "2025-01-15T14:00:00" → "15/01/2025". Sin pasar por Date: ya viene local. */
function fechaCorta(iso: string): string {
  const m = PARTES_FECHA.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

function horaCorta(iso: string): string {
  const m = PARTES_FECHA.exec(iso);
  return m && m[4] ? `${m[4]}:${m[5]}` : "";
}

/** "miércoles, 15 de enero de 2025". Se formatea en UTC a partir de las partes
 *  ya locales para que Intl no vuelva a correr el día. */
function fechaLarga(iso: string): string {
  const m = PARTES_FECHA.exec(iso);
  if (!m) return "—";
  const instante = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return instante.toLocaleDateString("es-AR", {
    timeZone: "UTC",
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/* ─────────── VARIOS ─────────── */

/** Lo que identifica a la reserva para quien atiende: el código, no el UUID. */
function etiqueta(reserva: Reserva): string {
  return reserva.codigo_confirmacion ?? `#${reserva.id.slice(0, 8)}`;
}

function nombreDe(reserva: Reserva): string {
  return reserva.nombre_huesped || reserva.cliente_nombre || "Sin nombre";
}

function habitacionDe(reserva: Reserva): string {
  return reserva.habitacion_numero != null
    ? `Habitación ${reserva.habitacion_numero}`
    : "Sin habitación";
}

type CeldaCsv = string | number;

/** Escapa una celda de CSV. El original no lo hacía y una coma partía la fila. */
function celdaCsv(valor: CeldaCsv | null | undefined): string {
  const texto = valor === null || valor === undefined ? "" : String(valor);
  return /[",;\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/* ─────────── PANEL DE PAGO (dentro del modal de detalle) ─────────── */

type PropsPanelPago = {
  reserva: Reserva;
  esDueño: boolean;
  alCambiar: (cambios: Partial<Reserva>) => void;
};

/*
 * Los dos endpoints de pago escriben en la MISMA columna (forma_pago): el
 * backend lo documenta como deuda conocida porque ese campo cumple dos roles a
 * la vez, medio de pago y estado de la seña. Se muestran juntos y con el aviso a
 * la vista, en vez de esconder que uno pisa al otro.
 */
function PanelPago({ reserva, esDueño, alCambiar }: PropsPanelPago) {
  const toast = useToast();
  const [formaPago, setFormaPago] = useState(reserva.forma_pago);
  const [guardandoPago, setGuardandoPago] = useState(false);
  const [estadoEnCurso, setEstadoEnCurso] = useState<EstadoSena | null>(null);

  // "Cancelado" cancela la reserva de verdad, y cancelar es acción de dueño: la
  // API devuelve 403 al empleado, así que ni se le ofrece el botón.
  const estados: readonly EstadoSena[] = esDueño
    ? ESTADOS_SENA
    : ESTADOS_SENA.filter((e) => e !== "Cancelado");

  const aplicarEstado = async (estado: EstadoSena) => {
    setEstadoEnCurso(estado);
    try {
      const respuesta = await api.patch<RespuestaSena>(
        `/api/reservas/${reserva.id}/actualizar-sena?estado=${encodeURIComponent(estado)}`,
      );
      alCambiar({
        forma_pago: respuesta.estado_nuevo,
        estado: respuesta.estado_reserva,
      });
      setFormaPago(respuesta.estado_nuevo);
      toast.success(`Seña: ${respuesta.estado_nuevo}`);
    } catch (excepcion) {
      toast.error(mensajeDeError(excepcion, "No se pudo actualizar la seña"));
    } finally {
      setEstadoEnCurso(null);
    }
  };

  const guardarFormaPago = async () => {
    const texto = formaPago.trim();
    if (!texto) {
      toast.warning("Escribí una forma de pago");
      return;
    }
    if (texto === reserva.forma_pago) return;

    setGuardandoPago(true);
    try {
      await api.patch<{ mensaje: string }>(`/api/reservas/${reserva.id}/pago`, {
        forma_pago: texto,
      });
      alCambiar({ forma_pago: texto });
      toast.success("Forma de pago actualizada");
    } catch (excepcion) {
      toast.error(mensajeDeError(excepcion, "No se pudo actualizar el pago"));
    } finally {
      setGuardandoPago(false);
    }
  };

  const ocupado = guardandoPago || estadoEnCurso !== null;

  return (
    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-4">
      <h3 className="text-sm font-semibold text-slate-700">Gestión del pago</h3>

      <div>
        <p className="text-xs font-medium text-slate-500 mb-2">Estado de la seña</p>
        <div className="flex flex-wrap gap-2">
          {estados.map((estado) => {
            const activo = reserva.forma_pago === estado;
            return (
              <button
                key={estado}
                type="button"
                onClick={() => void aplicarEstado(estado)}
                disabled={ocupado}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                  activo
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-white border-slate-300 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {estadoEnCurso === estado ? "Guardando…" : estado}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label
          htmlFor="forma-pago"
          className="block text-xs font-medium text-slate-500 mb-2"
        >
          Forma de pago
        </label>
        <div className="flex gap-2">
          <input
            id="forma-pago"
            type="text"
            value={formaPago}
            maxLength={60}
            onChange={(e) => setFormaPago(e.target.value)}
            placeholder="efectivo, transferencia…"
            className="flex-1 bg-white border border-slate-300 rounded-lg px-4 py-2 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
          <button
            type="button"
            onClick={() => void guardarFormaPago()}
            disabled={ocupado || formaPago.trim() === reserva.forma_pago}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {guardandoPago ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500 flex items-start gap-1.5">
        <CircleAlert className="w-4 h-4 shrink-0 mt-px" aria-hidden="true" />
        El estado de la seña y la forma de pago se guardan en el mismo campo:
        cargar uno reemplaza al otro.
      </p>
    </div>
  );
}

/* ─────────── FORMULARIO DE EDICIÓN ─────────── */

type Formulario = {
  habitacionId: string;
  nombreHuesped: string;
  cantidadPersonas: string;
  mascota: boolean;
  seña: string;
  total: string;
  observaciones: string;
};

function formularioDesde(reserva: Reserva): Formulario {
  return {
    habitacionId: reserva.habitacion_id,
    nombreHuesped: reserva.nombre_huesped ?? "",
    cantidadPersonas:
      reserva.cantidad_personas != null ? String(reserva.cantidad_personas) : "",
    mascota: reserva.mascota,
    seña: String(reserva.seña),
    total: String(reserva.total_estadia),
    observaciones: reserva.observaciones ?? "",
  };
}

/* ─────────── PANTALLA ─────────── */

export default function PaginaVerReservas() {
  const toast = useToast();
  const { hotel, esDueño } = useSesion();

  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [habitaciones, setHabitaciones] = useState<Habitacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [filtroTexto, setFiltroTexto] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>("todas");
  const [filtroFecha, setFiltroFecha] = useState("");
  const [paginaPedida, setPaginaPedida] = useState(1);

  const [idDetalle, setIdDetalle] = useState<string | null>(null);
  const [idEditar, setIdEditar] = useState<string | null>(null);
  const [idCancelar, setIdCancelar] = useState<string | null>(null);
  const [idHistorial, setIdHistorial] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<Formulario | null>(null);
  const [guardando, setGuardando] = useState(false);

  const moneda = hotel?.moneda ?? "ARS";
  const zonaHoraria = hotel?.zonaHoraria ?? null;

  // El "hoy" del negocio sale de la zona del hotel, no de la del dispositivo.
  // Mientras no llegue la sesión no se puede clasificar ninguna reserva, así que
  // la pantalla sigue mostrando el esqueleto. Se recalcula en cada render (es un
  // formateador cacheado, sale barato) para que una pantalla abierta toda la
  // noche no se quede con el día de ayer; como es un string, las memos que lo
  // tienen de dependencia no se invalidan de más.
  const hoy = zonaHoraria ? hoyEn(zonaHoraria) : null;

  const cargarReservas = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      // Sin query params: el histórico completo, igual que el original. Los
      // filtros, el orden y la paginación son todos de este lado.
      setReservas(await api.get<Reserva[]>("/api/reservas"));
    } catch (excepcion) {
      setReservas([]);
      setError(mensajeDeError(excepcion, "No se pudieron cargar las reservas"));
    } finally {
      setCargando(false);
    }
  }, []);

  const cargarHabitaciones = useCallback(async () => {
    try {
      setHabitaciones(await api.get<Habitacion[]>("/api/habitaciones"));
    } catch (excepcion) {
      // No bloquea la pantalla: sólo hace falta para el selector de edición.
      toast.error(mensajeDeError(excepcion, "No se pudieron cargar las habitaciones"));
    }
  }, [toast]);

  useEffect(() => {
    void cargarReservas();
    void cargarHabitaciones();
  }, [cargarReservas, cargarHabitaciones]);

  /* ── Filtros ── */

  const hayFiltros =
    filtroTexto !== "" || filtroEstado !== "todas" || filtroFecha !== "";

  const limpiarFiltros = () => {
    setFiltroTexto("");
    setFiltroEstado("todas");
    setFiltroFecha("");
  };

  const filtradas = useMemo(() => {
    if (!hoy) return [];
    const texto = filtroTexto.trim().toLowerCase();

    return reservas.filter((reserva) => {
      if (texto) {
        const campos = [
          reserva.nombre_huesped ?? "",
          reserva.cliente_nombre ?? "",
          reserva.codigo_confirmacion ?? "",
          reserva.habitacion_numero != null ? String(reserva.habitacion_numero) : "",
          reserva.observaciones ?? "",
        ];
        if (!campos.some((campo) => campo.toLowerCase().includes(texto))) {
          return false;
        }
      }

      if (filtroEstado !== "todas") {
        const estado = calcularEstado(reserva, hoy);
        // "Completada" incluye a las viejas que quedaron en "finalizada".
        const coincide =
          filtroEstado === "completada"
            ? estado === "completada" || estado === "finalizada"
            : estado === filtroEstado;
        if (!coincide) return false;
      }

      // Comparación de strings: la fecha de la API ya está en la zona del hotel
      // y el input date entrega "YYYY-MM-DD". Nada pasa por UTC.
      if (filtroFecha && reserva.fecha_checkin.slice(0, 10) !== filtroFecha) {
        return false;
      }

      return true;
    });
  }, [reservas, filtroTexto, filtroEstado, filtroFecha, hoy]);

  // Al cambiar cualquier filtro se vuelve a la primera página. Se ajusta
  // durante el render, comparando con los filtros anteriores, en vez de en un
  // efecto que pintaría primero la página vieja.
  const filtrosActuales = `${filtroTexto}\u0000${filtroEstado}\u0000${filtroFecha}`;
  const [filtrosPrevios, setFiltrosPrevios] = useState(filtrosActuales);
  if (filtrosActuales !== filtrosPrevios) {
    setFiltrosPrevios(filtrosActuales);
    setPaginaPedida(1);
  }

  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / ITEMS_POR_PAGINA));
  // Se acota en el render: si la lista se achica (al filtrar o al cancelar) la
  // página pedida puede quedar más allá del final y la tabla saldría vacía.
  const pagina = Math.min(paginaPedida, totalPaginas);
  const visibles = filtradas.slice(
    (pagina - 1) * ITEMS_POR_PAGINA,
    pagina * ITEMS_POR_PAGINA,
  );

  /* ── Estadísticas: sobre TODO el histórico, no sobre lo filtrado ── */

  const estadisticas = useMemo(() => {
    const conteo = {
      total: reservas.length,
      pendientes: 0,
      activas: 0,
      completadas: 0,
      canceladas: 0,
    };
    if (!hoy) return conteo;

    for (const reserva of reservas) {
      const estado = calcularEstado(reserva, hoy);
      if (estado === "pendiente") conteo.pendientes += 1;
      else if (estado === "activa") conteo.activas += 1;
      else if (estado === "completada" || estado === "finalizada") {
        conteo.completadas += 1;
      } else conteo.canceladas += 1;
    }
    return conteo;
  }, [reservas, hoy]);

  /* ── Reservas de los modales: se derivan por id para que no queden viejas
       después de un guardado o de una recarga ── */

  const detalle = reservas.find((r) => r.id === idDetalle) ?? null;
  const editando = reservas.find((r) => r.id === idEditar) ?? null;
  const conHistorial = reservas.find((r) => r.id === idHistorial) ?? null;

  const aplicarCambios = useCallback((id: string, cambios: Partial<Reserva>) => {
    setReservas((previas) =>
      previas.map((r) => (r.id === id ? { ...r, ...cambios } : r)),
    );
  }, []);

  /* ── Acciones ── */

  const abrirEdicion = (reserva: Reserva) => {
    setFormulario(formularioDesde(reserva));
    setIdEditar(reserva.id);
  };

  const cerrarEdicion = () => {
    setIdEditar(null);
    setFormulario(null);
  };

  const cancelarReserva = async () => {
    if (!idCancelar) return;
    // Sin try/catch a propósito: ConfirmModal espera la promesa y, si la API
    // rechaza, deja el diálogo abierto mostrando el mensaje real del servidor.
    await api.delete<{ mensaje: string; estado: string }>(
      `/api/reservas/${idCancelar}`,
    );
    aplicarCambios(idCancelar, { estado: "cancelada" });
    setIdCancelar(null);
    toast.success("Reserva cancelada");
  };

  /*
   * Disponibilidad calculada en el cliente contra la lista ya cargada, igual que
   * el original: excluye la habitación actual y toda la que tenga otra reserva
   * no cancelada que se solape con este rango. Es una ayuda, no la validación:
   * el servidor revalida y devuelve 409 con el detalle del conflicto (y abajo
   * está la restricción de exclusión de Postgres), así que dos recepcionistas
   * simultáneos no pueden pisar la misma habitación.
   */
  const habitacionesLibres = useMemo(() => {
    if (!editando) return [];
    const desde = editando.fecha_checkin;
    const hasta = editando.fecha_checkout;

    return habitaciones
      .filter((habitacion) => habitacion.id !== editando.habitacion_id)
      .filter(
        (habitacion) =>
          !reservas.some(
            (otra) =>
              otra.habitacion_id === habitacion.id &&
              otra.id !== editando.id &&
              otra.estado !== "cancelada" &&
              otra.fecha_checkin < hasta &&
              otra.fecha_checkout > desde,
          ),
      )
      .sort((a, b) => a.numero - b.numero);
  }, [habitaciones, reservas, editando]);

  const habitacionActual = editando
    ? habitaciones.find((h) => h.id === editando.habitacion_id) ?? null
    : null;

  const guardarEdicion = async () => {
    if (!editando || !formulario) return;

    const cambios: Record<string, unknown> = {};

    if (formulario.habitacionId !== editando.habitacion_id) {
      cambios.habitacion_id = formulario.habitacionId;
    }

    const nombre = formulario.nombreHuesped.trim();
    if (!nombre) {
      toast.warning("El nombre del huésped no puede quedar vacío");
      return;
    }
    if (nombre !== (editando.nombre_huesped ?? "")) cambios.nombre_huesped = nombre;

    if (formulario.mascota !== editando.mascota) cambios.mascota = formulario.mascota;

    const observaciones = formulario.observaciones.trim();
    if (observaciones !== (editando.observaciones ?? "")) {
      // En las columnas nuevas el null explícito SÍ significa "borrá el dato".
      cambios.observaciones = observaciones === "" ? null : observaciones;
    }

    const textoPersonas = formulario.cantidadPersonas.trim();
    const personas = textoPersonas === "" ? null : Number(textoPersonas);
    if (personas !== null && (!Number.isInteger(personas) || personas < 1 || personas > 30)) {
      toast.warning("La cantidad de personas tiene que estar entre 1 y 30");
      return;
    }
    if (personas !== (editando.cantidad_personas ?? null)) {
      cambios.cantidad_personas = personas;
    }

    const seña = Number(formulario.seña);
    const total = Number(formulario.total);
    if (!Number.isFinite(seña) || seña < 0 || !Number.isFinite(total) || total < 0) {
      toast.warning("Los montos tienen que ser números positivos");
      return;
    }
    if (seña !== editando.seña) cambios.seña = seña;
    // Ojo: en PUT /api/reservas/{id} el total de la estadía se llama `precio`.
    if (total !== editando.total_estadia) cambios.precio = total;

    if (Object.keys(cambios).length === 0) {
      cerrarEdicion();
      return;
    }

    setGuardando(true);
    try {
      await api.put<{ mensaje: string; habitacion_id: string; habitacion_numero: number }>(
        `/api/reservas/${editando.id}`,
        cambios,
      );
      // Refetch completo como en el original: el número de habitación y los
      // datos del cliente los arma el servidor con un JOIN, no se pueden
      // recomponer acá sin adivinar.
      await cargarReservas();
      cerrarEdicion();
      toast.success("Reserva actualizada");
    } catch (excepcion) {
      toast.error(mensajeDeError(excepcion, "No se pudo actualizar la reserva"));
    } finally {
      setGuardando(false);
    }
  };

  const exportarCSV = () => {
    if (!hoy) return;

    // Tipadas igual las dos para que [encabezados, ...filas] quede en un solo
    // tipo de fila y .map() no tenga que resolver una unión de arrays.
    const encabezados: CeldaCsv[] = [
      "ID",
      "Código",
      "Huésped",
      "Habitación",
      "Personas",
      "Mascota",
      "Check-in",
      "Check-out",
      "Estado",
      "Seña",
      "Total",
      "Forma de pago",
      "Observaciones",
    ];

    const filas: CeldaCsv[][] = filtradas.map((reserva) => [
      reserva.id,
      reserva.codigo_confirmacion ?? "",
      nombreDe(reserva),
      reserva.habitacion_numero ?? "",
      reserva.cantidad_personas ?? "",
      reserva.mascota ? "Sí" : "No",
      fechaCorta(reserva.fecha_checkin),
      fechaCorta(reserva.fecha_checkout),
      ETIQUETA_ESTADO[calcularEstado(reserva, hoy)],
      reserva.seña,
      reserva.total_estadia,
      reserva.forma_pago,
      reserva.observaciones ?? "",
    ]);

    const csv = [encabezados, ...filas]
      .map((fila) => fila.map(celdaCsv).join(","))
      .join("\r\n");

    // \uFEFF es el BOM. Sin él, Excel en es-AR abre el archivo como
    // ANSI y rompe todos los acentos. Va escapado y no como carácter literal
    // para que no quede un invisible dando vueltas en el código.
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement("a");
    enlace.href = url;
    // La fecha del archivo también sale de la zona del hotel, no de UTC.
    enlace.download = `reservas_${hoy}.csv`;
    enlace.click();
    URL.revokeObjectURL(url);
  };

  const esperando = cargando || hoy === null;

  const tarjetas = [
    {
      etiqueta: "Total",
      valor: estadisticas.total,
      icono: <Calendar className="w-6 h-6 text-blue-600" />,
      fondo: "bg-blue-100",
      texto: "text-slate-600",
      numero: "text-slate-800",
    },
    {
      etiqueta: "Pendientes",
      valor: estadisticas.pendientes,
      icono: <Clock className="w-6 h-6 text-amber-600" />,
      fondo: "bg-amber-100",
      texto: "text-amber-600",
      numero: "text-amber-700",
    },
    {
      etiqueta: "Activas",
      valor: estadisticas.activas,
      icono: <CircleCheck className="w-6 h-6 text-blue-600" />,
      fondo: "bg-blue-100",
      texto: "text-blue-600",
      numero: "text-blue-700",
    },
    {
      etiqueta: "Completadas",
      valor: estadisticas.completadas,
      icono: <CircleCheck className="w-6 h-6 text-green-600" />,
      fondo: "bg-green-100",
      texto: "text-green-600",
      numero: "text-green-700",
    },
    {
      etiqueta: "Canceladas",
      valor: estadisticas.canceladas,
      icono: <CircleX className="w-6 h-6 text-red-600" />,
      fondo: "bg-red-100",
      texto: "text-red-600",
      numero: "text-red-700",
    },
  ];

  return (
    <>
      <AccionesTopbar>
        <button
          type="button"
          onClick={exportarCSV}
          disabled={esperando || filtradas.length === 0}
          className="flex items-center gap-2 px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            download
          </span>
          Exportar CSV
        </button>
        <Link
          href="/reservas-dia"
          className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          Nueva Reserva
        </Link>
      </AccionesTopbar>

      <div className="space-y-6 max-w-7xl mx-auto">
        {error && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3"
          >
            <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-sm font-medium flex-1">{error}</span>
            <button
              type="button"
              onClick={() => void cargarReservas()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* Estadísticas del histórico completo */}
        {esperando ? (
          <SkeletonStats />
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {tarjetas.map((tarjeta) => (
              <div
                key={tarjeta.etiqueta}
                className="bg-white rounded-xl shadow-lg p-4 border border-slate-200 hover:shadow-xl transition-shadow duration-200"
              >
                <div className="flex items-center gap-3">
                  <div className={`${tarjeta.fondo} p-2 rounded-lg`}>{tarjeta.icono}</div>
                  <div>
                    <p className={`text-sm font-medium ${tarjeta.texto}`}>
                      {tarjeta.etiqueta}
                    </p>
                    <p className={`text-2xl font-bold ${tarjeta.numero}`}>
                      {tarjeta.valor}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Filtros */}
        <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
          <div className="flex items-center gap-2 mb-4">
            <div className="bg-blue-100 p-2 rounded-lg">
              <Filter className="w-5 h-5 text-blue-600" />
            </div>
            <h3 className="text-lg font-semibold text-slate-800">Filtros</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="filtro-texto"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Buscar por huésped, habitación, código u observación
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input
                  id="filtro-texto"
                  type="text"
                  placeholder="Buscar..."
                  value={filtroTexto}
                  onChange={(e) => setFiltroTexto(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent placeholder-slate-400 transition-all duration-200 hover:border-slate-400"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="filtro-estado"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Estado de la reserva
              </label>
              <select
                id="filtro-estado"
                value={filtroEstado}
                onChange={(e) => setFiltroEstado(e.target.value as FiltroEstado)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 hover:border-slate-400 cursor-pointer"
              >
                <option value="todas">Todas las reservas</option>
                <option value="pendiente">Pendientes</option>
                <option value="activa">Activas</option>
                <option value="completada">Completadas</option>
                <option value="cancelada">Canceladas</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="filtro-fecha"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Fecha de check-in
              </label>
              <input
                id="filtro-fecha"
                type="date"
                value={filtroFecha}
                onChange={(e) => setFiltroFecha(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200 hover:border-slate-400 cursor-pointer"
              />
            </div>
          </div>

          {hayFiltros && (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="mt-4 px-4 py-2 text-sm text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-all duration-200"
            >
              Limpiar filtros
            </button>
          )}
        </div>

        {/* Tabla */}
        <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
          <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
              <Calendar className="w-6 h-6 text-blue-600" />
              Reservas ({filtradas.length})
            </h3>
            {hayFiltros && !esperando && (
              // Las tarjetas de arriba cuentan el histórico entero y la tabla
              // muestra lo filtrado: sin este aviso los números no cierran.
              <p className="text-xs text-slate-500">
                Filtrando sobre {reservas.length} reservas del histórico
              </p>
            )}
          </div>

          {/* La condición repite `hoy === null` en vez de usar `esperando`
              para que TypeScript sepa que abajo `hoy` ya es un string. */}
          {cargando || hoy === null ? (
            <div className="p-8">
              <SkeletonTable filas={5} columnas={9} />
            </div>
          ) : filtradas.length === 0 ? (
            <EstadoVacio
              icono={Calendar}
              titulo="No se encontraron reservas"
              descripcion={
                hayFiltros
                  ? "Probá ajustar los filtros para ver más resultados"
                  : "Todavía no hay reservas registradas en el sistema"
              }
              accion={
                hayFiltros
                  ? { etiqueta: "Limpiar filtros", alHacerClick: limpiarFiltros }
                  : undefined
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gradient-to-r from-slate-50 to-slate-100 border-b-2 border-slate-200">
                    <tr>
                      {[
                        "ID",
                        "Huésped",
                        "Habitación",
                        "Huéspedes",
                        "Check-in",
                        "Check-out",
                        "Estado",
                        "Total",
                        "Acciones",
                      ].map((columna) => (
                        <th
                          key={columna}
                          className="px-6 py-4 text-left text-xs font-bold text-slate-700 uppercase tracking-wider"
                        >
                          {columna}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {visibles.map((reserva) => {
                      const estado = calcularEstado(reserva, hoy);
                      return (
                        <tr
                          key={reserva.id}
                          className="hover:bg-slate-50 transition-colors duration-200"
                        >
                          <td className="px-6 py-4">
                            <span
                              className="text-sm font-medium text-slate-900"
                              title={reserva.id}
                            >
                              {etiqueta(reserva)}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <User className="w-4 h-4 text-slate-500 shrink-0" />
                              <span className="text-sm text-slate-900">
                                {nombreDe(reserva)}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <Home className="w-4 h-4 text-slate-500 shrink-0" />
                              <span className="text-sm font-medium text-slate-900">
                                {habitacionDe(reserva)}
                              </span>
                            </div>
                          </td>
                          {/* Columna nueva: los datos que el original recibía y no mostraba */}
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 text-sm text-slate-700">
                                <Users className="w-4 h-4 text-slate-500" />
                                {reserva.cantidad_personas ?? "—"}
                              </span>
                              {reserva.mascota && (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800"
                                  title="Viene con mascota"
                                >
                                  <PawPrint className="w-3.5 h-3.5" />
                                  Mascota
                                </span>
                              )}
                              {reserva.observaciones && (
                                // El texto completo está en el detalle; en la
                                // fila alcanza con avisar que existe. El title
                                // va en el span porque los SVG de lucide no
                                // aceptan ese atributo.
                                <span
                                  className="inline-flex text-blue-600"
                                  title={reserva.observaciones}
                                  aria-label={`Observaciones: ${reserva.observaciones}`}
                                >
                                  <FileText className="w-4 h-4" aria-hidden="true" />
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <CalendarDays className="w-4 h-4 text-slate-500 shrink-0" />
                              <span className="text-sm text-slate-700">
                                {fechaCorta(reserva.fecha_checkin)}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <CalendarDays className="w-4 h-4 text-slate-500 shrink-0" />
                              <span className="text-sm text-slate-700">
                                {fechaCorta(reserva.fecha_checkout)}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <Badge estado={estado} />
                          </td>
                          <td className="px-6 py-4">
                            {reserva.total_estadia ? (
                              <div className="flex items-center gap-1.5">
                                <div className="bg-green-100 p-1.5 rounded-lg">
                                  <DollarSign className="w-4 h-4 text-green-600" />
                                </div>
                                <span className="text-sm font-bold text-green-700">
                                  {formatearMoneda(reserva.total_estadia, moneda)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-sm text-slate-400">N/A</span>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setIdDetalle(reserva.id)}
                                className="p-2 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded-lg transition-all duration-200 hover:scale-110 active:scale-95"
                                title="Ver detalles completos"
                                aria-label={`Ver detalles de la reserva ${etiqueta(reserva)}`}
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {/* Historial: quién tocó esta reserva y qué
                                  cambió. Es lo primero que hay que abrir cuando
                                  el huésped dice que la reserva no era así. */}
                              <button
                                type="button"
                                onClick={() => setIdHistorial(reserva.id)}
                                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-all duration-200 hover:scale-110 active:scale-95"
                                title="Ver historial de cambios"
                                aria-label={`Ver historial de la reserva ${etiqueta(reserva)}`}
                              >
                                <History className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => abrirEdicion(reserva)}
                                className="p-2 text-green-600 hover:text-green-800 hover:bg-green-100 rounded-lg transition-all duration-200 hover:scale-110 active:scale-95"
                                title="Editar reserva"
                                aria-label={`Editar la reserva ${etiqueta(reserva)}`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {esDueño && estado !== "cancelada" && (
                                <button
                                  type="button"
                                  onClick={() => setIdCancelar(reserva.id)}
                                  className="p-2 text-red-600 hover:text-red-800 hover:bg-red-100 rounded-lg transition-all duration-200 hover:scale-110 active:scale-95"
                                  title="Cancelar reserva"
                                  aria-label={`Cancelar la reserva ${etiqueta(reserva)}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                              {estado === "cancelada" && (
                                <span className="text-xs text-red-600 font-medium">
                                  Cancelada
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {filtradas.length > ITEMS_POR_PAGINA && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-slate-200">
                  <p className="text-sm text-slate-500">
                    Mostrando {(pagina - 1) * ITEMS_POR_PAGINA + 1}–
                    {Math.min(pagina * ITEMS_POR_PAGINA, filtradas.length)} de{" "}
                    {filtradas.length} reservas
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPaginaPedida(Math.max(1, pagina - 1))}
                      disabled={pagina === 1}
                      className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg disabled:opacity-40 hover:bg-slate-50 transition-colors"
                    >
                      ← Anterior
                    </button>
                    <span className="text-sm font-medium text-slate-700 px-2">
                      Página {pagina} de {totalPaginas}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPaginaPedida(Math.min(totalPaginas, pagina + 1))}
                      disabled={pagina === totalPaginas}
                      className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg disabled:opacity-40 hover:bg-slate-50 transition-colors"
                    >
                      Siguiente →
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Historial de cambios de una reserva */}
      <HistorialReserva
        reservaId={idHistorial}
        alCerrar={() => setIdHistorial(null)}
        etiqueta={conHistorial ? etiqueta(conHistorial) : undefined}
        moneda={moneda}
      />

      {/* Cancelar reserva (sólo dueño) */}
      <ConfirmModal
        abierto={idCancelar !== null}
        alCerrar={() => setIdCancelar(null)}
        alConfirmar={cancelarReserva}
        titulo="Cancelar reserva"
        mensaje="La reserva queda cancelada y libera la habitación, pero sigue en el histórico. ¿Confirmás?"
        textoConfirmar="Sí, cancelar"
        textoCancelar="No, mantener"
        tipo="peligro"
      />

      {/* Detalle */}
      <Modal
        abierto={detalle !== null}
        alCerrar={() => setIdDetalle(null)}
        titulo={detalle ? `Reserva ${etiqueta(detalle)}` : undefined}
        tamaño="lg"
      >
        {detalle && hoy && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-blue-50 p-4 rounded-xl border border-blue-200">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <div className="flex items-center gap-2">
                    <User className="w-5 h-5 text-blue-600" />
                    <h3 className="text-sm font-semibold text-blue-700">Cliente</h3>
                  </div>
                  {detalle.cliente_celular && (
                    <a
                      href={`https://wa.me/${detalle.cliente_celular.replace(/\D/g, "")}?text=${encodeURIComponent(
                        `Hola ${nombreDe(detalle)}, te contacto por tu reserva ${etiqueta(detalle)}`,
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 px-3 py-1.5 bg-green-500 hover:bg-green-600 text-white rounded-lg text-sm font-medium transition-all duration-200 shadow-sm hover:shadow-md"
                      title="Abrir WhatsApp"
                    >
                      <MessageCircle className="w-4 h-4" />
                      WhatsApp
                    </a>
                  )}
                </div>
                <p className="text-lg font-medium text-slate-900">{nombreDe(detalle)}</p>
                {detalle.cliente_celular && (
                  <p className="text-sm text-slate-600 mt-1">
                    Tel: {detalle.cliente_celular}
                  </p>
                )}
                {detalle.codigo_confirmacion && (
                  <p className="text-sm text-slate-600 mt-1">
                    Código: {detalle.codigo_confirmacion}
                  </p>
                )}
              </div>

              <div className="bg-green-50 p-4 rounded-xl border border-green-200">
                <div className="flex items-center gap-2 mb-2">
                  <Home className="w-5 h-5 text-green-600" />
                  <h3 className="text-sm font-semibold text-green-700">Habitación</h3>
                </div>
                <p className="text-lg font-medium text-slate-900">
                  {habitacionDe(detalle)}
                </p>
                {(() => {
                  const habitacion = habitaciones.find(
                    (h) => h.id === detalle.habitacion_id,
                  );
                  return habitacion ? (
                    <p className="text-sm text-slate-600 mt-1 capitalize">
                      {habitacion.tipo} · capacidad {habitacion.capacidad}
                    </p>
                  ) : null;
                })()}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-purple-50 p-4 rounded-xl border border-purple-200">
                <div className="flex items-center gap-2 mb-2">
                  <CalendarDays className="w-5 h-5 text-purple-600" />
                  <h3 className="text-sm font-semibold text-purple-700">Check-in</h3>
                </div>
                <p className="text-lg font-medium text-slate-900 first-letter:uppercase">
                  {fechaLarga(detalle.fecha_checkin)}
                </p>
                <p className="text-sm text-slate-600 mt-1">
                  {horaCorta(detalle.fecha_checkin)}
                </p>
              </div>

              <div className="bg-orange-50 p-4 rounded-xl border border-orange-200">
                <div className="flex items-center gap-2 mb-2">
                  <CalendarDays className="w-5 h-5 text-orange-600" />
                  <h3 className="text-sm font-semibold text-orange-700">Check-out</h3>
                </div>
                <p className="text-lg font-medium text-slate-900 first-letter:uppercase">
                  {fechaLarga(detalle.fecha_checkout)}
                </p>
                <p className="text-sm text-slate-600 mt-1">
                  {horaCorta(detalle.fecha_checkout)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <h3 className="text-sm font-semibold text-slate-700 mb-2">Estado</h3>
                <Badge estado={calcularEstado(detalle, hoy)} />
                {detalle.checkout_realizado_en && (
                  <p className="text-xs text-slate-500 mt-2">
                    Checkout {detalle.checkout_automatico ? "automático" : "registrado"}{" "}
                    el {fechaCorta(detalle.checkout_realizado_en)}{" "}
                    {horaCorta(detalle.checkout_realizado_en)}
                  </p>
                )}
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <h3 className="text-sm font-semibold text-slate-700 mb-2">Origen</h3>
                <p className="text-base font-medium text-slate-900">
                  {detalle.origen ? (
                    <span className="capitalize">{detalle.origen}</span>
                  ) : (
                    <span className="text-slate-400">No especificado</span>
                  )}
                </p>
              </div>
            </div>

            {/* Datos que el original no mostraba */}
            <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 space-y-3">
              <h3 className="text-sm font-semibold text-amber-800">
                Huéspedes y observaciones
              </h3>
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-2 text-sm text-slate-800">
                  <Users className="w-4 h-4 text-amber-700" />
                  {detalle.cantidad_personas != null
                    ? `${detalle.cantidad_personas} ${detalle.cantidad_personas === 1 ? "persona" : "personas"}`
                    : "Cantidad de personas sin cargar"}
                </span>
                <span className="inline-flex items-center gap-2 text-sm text-slate-800">
                  <PawPrint className="w-4 h-4 text-amber-700" />
                  {detalle.mascota ? "Viene con mascota" : "Sin mascota"}
                </span>
              </div>
              <div>
                <p className="text-xs font-medium text-amber-800 mb-1">Observaciones</p>
                {detalle.observaciones ? (
                  <p className="text-sm text-slate-800 whitespace-pre-wrap">
                    {detalle.observaciones}
                  </p>
                ) : (
                  <p className="text-sm text-slate-400">Sin observaciones</p>
                )}
              </div>
            </div>

            <div className="bg-gradient-to-r from-green-50 to-emerald-50 p-6 rounded-xl border-2 border-green-200">
              <h3 className="text-lg font-bold text-green-800 mb-4 flex items-center gap-2">
                <DollarSign className="w-6 h-6" />
                Información financiera
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <p className="text-sm text-green-700 font-medium mb-1">Seña</p>
                  <p className="text-2xl font-bold text-green-800">
                    {formatearMoneda(detalle.seña, moneda)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-green-700 font-medium mb-1">Total estadía</p>
                  <p className="text-2xl font-bold text-green-800">
                    {formatearMoneda(detalle.total_estadia, moneda)}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-green-700 font-medium mb-1">Forma de pago</p>
                  <p className="text-lg font-semibold text-green-800 capitalize">
                    {detalle.forma_pago || "No especificado"}
                  </p>
                </div>
              </div>
              {/* El original escondía el saldo cuando la seña era 0, que es
                  justo el caso en que más interesa verlo. */}
              <div className="mt-4 pt-4 border-t border-green-200 flex justify-between items-center">
                <span className="text-sm text-green-700 font-medium">Saldo pendiente</span>
                <span className="text-xl font-bold text-green-800">
                  {formatearMoneda(detalle.total_estadia - detalle.seña, moneda)}
                </span>
              </div>
            </div>

            <PanelPago
              key={detalle.id}
              reserva={detalle}
              esDueño={esDueño}
              alCambiar={(cambios) => aplicarCambios(detalle.id, cambios)}
            />

            {calcularEstado(detalle, hoy) !== "cancelada" && (
              <div className="pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setIdDetalle(null);
                    abrirEdicion(detalle);
                  }}
                  className="w-full flex items-center justify-center gap-2 px-6 py-3 bg-green-600 hover:bg-green-700 text-white rounded-xl font-medium transition-all duration-200 shadow-lg hover:shadow-xl"
                >
                  <Pencil className="w-5 h-5" />
                  Editar reserva
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edición */}
      <Modal
        abierto={editando !== null && formulario !== null}
        alCerrar={cerrarEdicion}
        titulo="Editar reserva"
        tamaño="lg"
      >
        {editando && formulario && (
          <div className="space-y-4">
            <div className="bg-blue-50 p-4 rounded-xl border border-blue-200">
              <p className="text-sm text-blue-700 font-medium mb-2">
                Reserva {etiqueta(editando)}
              </p>
              <p className="text-sm text-slate-600">
                <strong>Habitación actual:</strong>{" "}
                {habitacionActual
                  ? `Habitación ${habitacionActual.numero} (${habitacionActual.tipo})`
                  : habitacionDe(editando)}
              </p>
              <p className="text-sm text-slate-600">
                <strong>Fechas:</strong> {fechaCorta(editando.fecha_checkin)} —{" "}
                {fechaCorta(editando.fecha_checkout)}
              </p>
            </div>

            <div>
              <label
                htmlFor="editar-habitacion"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Habitación
              </label>
              <div className="relative">
                <Home className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <select
                  id="editar-habitacion"
                  value={formulario.habitacionId}
                  onChange={(e) =>
                    setFormulario({ ...formulario, habitacionId: e.target.value })
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
                >
                  <option value={editando.habitacion_id}>
                    {habitacionActual
                      ? `Habitación ${habitacionActual.numero} - ${habitacionActual.tipo} (actual)`
                      : `${habitacionDe(editando)} (actual)`}
                  </option>
                  {habitacionesLibres.map((habitacion) => (
                    <option key={habitacion.id} value={habitacion.id}>
                      Habitación {habitacion.numero} - {habitacion.tipo} (capacidad:{" "}
                      {habitacion.capacidad})
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-xs text-slate-500 mt-2 flex items-start gap-1.5">
                <CircleAlert className="w-4 h-4 shrink-0 mt-px" aria-hidden="true" />
                Sólo se listan las habitaciones libres en las fechas de la reserva. El
                servidor vuelve a verificarlo al guardar.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="editar-huesped"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Huésped
                </label>
                <input
                  id="editar-huesped"
                  type="text"
                  maxLength={120}
                  value={formulario.nombreHuesped}
                  onChange={(e) =>
                    setFormulario({ ...formulario, nombreHuesped: e.target.value })
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <div>
                <label
                  htmlFor="editar-personas"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Cantidad de personas
                </label>
                <input
                  id="editar-personas"
                  type="number"
                  min={1}
                  max={30}
                  step={1}
                  placeholder="Sin cargar"
                  value={formulario.cantidadPersonas}
                  onChange={(e) =>
                    setFormulario({ ...formulario, cantidadPersonas: e.target.value })
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <div>
                <label
                  htmlFor="editar-sena"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Seña
                </label>
                <input
                  id="editar-sena"
                  type="number"
                  min={0}
                  step="0.01"
                  value={formulario.seña}
                  onChange={(e) => setFormulario({ ...formulario, seña: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>

              <div>
                <label
                  htmlFor="editar-total"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Total de la estadía
                </label>
                <input
                  id="editar-total"
                  type="number"
                  min={0}
                  step="0.01"
                  value={formulario.total}
                  onChange={(e) => setFormulario({ ...formulario, total: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={formulario.mascota}
                onChange={(e) =>
                  setFormulario({ ...formulario, mascota: e.target.checked })
                }
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-2 focus:ring-blue-500"
              />
              <PawPrint className="w-4 h-4 text-slate-500" />
              Viene con mascota
            </label>

            <div>
              <label
                htmlFor="editar-observaciones"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Observaciones
              </label>
              <textarea
                id="editar-observaciones"
                rows={3}
                maxLength={1000}
                value={formulario.observaciones}
                onChange={(e) =>
                  setFormulario({ ...formulario, observaciones: e.target.value })
                }
                placeholder="Cuna, llegada tardía, alergias…"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent placeholder-slate-400"
              />
            </div>

            <div className="flex gap-3 justify-end pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={cerrarEdicion}
                disabled={guardando}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void guardarEdicion()}
                disabled={guardando}
                className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                <Pencil className="w-4 h-4" />
                {guardando ? "Guardando…" : "Guardar cambios"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

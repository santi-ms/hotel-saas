"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
// House y CircleCheckBig son los nombres actuales en lucide de los glifos que
// el original importaba como Home y CheckCircle. El dibujo es el mismo.
import {
  ArrowLeft,
  CalendarX,
  Car,
  CircleAlert,
  CircleCheckBig,
  Clock,
  CreditCard,
  DollarSign,
  Heart,
  History,
  House,
  IdCard,
  Phone,
  Printer,
  User,
  Users,
  X,
} from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import ConfirmModal from "@/components/ConfirmModal";
import EstadoVacio from "@/components/EstadoVacio";
import { HistorialReserva } from "@/components/HistorialReserva";
import Modal from "@/components/Modal";
import { Skeleton } from "@/components/Skeleton";
import TicketAlojamiento from "@/components/TicketAlojamiento";
import { fechaCorta } from "@/components/TicketTermico";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { hoyEn } from "@/lib/fechas";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Tablero del día. Port de src/ReservasDia.jsx.
 *
 * Una grilla con las habitaciones del hotel: verde si está libre en la fecha
 * elegida, roja si está ocupada. Desde acá se imprime el comprobante de
 * alojamiento, se cobra (forma de pago), se hace el checkout, el dueño cancela
 * y se da de alta una reserva nueva.
 *
 * ───────── LO QUE CAMBIA RESPECTO DEL ORIGINAL Y POR QUÉ ─────────
 *
 * 1. LAS HABITACIONES YA NO SON 15 FIJAS. El original recorría un `for` de 1 a
 *    15 y, para los números que no existían en la base, inventaba "habitaciones
 *    virtuales" (id "virtual-N", tipo "No registrada") que se dibujaban en la
 *    grilla pero no se podían reservar. En un sistema de un solo hotel con 15
 *    piezas eso pasaba desapercibido; acá cada hotel tiene las suyas, así que un
 *    hotel de 8 habitaciones vería 7 tarjetas fantasma y —mucho peor— uno de 20
 *    no vería nunca las habitaciones 16 a 20 ni las reservas cargadas en ellas.
 *    Se dibuja exactamente lo que devuelve GET /api/habitaciones.
 *    Por lo mismo desaparece la deduplicación por id/número: el índice único
 *    (hotel_id, numero) del esquema ya la garantiza.
 *
 * 2. MATCHEO RESERVA ↔ HABITACIÓN POR ID. El original tenía dos lógicas
 *    conviviendo (la grilla buscaba por `habitacion_numero`, la validación de
 *    disponibilidad por `habitacion_id`) y podían diferir. Con uuid el id es
 *    único y exacto, así que se usa uno solo.
 *
 * 3. FECHA POR DEFECTO EN LA ZONA DEL HOTEL. El original usaba
 *    new Date().toLocaleDateString('fr-CA'), o sea la zona del dispositivo: una
 *    tablet con el huso mal puesto mostraba el tablero del día equivocado.
 *    Arrancar en null además evita que el HTML del servidor y el del navegador
 *    difieran en el input.
 *
 * 4. FORMATO DE FECHAS A LA API. El GET sigue mandando ?fecha=YYYY-MM-DD, que es
 *    lo que exige /api/reservas/dia. Lo que se va es la conversión a mano
 *    ingreso.split('-').reverse().join('/') del alta: el backend nuevo acepta
 *    los dos formatos (ver fechaCalendaria en api/reservas/_lib/comun.ts) y
 *    tener dos formatos de fecha en la misma pantalla era una fuente de bugs sin
 *    ninguna contrapartida.
 *
 * 5. LOS ERRORES SE VEN. El original tapaba todo con toasts genéricos ("No se
 *    pudieron cargar las reservas del día") y dejaba la grilla dibujada: con la
 *    lista vacía, TODAS las habitaciones aparecían libres aunque estuvieran
 *    ocupadas. Acá un error de carga reemplaza la grilla por el mensaje real de
 *    la API con botón de reintentar: mejor no mostrar nada que mostrar algo
 *    falso en la pantalla con la que se recibe gente.
 *
 * 6. SOLAPAMIENTO COMPARANDO FECHAS, NO Date. validarDisponibilidad() del
 *    original construía `new Date("2025-03-10")` (UTC) y lo comparaba contra
 *    `new Date(r.fecha_checkin)` (hora local del dispositivo): con corrimiento
 *    de huso el resultado podía dar cualquier cosa. Se comparan las fechas como
 *    texto "YYYY-MM-DD", que es exacto y no depende de ninguna zona. Sigue
 *    siendo un chequeo previo del cliente sobre las reservas del día mostrado;
 *    la verdad la tiene el 409 del backend, que además dice con qué choca.
 *
 * 7. FORMATO EN PANTALLA. Las fechas de la tarjeta salían del crudo
 *    `fecha.split("T")[0]` ("2025-03-15") y los importes de un toLocaleString()
 *    sin moneda. Ahora van con los helpers compartidos: dd/mm/aaaa y la moneda
 *    configurada en el hotel, que en un SaaS ya no es siempre el peso.
 */

/* ─────────── CONTRATOS ─────────── */

/** Fila de GET /api/habitaciones (drizzle devuelve el row tal cual, camelCase). */
type Habitacion = {
  id: string;
  numero: number;
  tipo: string;
  capacidad: number;
};

type EstadoReserva = "activa" | "completada" | "cancelada";

/**
 * Fila de GET /api/reservas/dia (serializarReserva, snake_case).
 * `seña` va con eñe porque ese es el contrato real del backend, no un descuido.
 */
type ReservaDia = {
  id: string;
  habitacion_id: string;
  habitacion_numero?: number;
  cliente_nombre?: string;
  nombre_huesped: string | null;
  cantidad_personas: number | null;
  fecha_checkin: string;
  fecha_checkout: string;
  total_estadia: number;
  seña: number;
  forma_pago: string;
  estado: EstadoReserva;
  mascota: boolean;
  observaciones: string | null;
  codigo_confirmacion: string | null;
};

type Formulario = {
  nombre: string;
  dni: string;
  celular: string;
  patente: string;
  cantidadPersonas: string;
  habitacionId: string;
  ingreso: string;
  egreso: string;
  precio: string;
  sena: string;
  formaPago: string;
  mascota: boolean;
  observacionesMascota: string;
};

const FORMULARIO_VACIO: Formulario = {
  nombre: "",
  dni: "",
  celular: "",
  patente: "",
  cantidadPersonas: "1",
  habitacionId: "",
  ingreso: "",
  egreso: "",
  precio: "",
  sena: "",
  formaPago: "pendiente",
  mascota: false,
  observacionesMascota: "",
};

const FORMAS_PAGO_COBRADAS = ["efectivo", "tarjeta", "transferencia"] as const;

/* ─────────── AYUDAS ─────────── */

/**
 * ¿La reserva todavía no se cobró?
 *
 * El original comparaba con la cadena exacta "pendiente". Pero `forma_pago`
 * arrastra otros valores del mismo significado —"Seña Pendiente" lo escribe
 * PATCH /actualizar-sena y "Pendiente - Reserva Web" lo escriben las reservas
 * de la web—, y con esas una reserva impaga no mostraba el botón de cobro: había
 * que ir a buscarla a otra pantalla. Se mira la palabra, no la cadena entera.
 */
function pagoPendiente(formaPago: string | null | undefined): boolean {
  return (formaPago ?? "").toLowerCase().includes("pendiente");
}

function IconoPago({ formaPago }: { formaPago: string }) {
  const f = formaPago.toLowerCase();
  if (f.includes("efectivo")) return <DollarSign className="w-4 h-4" />;
  if (f.includes("tarjeta") || f.includes("transferencia")) {
    return <CreditCard className="w-4 h-4" />;
  }
  return <Clock className="w-4 h-4" />;
}

/** Devuelve el mensaje del primer problema encontrado, o null si está todo bien. */
function validarFormulario(
  f: Formulario,
  reservas: readonly ReservaDia[],
): string | null {
  if (
    !f.nombre.trim() ||
    !f.precio ||
    !f.ingreso ||
    !f.egreso ||
    !f.dni.trim() ||
    !f.celular.trim() ||
    !f.habitacionId
  ) {
    return "Faltan datos obligatorios: nombre, precio, fechas, DNI, celular y habitación son requeridos";
  }

  if (!/^\d{7,8}$/.test(f.dni.trim())) {
    return "El DNI debe contener solo números y tener entre 7 y 8 dígitos";
  }

  if (!/^\d{8,15}$/.test(f.celular.replace(/\s/g, ""))) {
    return "El celular debe contener solo números (8-15 dígitos)";
  }

  if (!(Number(f.precio) > 0)) return "El precio debe ser mayor a cero";

  const sena = f.sena === "" ? 0 : Number(f.sena);
  if (!Number.isFinite(sena) || sena < 0) {
    return "La seña no puede ser un monto negativo";
  }

  const personas = Number(f.cantidadPersonas);
  if (!Number.isInteger(personas) || personas < 1 || personas > 30) {
    return "La cantidad de personas tiene que ser un número entre 1 y 30";
  }

  // "YYYY-MM-DD" se compara como texto sin ambigüedad de husos.
  if (f.egreso <= f.ingreso) {
    return "La fecha de egreso debe ser posterior a la fecha de ingreso";
  }

  const choque = reservas.find(
    (r) =>
      r.habitacion_id === f.habitacionId &&
      r.estado !== "cancelada" &&
      f.ingreso < r.fecha_checkout.slice(0, 10) &&
      f.egreso > r.fecha_checkin.slice(0, 10),
  );

  if (choque) {
    return "Esa habitación ya está ocupada en el rango de fechas ingresado";
  }

  return null;
}

/* ─────────── PANTALLA ─────────── */

export default function PaginaReservasDia() {
  const router = useRouter();
  const toast = useToast();
  const { hotel, esDueño, cargando: cargandoSesion } = useSesion();

  const [fecha, setFecha] = useState<string | null>(null);

  const [habitaciones, setHabitaciones] = useState<Habitacion[]>([]);
  const [cargandoHabitaciones, setCargandoHabitaciones] = useState(true);
  const [errorHabitaciones, setErrorHabitaciones] = useState<string | null>(null);

  const [reservas, setReservas] = useState<ReservaDia[]>([]);
  const [cargandoReservas, setCargandoReservas] = useState(true);
  const [errorReservas, setErrorReservas] = useState<string | null>(null);

  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [formulario, setFormulario] = useState<Formulario>(FORMULARIO_VACIO);
  const [guardando, setGuardando] = useState(false);

  const [reservaCheckout, setReservaCheckout] = useState<ReservaDia | null>(null);
  const [reservaAEliminar, setReservaAEliminar] = useState<ReservaDia | null>(null);

  /*
   * Historial de cambios. Va acá y no solo en ver-reservas porque este tablero
   * es el que MÁS reservas muta: desde estas tarjetas se crea (POST /gestion),
   * se cierra (PATCH /checkout), se cancela (DELETE) y se cobra (PATCH /pago).
   * La pantalla donde se hacen los cambios tiene que ser la pantalla donde se
   * pueden leer.
   */
  const [reservaHistorial, setReservaHistorial] = useState<ReservaDia | null>(
    null,
  );

  const [reservaPago, setReservaPago] = useState<ReservaDia | null>(null);
  const [nuevaFormaPago, setNuevaFormaPago] = useState("");
  const [guardandoPago, setGuardandoPago] = useState(false);
  const [errorPago, setErrorPago] = useState<string | null>(null);

  const [reservaPendienteImpresion, setReservaPendienteImpresion] =
    useState<ReservaDia | null>(null);
  const [reservaAImprimir, setReservaAImprimir] = useState<ReservaDia | null>(null);

  const moneda = hotel?.moneda ?? "ARS";
  const zona =
    hotel?.zonaHoraria ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  /* ── carga de datos ── */

  // La fecha del tablero es la de HOY en el hotel, no la del dispositivo. Si la
  // sesión no trae hotel (falló la red), se cae a la zona del navegador antes
  // que dejar la pantalla sin fecha y sin datos.
  useEffect(() => {
    if (!cargandoSesion && fecha === null) setFecha(hoyEn(zona));
  }, [cargandoSesion, zona, fecha]);

  const cargarHabitaciones = useCallback(async () => {
    setCargandoHabitaciones(true);
    setErrorHabitaciones(null);
    try {
      const filas = await api.get<Habitacion[]>("/api/habitaciones");
      setHabitaciones(filas);
      // Igual que el original: la primera habitación queda preseleccionada en el
      // formulario para que el alta no arranque con el select vacío.
      setFormulario((f) =>
        f.habitacionId || filas.length === 0
          ? f
          : { ...f, habitacionId: filas[0].id },
      );
    } catch (e) {
      setHabitaciones([]);
      setErrorHabitaciones(mensajeDeError(e, "No se pudieron cargar las habitaciones"));
    } finally {
      setCargandoHabitaciones(false);
    }
  }, []);

  const cargarReservas = useCallback(async (dia: string) => {
    setCargandoReservas(true);
    setErrorReservas(null);
    try {
      setReservas(await api.get<ReservaDia[]>("/api/reservas/dia", { fecha: dia }));
    } catch (e) {
      setReservas([]);
      setErrorReservas(mensajeDeError(e, "No se pudieron cargar las reservas del día"));
    } finally {
      setCargandoReservas(false);
    }
  }, []);

  useEffect(() => {
    void cargarHabitaciones();
  }, [cargarHabitaciones]);

  useEffect(() => {
    if (fecha) void cargarReservas(fecha);
  }, [fecha, cargarReservas]);

  const refrescar = useCallback(async () => {
    if (fecha) await cargarReservas(fecha);
  }, [fecha, cargarReservas]);

  /* ── acciones ── */

  const registrar = async () => {
    // Copia de lo que se está por mandar: abajo el formulario se limpia y estos
    // valores todavía hacen falta para el aviso final.
    const datos = formulario;

    const problema = validarFormulario(datos, reservas);
    if (problema) {
      toast.error(problema);
      return;
    }

    setGuardando(true);
    try {
      await api.post("/api/reservas/gestion", {
        nombre_completo: datos.nombre.trim(),
        dni: datos.dni.trim(),
        celular: datos.celular.trim(),
        patente: datos.patente.trim() || null,
        cantidad_personas: Number(datos.cantidadPersonas),
        habitacion_id: datos.habitacionId,
        fecha_ingreso: datos.ingreso,
        fecha_egreso: datos.egreso,
        precio_total: Number(datos.precio),
        // Con eñe: es la clave que espera el backend.
        seña: datos.sena === "" ? 0 : Number(datos.sena),
        forma_pago: datos.formaPago,
        mascota: datos.mascota,
        observaciones_mascota: datos.observacionesMascota.trim() || null,
      });

      toast.success(
        datos.mascota
          ? "Reserva registrada correctamente (con mascota 🐾)"
          : "Reserva registrada correctamente",
      );

      // La habitación elegida se conserva, como en el original: se suelen cargar
      // varias reservas seguidas de la misma pieza.
      setFormulario({ ...FORMULARIO_VACIO, habitacionId: datos.habitacionId });
      setMostrarFormulario(false);

      // La reserva nueva aparece en la grilla sólo si ocupa el día que se está
      // mirando; se avisa cuando no es así para que nadie crea que no se guardó.
      if (fecha && (datos.ingreso > fecha || datos.egreso <= fecha)) {
        toast.info(
          `La reserva quedó cargada para el ${fechaCorta(datos.ingreso, zona)}: cambiá la fecha del tablero para verla.`,
        );
      }

      await refrescar();
    } catch (e) {
      toast.error(mensajeDeError(e, "Error al registrar reserva"));
    } finally {
      setGuardando(false);
    }
  };

  const confirmarCheckout = async () => {
    if (!reservaCheckout) return;
    await api.patch(`/api/reservas/${reservaCheckout.id}/checkout`, {});
    toast.success("Checkout realizado correctamente");
    await refrescar();
  };

  const confirmarCancelacion = async () => {
    if (!reservaAEliminar) return;
    await api.delete(`/api/reservas/${reservaAEliminar.id}`);
    toast.success("Reserva cancelada correctamente");
    await refrescar();
  };

  const actualizarPago = async () => {
    if (!reservaPago) return;
    if (!nuevaFormaPago) {
      setErrorPago("Debés seleccionar una forma de pago");
      return;
    }

    setGuardandoPago(true);
    setErrorPago(null);
    try {
      await api.patch(`/api/reservas/${reservaPago.id}/pago`, {
        forma_pago: nuevaFormaPago,
      });
      toast.success("Forma de pago actualizada correctamente");
      setReservaPago(null);
      await refrescar();
    } catch (e) {
      setErrorPago(mensajeDeError(e, "Error al actualizar el pago"));
    } finally {
      setGuardandoPago(false);
    }
  };

  const abrirModalPago = (reserva: ReservaDia) => {
    setNuevaFormaPago("");
    setErrorPago(null);
    setReservaPago(reserva);
  };

  /* ── derivados ── */

  const reservaPorHabitacion = useMemo(() => {
    const mapa = new Map<string, ReservaDia>();
    // Vienen ordenadas por check-in ascendente: si por alguna razón hubiera dos
    // en la misma pieza el mismo día, manda la que entró primero.
    for (const r of reservas) {
      if (!mapa.has(r.habitacion_id)) mapa.set(r.habitacion_id, r);
    }
    return mapa;
  }, [reservas]);

  const habitacionElegida = habitaciones.find(
    (h) => h.id === formulario.habitacionId,
  );

  const cargando = cargandoHabitaciones || cargandoReservas || fecha === null;
  const error = errorHabitaciones ?? errorReservas;

  const editar = (cambios: Partial<Formulario>) =>
    setFormulario((f) => ({ ...f, ...cambios }));

  const claseInput =
    "w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent placeholder-slate-400";
  const claseInputConIcono = `${claseInput} pl-12 pr-4`;
  const claseEtiqueta = "block text-sm font-medium text-slate-700 mb-2";

  return (
    <>
      <AccionesTopbar>
        <label htmlFor="fecha-tablero" className="sr-only">
          Fecha del tablero
        </label>
        <input
          id="fecha-tablero"
          type="date"
          value={fecha ?? ""}
          disabled={fecha === null}
          // Vaciar el campo se ignora: /api/reservas/dia exige una fecha.
          onChange={(e) => {
            if (e.target.value) setFecha(e.target.value);
          }}
          className="bg-surface-container border border-outline-variant rounded-xl px-3 py-2 text-on-surface text-sm focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
        />
        <button
          type="button"
          onClick={() => setMostrarFormulario((v) => !v)}
          className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            {mostrarFormulario ? "close" : "add"}
          </span>
          {mostrarFormulario ? "Cancelar" : "Nueva Reserva"}
        </button>
      </AccionesTopbar>

      <div className="space-y-6 max-w-7xl mx-auto">
        {/* ─────────── ALTA ─────────── */}
        {mostrarFormulario && (
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              void registrar();
            }}
            className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200"
          >
            <div className="flex items-center gap-3 mb-6">
              <div className="bg-emerald-600 p-2 rounded-lg">
                <User className="w-5 h-5 text-white" />
              </div>
              <h3 className="text-xl font-semibold text-slate-800">Nueva Reserva</h3>
            </div>

            <div className="mb-8">
              <h4 className="text-lg font-medium text-slate-700 mb-4 flex items-center gap-2">
                <User className="w-5 h-5 text-slate-600" />
                Datos del Cliente
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className={claseEtiqueta} htmlFor="nombre">
                    Nombre completo *
                  </label>
                  <input
                    id="nombre"
                    type="text"
                    placeholder="Ej: Juan Pérez"
                    value={formulario.nombre}
                    onChange={(e) => editar({ nombre: e.target.value })}
                    className={claseInput}
                  />
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="dni">
                    DNI / Documento *
                  </label>
                  <div className="relative">
                    <IdCard className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                      id="dni"
                      type="text"
                      inputMode="numeric"
                      placeholder="12345678"
                      value={formulario.dni}
                      onChange={(e) => editar({ dni: e.target.value })}
                      className={claseInputConIcono}
                    />
                  </div>
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="celular">
                    Número de celular *
                  </label>
                  <div className="relative">
                    <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                      id="celular"
                      type="tel"
                      placeholder="11 1234-5678"
                      value={formulario.celular}
                      onChange={(e) => editar({ celular: e.target.value })}
                      className={claseInputConIcono}
                    />
                  </div>
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="patente">
                    Patente del vehículo
                  </label>
                  <div className="relative">
                    <Car className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                      id="patente"
                      type="text"
                      placeholder="ABC123 (opcional)"
                      value={formulario.patente}
                      onChange={(e) => editar({ patente: e.target.value })}
                      className={claseInputConIcono}
                    />
                  </div>
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="personas">
                    Cantidad de personas
                    {habitacionElegida
                      ? ` (capacidad: ${habitacionElegida.capacidad})`
                      : ""}
                  </label>
                  <div className="relative">
                    <Users className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                      id="personas"
                      type="number"
                      min={1}
                      max={30}
                      value={formulario.cantidadPersonas}
                      onChange={(e) => editar({ cantidadPersonas: e.target.value })}
                      className={claseInputConIcono}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mb-6">
              <h4 className="text-lg font-medium text-slate-700 mb-4 flex items-center gap-2">
                <House className="w-5 h-5 text-slate-600" />
                Datos de la Reserva
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className={claseEtiqueta} htmlFor="habitacion">
                    Habitación *
                  </label>
                  <select
                    id="habitacion"
                    value={formulario.habitacionId}
                    onChange={(e) => editar({ habitacionId: e.target.value })}
                    disabled={habitaciones.length === 0}
                    className={`${claseInput} disabled:opacity-60`}
                  >
                    {habitaciones.length === 0 && (
                      <option value="">Sin habitaciones cargadas</option>
                    )}
                    {habitaciones.map((hab) => (
                      <option key={hab.id} value={hab.id}>
                        Habitación {hab.numero} ({hab.tipo})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="ingreso">
                    Fecha de ingreso *
                  </label>
                  <input
                    id="ingreso"
                    type="date"
                    value={formulario.ingreso}
                    onChange={(e) => editar({ ingreso: e.target.value })}
                    className={claseInput}
                  />
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="egreso">
                    Fecha de egreso *
                  </label>
                  <input
                    id="egreso"
                    type="date"
                    value={formulario.egreso}
                    onChange={(e) => editar({ egreso: e.target.value })}
                    className={claseInput}
                  />
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="precio">
                    Precio total *
                  </label>
                  <div className="relative">
                    <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                      id="precio"
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="0"
                      value={formulario.precio}
                      onChange={(e) => editar({ precio: e.target.value })}
                      className={claseInputConIcono}
                    />
                  </div>
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="sena">
                    Seña
                  </label>
                  <div className="relative">
                    <DollarSign className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <input
                      id="sena"
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="0"
                      value={formulario.sena}
                      onChange={(e) => editar({ sena: e.target.value })}
                      className={claseInputConIcono}
                    />
                  </div>
                </div>

                <div>
                  <label className={claseEtiqueta} htmlFor="forma-pago">
                    Forma de pago
                  </label>
                  <select
                    id="forma-pago"
                    value={formulario.formaPago}
                    onChange={(e) => editar({ formaPago: e.target.value })}
                    className={claseInput}
                  >
                    <option value="pendiente">Pendiente</option>
                    {FORMAS_PAGO_COBRADAS.map((f) => (
                      <option key={f} value={f}>
                        {f.charAt(0).toUpperCase() + f.slice(1)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="mb-6">
              <h4 className="text-lg font-medium text-slate-700 mb-4 flex items-center gap-2">
                <Heart className="w-5 h-5 text-slate-600" />
                Información de Mascota (Opcional)
              </h4>
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    id="mascota"
                    checked={formulario.mascota}
                    onChange={(e) => editar({ mascota: e.target.checked })}
                    className="w-5 h-5 text-blue-600 border-slate-300 rounded focus:ring-2 focus:ring-blue-500"
                  />
                  <label
                    htmlFor="mascota"
                    className="text-slate-700 font-medium cursor-pointer"
                  >
                    El huésped viaja con mascota pequeña (+$7,000)
                  </label>
                </div>
                {formulario.mascota && (
                  <>
                    {/*
                      El recargo NUNCA se sumó solo: el original mostraba el
                      "+$7,000" en la etiqueta y no tocaba ningún monto. Se deja
                      igual —el precio de la mascota lo decide el hotel— pero
                      ahora lo dice, en vez de que se pierda plata en silencio.
                    */}
                    <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      El recargo no se suma solo: acordate de incluirlo en el
                      precio total.
                    </p>
                    <div>
                      <label className={claseEtiqueta} htmlFor="obs-mascota">
                        Observaciones sobre la mascota
                      </label>
                      <textarea
                        id="obs-mascota"
                        placeholder="Ej: Perro pequeño, requiere cama especial..."
                        value={formulario.observacionesMascota}
                        onChange={(e) =>
                          editar({ observacionesMascota: e.target.value })
                        }
                        className={`${claseInput} min-h-[80px]`}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="submit"
                disabled={guardando || habitaciones.length === 0}
                className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white px-6 py-3 rounded-xl font-medium transition-colors duration-200 flex items-center gap-2"
              >
                <CircleCheckBig className="w-5 h-5" />
                {guardando ? "Registrando..." : "Registrar reserva"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMostrarFormulario(false);
                  setFormulario((f) => ({
                    ...FORMULARIO_VACIO,
                    habitacionId: f.habitacionId,
                  }));
                }}
                className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-3 rounded-xl font-medium transition-colors duration-200"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}

        {/*
          Un día sin reservas y un día que no llegó a cargar se ven igual en la
          grilla: todo verde. Este cartel es la única forma de distinguirlos.
        */}
        {!cargando && !error && habitaciones.length > 0 && reservas.length === 0 && (
          <p className="flex items-center gap-2 text-sm text-on-surface-variant">
            <CalendarX className="w-4 h-4" aria-hidden="true" />
            No hay reservas para esta fecha: las {habitaciones.length} habitaciones
            figuran disponibles.
          </p>
        )}

        {/* ─────────── GRILLA ─────────── */}
        {error ? (
          /*
           * Sin datos NO se dibuja la grilla: con la lista de reservas vacía
           * todas las habitaciones se verían libres, que es peor que no ver
           * nada en la pantalla con la que se recibe gente.
           */
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center gap-3 bg-error-container border border-error/20 text-on-error-container rounded-xl px-4 py-3"
          >
            <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-sm font-medium flex-1">{error}</span>
            <button
              type="button"
              onClick={() => {
                if (errorHabitaciones) void cargarHabitaciones();
                if (errorReservas) void refrescar();
              }}
              className="self-start sm:self-auto bg-white/60 hover:bg-white text-on-error-container font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : cargando ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="bg-white rounded-2xl shadow-lg p-5 border border-slate-200 space-y-4"
                aria-busy="true"
              >
                <div className="flex items-center gap-2">
                  <Skeleton className="h-8 w-8" redondeo="rounded-lg" />
                  <Skeleton className="h-5 w-24" redondeo="rounded-lg" />
                </div>
                <Skeleton className="h-20 w-full" redondeo="rounded-lg" />
                <Skeleton className="h-9 w-full" redondeo="rounded-lg" />
              </div>
            ))}
          </div>
        ) : habitaciones.length === 0 ? (
          <div className="bg-white rounded-2xl shadow-lg border border-slate-200">
            <EstadoVacio
              icono={House}
              titulo="Todavía no hay habitaciones cargadas"
              descripcion={
                esDueño
                  ? "Cargá las habitaciones del hotel para empezar a ver el tablero del día."
                  : "Pedile al dueño que cargue las habitaciones del hotel: sin ellas no hay tablero que mostrar."
              }
              accion={
                esDueño
                  ? {
                      etiqueta: "Cargar habitaciones",
                      alHacerClick: () => router.push("/agregar-habitacion"),
                    }
                  : undefined
              }
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
            {habitaciones.map((hab) => {
              const datos = reservaPorHabitacion.get(hab.id);
              const ocupada = Boolean(datos);

              return (
                <div
                  key={hab.id}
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
                              {datos.nombre_huesped ??
                                datos.cliente_nombre ??
                                "Sin nombre"}
                            </span>
                          </div>

                          <div className="space-y-1 text-sm text-slate-600">
                            <div>Check-in: {fechaCorta(datos.fecha_checkin, zona)}</div>
                            <div>
                              Check-out: {fechaCorta(datos.fecha_checkout, zona)}
                            </div>
                            {datos.cantidad_personas ? (
                              <div className="flex items-center gap-1">
                                <Users className="w-3 h-3" />
                                {datos.cantidad_personas} persona
                                {datos.cantidad_personas !== 1 ? "s" : ""}
                              </div>
                            ) : null}
                            <div className="font-semibold text-slate-800">
                              {formatearMoneda(datos.total_estadia, moneda)}
                            </div>
                            {datos.seña > 0 && (
                              <div className="flex items-center gap-1 text-amber-600 font-medium mt-1">
                                <Clock className="w-3 h-3" />
                                <span>
                                  Seña: {formatearMoneda(datos.seña, moneda)}
                                </span>
                              </div>
                            )}
                            {datos.mascota && (
                              <div className="flex items-center gap-1 text-slate-700">
                                <Heart className="w-3 h-3" />
                                <span>Viaja con mascota</span>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-2 mt-2">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                                pagoPendiente(datos.forma_pago)
                                  ? "text-amber-600 bg-amber-50"
                                  : "text-emerald-600 bg-emerald-50"
                              }`}
                            >
                              <IconoPago formaPago={datos.forma_pago} />
                              {datos.forma_pago}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${
                                datos.estado === "completada"
                                  ? "bg-green-100 text-green-700"
                                  : datos.estado === "cancelada"
                                    ? "bg-red-100 text-red-700"
                                    : "bg-blue-100 text-blue-700"
                              }`}
                            >
                              {datos.estado === "completada"
                                ? "✓ Completada"
                                : datos.estado === "cancelada"
                                  ? "✕ Cancelada"
                                  : "Activa"}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            className="w-full bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                            onClick={() => setReservaPendienteImpresion(datos)}
                          >
                            <Printer className="w-4 h-4" />
                            Imprimir Ticket
                          </button>

                          {pagoPendiente(datos.forma_pago) && (
                            <button
                              type="button"
                              className="w-full bg-amber-500 hover:bg-amber-600 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200"
                              onClick={() => abrirModalPago(datos)}
                            >
                              Marcar como pagado
                            </button>
                          )}

                          {/*
                            Las ramas de "completada" y "cancelada" son
                            defensivas: /api/reservas/dia no devuelve canceladas,
                            y el checkout adelanta la fecha de salida, así que la
                            reserva desaparece del tablero apenas se confirma.
                          */}
                          {datos.estado === "activa" && (
                            <button
                              type="button"
                              className="w-full bg-slate-800 hover:bg-slate-900 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                              onClick={() => setReservaCheckout(datos)}
                            >
                              <CircleCheckBig className="w-4 h-4" />
                              Checkout
                            </button>
                          )}

                          {datos.estado === "completada" && (
                            <p className="w-full bg-green-100 text-green-700 px-3 py-2 rounded-lg text-sm font-medium text-center">
                              ✓ Checkout realizado
                            </p>
                          )}

                          {esDueño && datos.estado !== "cancelada" && (
                            <button
                              type="button"
                              className="w-full bg-red-600 hover:bg-red-700 text-white px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                              onClick={() => setReservaAEliminar(datos)}
                            >
                              <X className="w-4 h-4" />
                              Cancelar Reserva
                            </button>
                          )}

                          {/* Quién tocó esta reserva y qué cambió. Es lo
                              primero que hay que abrir cuando el huésped dice
                              que la reserva no era así. */}
                          <button
                            type="button"
                            className="w-full bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 px-3 py-2 rounded-lg text-sm font-medium transition-colors duration-200 flex items-center justify-center gap-2"
                            onClick={() => setReservaHistorial(datos)}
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
        )}

        <button
          type="button"
          onClick={() => router.back()}
          className="inline-flex items-center gap-2 text-slate-600 hover:text-slate-800 transition-colors duration-200"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver atrás
        </button>
      </div>

      {/* ─────────── DIÁLOGOS ─────────── */}

      <ConfirmModal
        abierto={reservaCheckout !== null}
        alCerrar={() => setReservaCheckout(null)}
        alConfirmar={confirmarCheckout}
        titulo="Confirmar Checkout"
        mensaje={
          reservaCheckout
            ? `¿Confirmás el checkout de ${
                reservaCheckout.nombre_huesped ?? "la reserva"
              } en la habitación ${reservaCheckout.habitacion_numero ?? "?"}? La habitación queda disponible.`
            : ""
        }
        textoConfirmar="Confirmar Checkout"
        tipo="advertencia"
      />

      <ConfirmModal
        abierto={reservaAEliminar !== null}
        alCerrar={() => setReservaAEliminar(null)}
        alConfirmar={confirmarCancelacion}
        titulo="Cancelar Reserva"
        mensaje={
          reservaAEliminar
            ? `¿Cancelás la reserva de ${
                reservaAEliminar.nombre_huesped ?? "esta habitación"
              }? Deja de ocupar la habitación, pero queda registrada en el historial.`
            : ""
        }
        textoConfirmar="Sí, cancelar"
        textoCancelar="Volver"
        tipo="peligro"
      />

      {/* Línea de tiempo de la reserva. El componente pide el historial recién
          al abrirse, así que tenerlo montado acá no cuesta una consulta. */}
      <HistorialReserva
        reservaId={reservaHistorial?.id ?? null}
        alCerrar={() => setReservaHistorial(null)}
        etiqueta={
          reservaHistorial
            ? reservaHistorial.codigo_confirmacion ??
              reservaHistorial.nombre_huesped ??
              `#${reservaHistorial.id.slice(0, 8)}`
            : undefined
        }
        moneda={moneda}
      />

      <Modal
        abierto={reservaPago !== null}
        alCerrar={() => {
          if (!guardandoPago) setReservaPago(null);
        }}
        titulo="Actualizar Forma de Pago"
        tamaño="sm"
      >
        <div className="space-y-4">
          {reservaPago && (
            <p className="text-sm text-slate-600">
              {reservaPago.nombre_huesped ?? "Reserva"} · Total{" "}
              {formatearMoneda(reservaPago.total_estadia, moneda)}
              {reservaPago.seña > 0 && (
                <>
                  {" "}
                  · Seña {formatearMoneda(reservaPago.seña, moneda)} · Pendiente{" "}
                  <strong>
                    {formatearMoneda(
                      reservaPago.total_estadia - reservaPago.seña,
                      moneda,
                    )}
                  </strong>
                </>
              )}
            </p>
          )}

          <div>
            <label className={claseEtiqueta} htmlFor="nueva-forma-pago">
              Seleccioná la forma de pago
            </label>
            <select
              id="nueva-forma-pago"
              value={nuevaFormaPago}
              onChange={(e) => {
                setNuevaFormaPago(e.target.value);
                setErrorPago(null);
              }}
              className={claseInput}
            >
              <option value="">Seleccioná una opción</option>
              {FORMAS_PAGO_COBRADAS.map((f) => (
                <option key={f} value={f}>
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </option>
              ))}
            </select>
          </div>

          {errorPago && (
            <p
              role="alert"
              className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
            >
              {errorPago}
            </p>
          )}

          <div className="flex gap-3 justify-end pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setReservaPago(null)}
              disabled={guardandoPago}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void actualizarPago()}
              disabled={!nuevaFormaPago || guardandoPago}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {guardandoPago ? "Guardando..." : "Actualizar"}
            </button>
          </div>
        </div>
      </Modal>

      {/*
        Instrucciones de impresión: mismo paso previo que el original, porque en
        el mostrador el diálogo del navegador arranca en "Guardar como PDF" y el
        ticket se pierde. El texto se acortó a lo accionable.
      */}
      <Modal
        abierto={reservaPendienteImpresion !== null}
        alCerrar={() => setReservaPendienteImpresion(null)}
        titulo="Antes de imprimir"
        tamaño="md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 bg-amber-50 border-2 border-amber-300 rounded-lg p-4">
            <Printer className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-sm text-amber-800 font-semibold">
              El diálogo del navegador aparece con &quot;Guardar como PDF&quot;
              elegido. Hay que cambiarlo antes de tocar cualquier botón.
            </p>
          </div>

          <ol className="list-decimal list-inside space-y-2 text-slate-700 text-sm">
            <li>
              Buscá el desplegable <strong>Impresora</strong>, arriba a la
              izquierda del diálogo.
            </li>
            <li>
              Elegí la <strong>impresora térmica</strong> (GADNIC TP-450S).
            </li>
            <li>
              Tocá <strong>Imprimir</strong>, no &quot;Guardar&quot;.
            </li>
          </ol>

          <p className="text-xs text-slate-500">
            Si la dejás como impresora predeterminada en Windows, se elige sola.
          </p>

          <div className="flex gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => {
                setReservaAImprimir(reservaPendienteImpresion);
                setReservaPendienteImpresion(null);
              }}
              className="flex-1 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium transition-colors"
            >
              Entendido, imprimir
            </button>
            <button
              type="button"
              onClick={() => setReservaPendienteImpresion(null)}
              className="flex-1 bg-slate-200 hover:bg-slate-300 text-slate-700 px-4 py-2 rounded-lg font-medium transition-colors"
            >
              Cancelar
            </button>
          </div>
        </div>
      </Modal>

      {reservaAImprimir && (
        <TicketAlojamiento
          reserva={reservaAImprimir}
          // Con el hotel ya en mano el comprobante no espera una llamada de red
          // con el huésped parado en el mostrador.
          hotel={hotel}
          onClose={() => setReservaAImprimir(null)}
        />
      )}
    </>
  );
}

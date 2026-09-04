"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  CircleAlert,
  DollarSign,
  FileText,
  Home,
  LoaderCircle,
  Pencil,
  Receipt,
  Save,
  Trash2,
  TrendingDown,
  XCircle,
} from "lucide-react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { SkeletonTable } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useTituloPanel } from "@/components/CabeceraPanel";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { hoyEn } from "@/lib/fechas";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Alta y listado de gastos operativos del día. Port de src/RegistrarGasto.jsx.
 *
 * Se conserva tal cual la forma de trabajar de la recepción: un formulario
 * arriba (habitación opcional, monto, descripción), abajo la lista de lo que se
 * cargó HOY, el lápiz sube el gasto al mismo formulario para editarlo y el
 * tacho pide confirmación. Sigue sin haber selector de fecha: esta pantalla ve
 * el día de hoy y nada más, igual que siempre.
 *
 * Lo que cambia, y por qué:
 *
 *   - EL "HOY" ES EL DEL HOTEL, NO EL DE BUENOS AIRES. El original tenía
 *     America/Argentina/Buenos_Aires escrito en el código
 *     (obtenerHoyArgentinaISO). Acá la zona sale de `hoteles.zona_horaria` vía
 *     useSesion(), así que un hotel en Brasil o en Chile ve su propio día. Por
 *     eso el primer fetch espera a que resuelva la sesión.
 *
 *   - EL ROL VIENE DE LA SESIÓN, NO DEL JWT. `esDueño` sale de
 *     GET /api/auth/sesion; la cookie es httpOnly y no hay token que decodificar
 *     en el navegador. La vista condicional (las 3 tarjetas de resumen, la
 *     columna Fecha vs Hora) es la misma.
 *
 *   - GUARDAR YA NO VACÍA LA TABLA. El original compartía un único `cargando`
 *     entre el fetch, el alta y el borrado, así que al registrar un gasto la
 *     lista de abajo desaparecía y volvía. Acá el spinner del botón y el
 *     esqueleto de la tabla son dos estados distintos, y el esqueleto sólo
 *     aparece cuando todavía no hay nada que mostrar.
 *
 *   - LOS ERRORES SE VEN. La carga fallida mostraba un toast genérico ("Error al
 *     cargar gastos del día") y dejaba la tabla vacía sin explicación; ahora
 *     queda un cartel con el mensaje real de la API y un botón de reintentar.
 *
 *   - PLATA FORMATEADA COMO EN EL RESTO DEL SISTEMA. El original usaba
 *     `$${valor.toLocaleString()}` crudo, que en el promedio escupía cosas como
 *     "$3.333,3333333333335". Acá va formatearMoneda() con la moneda del hotel,
 *     igual que el Panel Ejecutivo.
 *
 *   - EL CAMPO "HABITACIÓN" ES EL NÚMERO DE HABITACIÓN. Era la ambigüedad
 *     histórica de la pantalla: se llama habitacion_id pero el placeholder pide
 *     un número. El backend porteado lo resolvió del lado del número (ver
 *     resolverHabitacion en src/app/api/gastos/_comun.ts), así que el input
 *     sigue siendo libre pero ahora ofrece las habitaciones que existen y un
 *     número inexistente devuelve un error visible en vez de guardar el gasto
 *     como general en silencio.
 *
 * Lo que NO se toca aunque llame la atención: cualquier empleado puede editar y
 * borrar gastos ajenos (control interno, decisión de producto), no hay forma de
 * consultar gastos de días anteriores desde acá, y el listado se recarga entero
 * después de cada operación en vez de actualizarse en memoria.
 */

/* ─────────── CONTRATO CON LA API ─────────── */

/**
 * Lo que devuelve serializarGasto() en GET /api/gastos/dia.
 *
 * `habitacion_id` es el NÚMERO de habitación, no el uuid de la fila: es lo que
 * la pantalla imprime y lo que reenvía al editar.
 */
type Gasto = {
  id: string;
  habitacion_id: number | null;
  descripcion: string;
  monto: number;
  /** "AAAA-MM-DDTHH:mm:ss" en la zona horaria del hotel, sin offset. */
  fecha: string;
};

/** POST y PUT devuelven { mensaje, gasto }; DELETE, sólo { mensaje }. */
type RespuestaGasto = { mensaje: string; gasto: Gasto };

/** Las columnas que expone GET /api/habitaciones (fila completa de la tabla). */
type Habitacion = { id: string; numero: number; tipo: string };

/* ─────────── FECHAS ─────────── */

const PARTES_FECHA = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

/*
 * La API ya manda la hora de pared del hotel, así que estos dos helpers cortan
 * el string y listo. Pasarlo por new Date() sería reinterpretarlo como hora del
 * navegador: la recepcionista que mira desde su casa en otro huso vería los
 * gastos corridos. Es el mismo criterio que en /actividades.
 */

/** "2026-09-04T21:30:00" → "04/09/2026". */
function fechaCorta(valor: string): string {
  const m = PARTES_FECHA.exec(valor);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

/** "2026-09-04T21:30:00" → "21:30". */
function horaCorta(valor: string): string {
  const m = PARTES_FECHA.exec(valor);
  return m?.[4] ? `${m[4]}:${m[5]}` : "—";
}

/** "2026-09-04" → "04/09/2026". Para el subtítulo del listado. */
function fechaCortaDesdeYMD(ymd: string): string {
  const m = PARTES_FECHA.exec(ymd);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ymd;
}

/* ─────────── FORMULARIO ─────────── */

type Formulario = {
  /** Número de habitación tipeado a mano. "" = gasto general. */
  habitacion: string;
  descripcion: string;
  monto: string;
};

const FORMULARIO_VACIO: Formulario = {
  habitacion: "",
  descripcion: "",
  monto: "",
};

const CLASE_CAMPO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-transparent placeholder-slate-400";

const ID_LISTA_HABITACIONES = "habitaciones-del-hotel";

/* ─────────── PANTALLA ─────────── */

export default function PaginaRegistrarGasto() {
  const toast = useToast();
  const { hotel, esDueño } = useSesion();

  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [habitaciones, setHabitaciones] = useState<Habitacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formulario, setFormulario] = useState<Formulario>(FORMULARIO_VACIO);
  const [guardando, setGuardando] = useState(false);
  /** El gasto que está arriba en el formulario. La descripción es para el cartel. */
  const [edicion, setEdicion] = useState<{ id: string; descripcion: string } | null>(
    null,
  );
  const [idAEliminar, setIdAEliminar] = useState<string | null>(null);

  const refDescripcion = useRef<HTMLTextAreaElement>(null);

  const zonaHoraria = hotel?.zonaHoraria ?? null;
  const moneda = hotel?.moneda ?? "ARS";

  // El original ponía "Editar Gasto" en la barra al entrar en edición.
  useTituloPanel(edicion ? "Editar Gasto" : "Registrar Gasto");

  /* ── Carga ── */

  /*
   * El día se recalcula en cada fetch, no una vez al montar: la recepción deja
   * esta pantalla abierta toda la noche y a la medianoche del hotel el listado
   * tiene que pasar solo al día nuevo en el primer refetch.
   */
  const cargarGastos = useCallback(async () => {
    if (!zonaHoraria) return;
    setCargando(true);
    setError(null);
    try {
      // Ruta canónica. /api/gastos-dia (con guion) es el alias que existe sólo
      // para el frontend viejo y se puede borrar cuando éste lo reemplace.
      setGastos(
        await api.get<Gasto[]>("/api/gastos/dia", { fecha: hoyEn(zonaHoraria) }),
      );
    } catch (excepcion) {
      setGastos([]);
      setError(
        mensajeDeError(excepcion, "No se pudieron cargar los gastos del día"),
      );
    } finally {
      setCargando(false);
    }
  }, [zonaHoraria]);

  useEffect(() => {
    void cargarGastos();
  }, [cargarGastos]);

  /*
   * Sugerencias para el campo "Habitación". No es un select: el input sigue
   * siendo libre, igual que siempre. Si el pedido falla no se avisa nada y el
   * campo queda exactamente como el del original — es una ayuda, no un
   * requisito para cargar el gasto.
   */
  useEffect(() => {
    let vivo = true;
    api
      .get<Habitacion[]>("/api/habitaciones")
      .then((lista) => vivo && setHabitaciones(lista))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  /* ── Resumen del día (se calcula acá, el backend no lo manda) ── */

  const totalEgresos = useMemo(
    () => gastos.reduce((suma, gasto) => suma + gasto.monto, 0),
    [gastos],
  );
  const gastoPromedio = gastos.length > 0 ? totalEgresos / gastos.length : 0;

  /* ── Formulario ── */

  const cancelarEdicion = useCallback(() => {
    setFormulario(FORMULARIO_VACIO);
    setEdicion(null);
  }, []);

  const cargarParaEditar = (gasto: Gasto) => {
    setFormulario({
      habitacion: gasto.habitacion_id !== null ? String(gasto.habitacion_id) : "",
      descripcion: gasto.descripcion,
      monto: String(gasto.monto),
    });
    setEdicion({ id: gasto.id, descripcion: gasto.descripcion });
    // El formulario está arriba de todo: sin esto se toca el lápiz y no pasa
    // nada visible. preventScroll para que el foco no pelee con el scroll suave.
    window.scrollTo({ top: 0, behavior: "smooth" });
    refDescripcion.current?.focus({ preventScroll: true });
  };

  const guardar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();

    const descripcion = formulario.descripcion.trim();
    const montoCrudo = formulario.monto.trim();

    // Textos exactos del original: son los que la recepción tiene aprendidos.
    if (!descripcion || !montoCrudo) {
      toast.error("La descripción y el monto son obligatorios");
      return;
    }

    // Number.isFinite y no isNaN: el original dejaba pasar Infinity, que se
    // guardaba y envenenaba para siempre las sumas del día y del mes.
    const monto = Number.parseFloat(montoCrudo);
    if (!Number.isFinite(monto) || monto <= 0) {
      toast.error("El monto debe ser un número positivo");
      return;
    }

    const habitacion = formulario.habitacion.trim();

    setGuardando(true);
    try {
      const cuerpo = {
        descripcion,
        monto,
        // Se manda el texto tal cual, sin parseInt. El original convertía "1.5"
        // en la habitación 1 sin decir nada; el backend, con el string, contesta
        // "Habitación inválida" y el gasto no se guarda mal.
        habitacion_id: habitacion === "" ? null : habitacion,
      };

      const respuesta = edicion
        ? await api.put<RespuestaGasto>(`/api/gastos/${edicion.id}`, cuerpo)
        : await api.post<RespuestaGasto>("/api/gastos", cuerpo);

      toast.success(respuesta.mensaje);
      cancelarEdicion();
      await cargarGastos();
    } catch (excepcion) {
      toast.error(mensajeDeError(excepcion, "No se pudo guardar el gasto"));
    } finally {
      setGuardando(false);
    }
  };

  // Sin try/catch a propósito: ConfirmModal espera la promesa, cierra si sale
  // bien y deja el diálogo abierto con el mensaje de la API si falla.
  const eliminarGasto = async () => {
    if (!idAEliminar) return;
    const { mensaje } = await api.delete<{ mensaje: string }>(
      `/api/gastos/${idAEliminar}`,
    );
    toast.success(mensaje);
    // Si el borrado estaba abierto en el formulario, el PUT siguiente sería un
    // 404: se cierra la edición junto con la fila.
    if (edicion?.id === idAEliminar) cancelarEdicion();
    await cargarGastos();
  };

  /* ── Render ── */

  // El esqueleto sólo cuando todavía no hay nada: los refetch posteriores a cada
  // alta, edición y baja no hacen desaparecer la tabla.
  const mostrandoEsqueleto = cargando && gastos.length === 0;
  const listaOculta = !cargando && error !== null && gastos.length === 0;

  const puedeGuardar =
    !guardando && formulario.descripcion.trim() !== "" && formulario.monto.trim() !== "";

  return (
    <>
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
              onClick={() => void cargarGastos()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* Formulario de alta y edición */}
        <form
          onSubmit={guardar}
          className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200"
        >
          {edicion && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
              <div className="flex items-center gap-2 text-blue-700">
                <Pencil className="w-5 h-5 shrink-0" aria-hidden="true" />
                {/*
                 * El original mostraba "Editando gasto #<id>". Ahora los ids son
                 * uuid y un "#3f2a…" no le dice nada a nadie: se muestra la
                 * descripción, que es como la recepción reconoce el gasto.
                 */}
                <span className="font-medium truncate min-w-0">
                  Editando gasto: {edicion.descripcion}
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Habitación (opcional) */}
            <div>
              <label
                htmlFor="habitacion"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Habitación <span className="text-slate-400 text-xs">(Opcional)</span>
              </label>
              <div className="relative">
                <Home
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="habitacion"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  list={habitaciones.length > 0 ? ID_LISTA_HABITACIONES : undefined}
                  placeholder="Solo si es gasto específico de habitación"
                  value={formulario.habitacion}
                  onChange={(e) =>
                    setFormulario({ ...formulario, habitacion: e.target.value })
                  }
                  className={CLASE_CAMPO}
                />
                {habitaciones.length > 0 && (
                  <datalist id={ID_LISTA_HABITACIONES}>
                    {/*
                     * `label` y no hijos: es lo que la especificación dice que
                     * hay que usar en un datalist para que todos los navegadores
                     * inserten el número y muestren el tipo como ayuda. Con el
                     * texto adentro, Firefox y Chrome no coinciden.
                     */}
                    {habitaciones.map((habitacion) => (
                      <option
                        key={habitacion.id}
                        value={habitacion.numero}
                        label={habitacion.tipo}
                      />
                    ))}
                  </datalist>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Dejar vacío para gastos generales (compras, insumos, etc.)
              </p>
            </div>

            {/* Monto */}
            <div>
              <label
                htmlFor="monto"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Monto *
              </label>
              <div className="relative">
                <DollarSign
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="monto"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={formulario.monto}
                  onChange={(e) =>
                    setFormulario({ ...formulario, monto: e.target.value })
                  }
                  className={CLASE_CAMPO}
                />
              </div>
            </div>

            {/* Descripción */}
            <div className="md:col-span-2">
              <label
                htmlFor="descripcion"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Descripción del gasto / compra *
              </label>
              <div className="relative">
                <FileText
                  className="absolute left-3 top-3 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <textarea
                  id="descripcion"
                  ref={refDescripcion}
                  rows={3}
                  // El backend corta en 500: avisar acá es mejor que un 400.
                  maxLength={500}
                  placeholder="Ej: Compra de bebidas, pedido de insumos para restaurante, compra de amenities, reparación de equipos, limpieza profunda..."
                  value={formulario.descripcion}
                  onChange={(e) =>
                    setFormulario({ ...formulario, descripcion: e.target.value })
                  }
                  className={`${CLASE_CAMPO} resize-none`}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 mt-6">
            <button
              type="submit"
              disabled={!puedeGuardar}
              className="flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            >
              {guardando ? (
                <LoaderCircle className="w-5 h-5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-5 h-5" aria-hidden="true" />
              )}
              {edicion ? "Actualizar Gasto" : "Registrar Gasto"}
            </button>

            {edicion && (
              <button
                type="button"
                onClick={cancelarEdicion}
                disabled={guardando}
                className="flex items-center justify-center gap-2 bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <XCircle className="w-5 h-5" aria-hidden="true" />
                Cancelar Edición
              </button>
            )}
          </div>
        </form>

        {/* Resumen del día: sólo lo ve el dueño, igual que en el original */}
        {esDueño && (
          <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-gradient-to-r from-red-50 to-red-100 p-4 rounded-xl">
                <div className="flex items-center gap-3">
                  <Receipt
                    className="w-8 h-8 text-red-600 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-red-600 font-medium">Total Gastos</p>
                    <p className="text-2xl font-bold text-red-700">{gastos.length}</p>
                  </div>
                </div>
              </div>

              <div className="bg-gradient-to-r from-orange-50 to-orange-100 p-4 rounded-xl">
                <div className="flex items-center gap-3">
                  <TrendingDown
                    className="w-8 h-8 text-orange-600 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-orange-600 font-medium">
                      Total Egresos
                    </p>
                    <p className="text-2xl font-bold text-orange-700 truncate">
                      {formatearMoneda(totalEgresos, moneda)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="bg-gradient-to-r from-amber-50 to-amber-100 p-4 rounded-xl">
                <div className="flex items-center gap-3">
                  <DollarSign
                    className="w-8 h-8 text-amber-600 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-sm text-amber-600 font-medium">
                      Gasto Promedio
                    </p>
                    <p className="text-2xl font-bold text-amber-700 truncate">
                      {formatearMoneda(gastoPromedio, moneda)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Listado del día */}
        {!listaOculta && (
          <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
            <div className="p-6 border-b border-slate-200">
              <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
                <Receipt className="w-6 h-6 text-red-600" aria-hidden="true" />
                {esDueño ? "Gastos del Día" : "Gastos Registrados Hoy"} (
                {gastos.length})
              </h3>
              {!esDueño && zonaHoraria && (
                <p className="text-sm text-slate-600 mt-1">
                  {/* El día del hotel, no el del navegador de quien mira. */}
                  Gastos registrados el {fechaCortaDesdeYMD(hoyEn(zonaHoraria))}
                </p>
              )}
            </div>

            {mostrandoEsqueleto ? (
              <div className="p-6">
                <SkeletonTable filas={5} columnas={5} />
              </div>
            ) : gastos.length === 0 ? (
              <EstadoVacio
                icono={Receipt}
                titulo="No hay gastos registrados"
                descripcion="Aún no se han registrado gastos para el día de hoy"
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-50">
                    <tr>
                      <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                        Habitación
                      </th>
                      <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                        Descripción / Compra
                      </th>
                      <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                        Monto
                      </th>
                      <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                        {esDueño ? "Fecha" : "Hora"}
                      </th>
                      <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                        Acciones
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {gastos.map((gasto) => (
                      <tr
                        key={gasto.id}
                        className="hover:bg-slate-50 transition-colors duration-200"
                      >
                        <td className="px-6 py-4">
                          {gasto.habitacion_id !== null ? (
                            <div className="flex items-center gap-2">
                              <Home
                                className="w-4 h-4 text-slate-500 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="text-sm font-medium text-slate-900">
                                Habitación {gasto.habitacion_id}
                              </span>
                            </div>
                          ) : (
                            <span className="text-sm text-slate-400 italic">
                              Gasto general
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <div className="text-sm text-slate-900 max-w-xs break-words">
                            {gasto.descripcion}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="text-sm font-semibold text-red-600">
                            -{formatearMoneda(gasto.monto, moneda)}
                          </span>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          {esDueño ? (
                            <div>
                              <span className="text-sm text-slate-700">
                                {fechaCorta(gasto.fecha)}
                              </span>
                              <div className="text-xs text-slate-500 mt-1">
                                {horaCorta(gasto.fecha)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-sm text-slate-600">
                              {horaCorta(gasto.fecha)}
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => cargarParaEditar(gasto)}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors duration-200"
                              title="Editar gasto"
                              aria-label={`Editar gasto ${gasto.descripcion}`}
                            >
                              <Pencil className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setIdAEliminar(gasto.id)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200"
                              title="Eliminar gasto"
                              aria-label={`Eliminar gasto ${gasto.descripcion}`}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        abierto={idAEliminar !== null}
        alCerrar={() => setIdAEliminar(null)}
        alConfirmar={eliminarGasto}
        titulo="Eliminar Gasto"
        mensaje="¿Estás seguro de que deseas eliminar este gasto? Esta acción no se puede deshacer."
        textoConfirmar="Eliminar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />
    </>
  );
}

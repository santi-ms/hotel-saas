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
  Calendar,
  CircleAlert,
  CircleCheck,
  Clock,
  Flag,
  LoaderCircle,
  Pencil,
  Save,
  Search,
  SquareCheckBig,
  Trash2,
  User,
} from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";

/*
 * Tareas internas del hotel (limpieza, mantenimiento, pendientes).
 * Port de src/GestionarActividades.jsx.
 *
 * Se conserva la forma de siempre: lista vertical de tarjetas, buscador y dos
 * selects que filtran EN MEMORIA, formulario inline arriba de la lista (no
 * modal), un solo botón que hace avanzar el estado y el borrado con
 * confirmación. No es un kanban y no se convierte en uno acá: columnas y
 * arrastre serían un rediseño, no un port.
 *
 * Lo que sí cambia, y por qué:
 *
 *   - EL BOTÓN "NUEVA ACTIVIDAD" AHORA ABRE EL FORMULARIO. En el original hacía
 *     setMostrarFormulario(true) e inmediatamente después llamaba a
 *     cancelarEdicion(), que adentro hace setMostrarFormulario(false); React
 *     agrupa los dos y gana el último, así que el formulario nunca se abría.
 *     Desde la UI era literalmente imposible crear una actividad: el único
 *     camino era el lápiz de una tarea ya existente. Acá abrir y limpiar son
 *     una sola operación.
 *
 *   - FECHAS SIN PASAR POR Date. La API manda "AAAA-MM-DDTHH:mm:ss" ya en la
 *     zona del hotel y sin offset (ver fechaLocalISO en
 *     src/app/api/actividades/_comun.ts). El original precargaba el input de
 *     edición con new Date(...).toISOString(), que reinterpreta ese texto como
 *     hora local del navegador y lo pasa a UTC: al editar, un vencimiento de
 *     las 09:00 aparecía a las 12:00 y se guardaba corrido. Acá se recortan los
 *     strings tal cual y la hora no se mueve nunca.
 *
 *   - LA PRIORIDAD SE MUESTRA CON UNA TABLA, no con prioridad.charAt(0): una
 *     fila con prioridad nula tiraba abajo la pantalla entera.
 *
 *   - ASIGNACIÓN DE VERDAD. `asignado_a` viajaba en el payload pero no había
 *     ningún control para cargarlo, así que siempre iba null; y como el PUT
 *     porteado interpreta null como "desasignar", editar una tarea desde el
 *     panel le borraba el asignado a quien lo hubiera puesto por API. Ahora hay
 *     un selector real. Ver la nota de `puedeAsignar` sobre por qué sólo lo ve
 *     el dueño.
 *
 *   - ERRORES VISIBLES. La carga fallida mostraba un toast genérico y dejaba la
 *     tarjeta vacía; ahora queda un cartel con el mensaje real de la API y un
 *     botón de reintentar.
 *
 * Lo que NO se toca aunque llame la atención: desde la pantalla no se puede
 * reabrir una actividad completada (el botón de avance desaparece), no hay
 * control de propiedad —cualquier empleado edita y borra tareas ajenas, igual
 * que siempre— y el filtrado sigue siendo del lado del cliente. Los tres son
 * decisiones de producto, no bugs.
 */

/* ─────────── CONTRATO CON LA API ─────────── */

type EstadoActividad = "pendiente" | "en_progreso" | "completada";
type PrioridadActividad = "baja" | "media" | "alta";

/** Lo que devuelve serializarActividad() en GET /api/actividades. */
type Actividad = {
  id: string;
  titulo: string;
  descripcion: string | null;
  estado: EstadoActividad;
  prioridad: PrioridadActividad;
  /** "AAAA-MM-DDTHH:mm:ss" en la zona horaria del hotel, sin offset. */
  fecha_creacion: string;
  fecha_vencimiento: string | null;
  creado_por: string | null;
  asignado_a: string | null;
};

/** POST y PUT devuelven { mensaje, actividad }; DELETE, sólo { mensaje }. */
type RespuestaActividad = { mensaje: string; actividad: Actividad };

/** Las columnas que expone GET /api/usuarios (sólo para el dueño). */
type Usuario = {
  id: string;
  nombre: string;
  email: string;
  rol: "dueño" | "empleado";
  activo: boolean;
};

/* ─────────── ETIQUETAS, COLORES E ÍCONOS ─────────── */

const ETIQUETA_ESTADO: Record<EstadoActividad, string> = {
  pendiente: "Pendiente",
  en_progreso: "En progreso",
  completada: "Completada",
};

const COLOR_ESTADO: Record<EstadoActividad, string> = {
  pendiente: "bg-yellow-100 text-yellow-700 border-yellow-200",
  en_progreso: "bg-blue-100 text-blue-700 border-blue-200",
  completada: "bg-green-100 text-green-700 border-green-200",
};

const ETIQUETA_PRIORIDAD: Record<PrioridadActividad, string> = {
  baja: "Baja",
  media: "Media",
  alta: "Alta",
};

const COLOR_PRIORIDAD: Record<PrioridadActividad, string> = {
  alta: "bg-red-100 text-red-700 border-red-200",
  media: "bg-yellow-100 text-yellow-700 border-yellow-200",
  baja: "bg-green-100 text-green-700 border-green-200",
};

/*
 * Color de descarte de las dos tablas de arriba. Los tipos dicen que el índice
 * siempre existe, pero esto es JSON que llega por la red: si una fila viniera
 * con la prioridad en null, el original hacía prioridad.charAt(0) y se llevaba
 * puesta la pantalla entera. Un badge gris es mejor que una pantalla en blanco.
 */
const NEUTRO = "bg-slate-100 text-slate-700 border-slate-200";

function IconoEstado({ estado }: { estado: EstadoActividad }) {
  const clase = "w-4 h-4";
  if (estado === "completada") return <CircleCheck className={clase} />;
  if (estado === "pendiente") return <CircleAlert className={clase} />;
  return <Clock className={clase} />;
}

/* ─────────── FECHAS ─────────── */

const PARTES_FECHA = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

/** "2026-09-05T09:30:00" → "05/09/2026, 09:30". Sin Date: ya viene local. */
function formatearFecha(valor: string | null): string {
  if (!valor) return "Sin fecha";
  const m = PARTES_FECHA.exec(valor);
  if (!m) return "Sin fecha";
  const dia = `${m[3]}/${m[2]}/${m[1]}`;
  return m[4] ? `${dia}, ${m[4]}:${m[5]}` : dia;
}

/** "2026-09-05T09:30:00" → "2026-09-05T09:30", que es el value del input. */
function valorDatetimeLocal(valor: string | null): string {
  if (!valor) return "";
  const m = PARTES_FECHA.exec(valor);
  if (!m) return "";
  return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}`;
}

/* ─────────── FORMULARIO ─────────── */

type Formulario = {
  titulo: string;
  descripcion: string;
  prioridad: PrioridadActividad;
  /** El value crudo del <input type="datetime-local">: "AAAA-MM-DDTHH:mm". */
  fechaVencimiento: string;
  /** uuid del usuario, o "" para "sin asignar". */
  asignadoA: string;
};

const FORMULARIO_VACIO: Formulario = {
  titulo: "",
  descripcion: "",
  prioridad: "media",
  fechaVencimiento: "",
  asignadoA: "",
};

type FiltroEstado = "todas" | EstadoActividad;
type FiltroPrioridad = "todas" | PrioridadActividad;

const CLASE_CAMPO =
  "w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500";

/* ─────────── PANTALLA ─────────── */

export default function PaginaActividades() {
  const toast = useToast();
  const { esDueño } = useSesion();

  const [actividades, setActividades] = useState<Actividad[]>([]);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>("todas");
  const [filtroPrioridad, setFiltroPrioridad] = useState<FiltroPrioridad>("todas");

  const [formulario, setFormulario] = useState<Formulario>(FORMULARIO_VACIO);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [idAvanzando, setIdAvanzando] = useState<string | null>(null);
  const [idAEliminar, setIdAEliminar] = useState<string | null>(null);

  const refTitulo = useRef<HTMLInputElement>(null);

  /* ── Carga ── */

  const cargarActividades = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      // Sin query params, igual que el original: la lista entera y el filtrado
      // acá. El endpoint acepta ?estado= y ?prioridad=, pero la búsqueda por
      // texto no tiene equivalente en el servidor y partir el filtrado en dos
      // lugares es peor que dejarlo donde está.
      setActividades(await api.get<Actividad[]>("/api/actividades"));
    } catch (excepcion) {
      setActividades([]);
      setError(mensajeDeError(excepcion, "No se pudieron cargar las actividades"));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarActividades();
  }, [cargarActividades]);

  /*
   * GET /api/usuarios es soloDueño: pedirlo con sesión de empleado devuelve 403.
   * Por eso el selector de asignación —y el nombre del asignado en la tarjeta—
   * existen sólo para el dueño; el empleado ve la pantalla exactamente como
   * siempre. Cuando haya un endpoint de usuarios abierto al hotel, se cae el if.
   */
  useEffect(() => {
    if (!esDueño) return;
    let vivo = true;
    api
      .get<Usuario[]>("/api/usuarios")
      .then((lista) => vivo && setUsuarios(lista))
      .catch((excepcion: unknown) => {
        // No bloquea nada: sin la lista, la pantalla queda como el original.
        if (vivo) {
          toast.error(
            mensajeDeError(excepcion, "No se pudo cargar el equipo para asignar"),
          );
        }
      });
    return () => {
      vivo = false;
    };
  }, [esDueño, toast]);

  const nombrePorUsuario = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const usuario of usuarios) mapa.set(usuario.id, usuario.nombre);
    return mapa;
  }, [usuarios]);

  const puedeAsignar = esDueño && usuarios.length > 0;

  /* ── Filtros (en memoria, sin debounce, igual que el original) ── */

  const filtradas = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    return actividades.filter((actividad) => {
      if (
        texto &&
        !actividad.titulo.toLowerCase().includes(texto) &&
        !actividad.descripcion?.toLowerCase().includes(texto)
      ) {
        return false;
      }
      if (filtroEstado !== "todas" && actividad.estado !== filtroEstado) {
        return false;
      }
      if (filtroPrioridad !== "todas" && actividad.prioridad !== filtroPrioridad) {
        return false;
      }
      return true;
    });
  }, [actividades, busqueda, filtroEstado, filtroPrioridad]);

  const hayFiltros =
    busqueda !== "" || filtroEstado !== "todas" || filtroPrioridad !== "todas";

  const limpiarFiltros = () => {
    setBusqueda("");
    setFiltroEstado("todas");
    setFiltroPrioridad("todas");
  };

  /* ── Formulario ── */

  // Abrir y limpiar en una sola operación: separarlas era el bug que dejaba el
  // formulario cerrado y hacía imposible crear actividades.
  const abrirFormularioNuevo = useCallback(() => {
    setFormulario(FORMULARIO_VACIO);
    setEditandoId(null);
    setMostrarFormulario(true);
  }, []);

  const cerrarFormulario = useCallback(() => {
    setFormulario(FORMULARIO_VACIO);
    setEditandoId(null);
    setMostrarFormulario(false);
  }, []);

  const editarActividad = (actividad: Actividad) => {
    setFormulario({
      titulo: actividad.titulo,
      descripcion: actividad.descripcion ?? "",
      prioridad: actividad.prioridad,
      fechaVencimiento: valorDatetimeLocal(actividad.fecha_vencimiento),
      asignadoA: actividad.asignado_a ?? "",
    });
    setEditandoId(actividad.id);
    setMostrarFormulario(true);
    // El formulario está arriba de todo: sin esto la persona toca el lápiz y no
    // pasa nada visible.
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Al abrir (o al pasar de alta a edición) el cursor arranca en el título.
  useEffect(() => {
    if (mostrarFormulario) refTitulo.current?.focus();
  }, [mostrarFormulario, editandoId]);

  const guardar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();

    const titulo = formulario.titulo.trim();
    if (!titulo) {
      toast.error("El título es obligatorio");
      refTitulo.current?.focus();
      return;
    }

    setGuardando(true);
    try {
      const cuerpo: Record<string, unknown> = {
        titulo,
        descripcion: formulario.descripcion.trim() || null,
        prioridad: formulario.prioridad,
        // Se manda el value del datetime-local tal cual, con la T adentro: el
        // backend porteado la acepta (parsearVencimiento en _comun.ts). El
        // original mandaba lo mismo contra un backend que sólo entendía el
        // espacio, así que toda actividad con vencimiento moría en un 400.
        fecha_vencimiento: formulario.fechaVencimiento || null,
      };

      // La clave se OMITE cuando no hay selector. Mandar null desasignaría a
      // quien estuviera cargado, que es exactamente lo que hacía el original.
      if (puedeAsignar) cuerpo.asignado_a = formulario.asignadoA || null;

      if (editandoId) {
        await api.put<RespuestaActividad>(`/api/actividades/${editandoId}`, cuerpo);
        toast.success("Actividad actualizada correctamente");
      } else {
        await api.post<RespuestaActividad>("/api/actividades", cuerpo);
        toast.success("Actividad creada correctamente");
      }

      cerrarFormulario();
      await cargarActividades();
    } catch (excepcion) {
      toast.error(mensajeDeError(excepcion, "No se pudo guardar la actividad"));
    } finally {
      setGuardando(false);
    }
  };

  /* ── Acciones de cada tarjeta ── */

  const avanzarEstado = async (actividad: Actividad) => {
    const siguiente: EstadoActividad =
      actividad.estado === "pendiente" ? "en_progreso" : "completada";

    setIdAvanzando(actividad.id);
    try {
      // PUT parcial: sólo el estado. El resto de la actividad queda intacto.
      await api.put<RespuestaActividad>(`/api/actividades/${actividad.id}`, {
        estado: siguiente,
      });
      // El original mostraba el valor crudo ("marcada como en_progreso").
      toast.success(
        `Actividad marcada como ${ETIQUETA_ESTADO[siguiente].toLowerCase()}`,
      );
      await cargarActividades();
    } catch (excepcion) {
      toast.error(mensajeDeError(excepcion, "No se pudo actualizar el estado"));
    } finally {
      setIdAvanzando(null);
    }
  };

  // Sin try/catch a propósito: ConfirmModal espera la promesa, cierra si sale
  // bien y deja el diálogo abierto con el mensaje de la API si falla.
  const eliminarActividad = async () => {
    if (!idAEliminar) return;
    await api.delete<{ mensaje: string }>(`/api/actividades/${idAEliminar}`);
    toast.success("Actividad eliminada correctamente");
    // Si la borrada estaba abierta en el formulario, el PUT siguiente sería un
    // 404: se cierra la edición junto con la fila.
    if (editandoId === idAEliminar) cerrarFormulario();
    await cargarActividades();
  };

  /* ── Render ── */

  // Igual que el original: el esqueleto sólo aparece cuando no hay nada que
  // mostrar. Los refetch posteriores a cada mutación no vacían la lista.
  const mostrandoEsqueleto = cargando && actividades.length === 0;
  const listaOculta = !cargando && error !== null && actividades.length === 0;

  // Un usuario dado de baja no debería ofrecerse, salvo que sea justo el que ya
  // tiene la tarea: si no, guardar la edición lo desasignaría en silencio.
  const usuariosAsignables = usuarios.filter(
    (usuario) => usuario.activo || usuario.id === formulario.asignadoA,
  );

  return (
    <>
      <AccionesTopbar>
        <button
          type="button"
          onClick={abrirFormularioNuevo}
          className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add
          </span>
          Nueva Actividad
        </button>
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
              onClick={() => void cargarActividades()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        )}

        {/* Filtros */}
        <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="relative">
              <label htmlFor="buscar-actividad" className="sr-only">
                Buscar actividades
              </label>
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="buscar-actividad"
                type="text"
                placeholder="Buscar actividades..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className={`${CLASE_CAMPO} pl-10`}
              />
            </div>

            <div>
              <label htmlFor="filtro-estado" className="sr-only">
                Filtrar por estado
              </label>
              <select
                id="filtro-estado"
                value={filtroEstado}
                onChange={(e) => setFiltroEstado(e.target.value as FiltroEstado)}
                className={CLASE_CAMPO}
              >
                <option value="todas">Todas las actividades</option>
                <option value="pendiente">Pendientes</option>
                <option value="en_progreso">En progreso</option>
                <option value="completada">Completadas</option>
              </select>
            </div>

            <div>
              <label htmlFor="filtro-prioridad" className="sr-only">
                Filtrar por prioridad
              </label>
              <select
                id="filtro-prioridad"
                value={filtroPrioridad}
                onChange={(e) =>
                  setFiltroPrioridad(e.target.value as FiltroPrioridad)
                }
                className={CLASE_CAMPO}
              >
                <option value="todas">Todas las prioridades</option>
                <option value="alta">Alta</option>
                <option value="media">Media</option>
                <option value="baja">Baja</option>
              </select>
            </div>

            <button
              type="button"
              onClick={limpiarFiltros}
              disabled={!hayFiltros}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Limpiar filtros
            </button>
          </div>
        </div>

        {/* Alta y edición: inline, no modal, igual que siempre */}
        {mostrarFormulario && (
          <form
            onSubmit={guardar}
            className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200"
          >
            <h2 className="text-xl font-bold text-slate-800 mb-4">
              {editandoId ? "Editar Actividad" : "Nueva Actividad"}
            </h2>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="titulo"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Título *
                </label>
                <input
                  id="titulo"
                  ref={refTitulo}
                  type="text"
                  value={formulario.titulo}
                  onChange={(e) =>
                    setFormulario({ ...formulario, titulo: e.target.value })
                  }
                  maxLength={200}
                  required
                  className={CLASE_CAMPO}
                  placeholder="Ej: Limpiar habitación 5"
                />
              </div>

              <div>
                <label
                  htmlFor="descripcion"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Descripción
                </label>
                <textarea
                  id="descripcion"
                  value={formulario.descripcion}
                  onChange={(e) =>
                    setFormulario({ ...formulario, descripcion: e.target.value })
                  }
                  rows={3}
                  maxLength={2000}
                  className={CLASE_CAMPO}
                  placeholder="Detalles adicionales de la actividad..."
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="prioridad"
                    className="block text-sm font-medium text-slate-700 mb-2"
                  >
                    Prioridad
                  </label>
                  <select
                    id="prioridad"
                    value={formulario.prioridad}
                    onChange={(e) =>
                      setFormulario({
                        ...formulario,
                        prioridad: e.target.value as PrioridadActividad,
                      })
                    }
                    className={CLASE_CAMPO}
                  >
                    <option value="baja">Baja</option>
                    <option value="media">Media</option>
                    <option value="alta">Alta</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="fecha-vencimiento"
                    className="block text-sm font-medium text-slate-700 mb-2"
                  >
                    Fecha de vencimiento
                  </label>
                  <input
                    id="fecha-vencimiento"
                    type="datetime-local"
                    value={formulario.fechaVencimiento}
                    onChange={(e) =>
                      setFormulario({
                        ...formulario,
                        fechaVencimiento: e.target.value,
                      })
                    }
                    className={CLASE_CAMPO}
                  />
                </div>

                {puedeAsignar && (
                  <div>
                    <label
                      htmlFor="asignado-a"
                      className="block text-sm font-medium text-slate-700 mb-2"
                    >
                      Asignar a
                    </label>
                    <select
                      id="asignado-a"
                      value={formulario.asignadoA}
                      onChange={(e) =>
                        setFormulario({ ...formulario, asignadoA: e.target.value })
                      }
                      className={CLASE_CAMPO}
                    >
                      <option value="">Sin asignar</option>
                      {usuariosAsignables.map((usuario) => (
                        <option key={usuario.id} value={usuario.id}>
                          {usuario.activo
                            ? usuario.nombre
                            : `${usuario.nombre} (inactivo)`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={guardando}
                  className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {guardando ? (
                    <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="w-4 h-4" aria-hidden="true" />
                  )}
                  {editandoId ? "Actualizar" : "Crear"}
                </button>
                <button
                  type="button"
                  onClick={cerrarFormulario}
                  disabled={guardando}
                  className="bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-2 rounded-lg font-medium transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Lista */}
        {!listaOculta && (
          <div className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
            {mostrandoEsqueleto ? (
              <EsqueletoActividades />
            ) : filtradas.length === 0 ? (
              <EstadoVacio
                icono={SquareCheckBig}
                tamaño="lg"
                titulo={
                  hayFiltros
                    ? "Ninguna actividad coincide con los filtros"
                    : "No hay actividades cargadas"
                }
                descripcion={
                  hayFiltros
                    ? "Probá con otro texto o volvé a mostrarlas todas."
                    : "Las tareas internas del hotel (limpieza, mantenimiento, pendientes) se cargan desde acá."
                }
                accion={
                  hayFiltros
                    ? { etiqueta: "Limpiar filtros", alHacerClick: limpiarFiltros }
                    : { etiqueta: "Nueva actividad", alHacerClick: abrirFormularioNuevo }
                }
              />
            ) : (
              <div className="space-y-4">
                {filtradas.map((actividad) => {
                  const asignado = actividad.asignado_a
                    ? nombrePorUsuario.get(actividad.asignado_a)
                    : null;
                  const avanzando = idAvanzando === actividad.id;

                  return (
                    <div
                      key={actividad.id}
                      className="border border-slate-200 rounded-xl p-4 hover:shadow-md transition-shadow"
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-start gap-3 mb-2">
                            <h3 className="text-lg font-semibold text-slate-800 break-words">
                              {actividad.titulo}
                            </h3>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border ${
                                COLOR_ESTADO[actividad.estado] ?? NEUTRO
                              }`}
                            >
                              <IconoEstado estado={actividad.estado} />
                              {ETIQUETA_ESTADO[actividad.estado] ?? "Sin estado"}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border ${
                                COLOR_PRIORIDAD[actividad.prioridad] ?? NEUTRO
                              }`}
                            >
                              <Flag className="w-3 h-3" aria-hidden="true" />
                              {ETIQUETA_PRIORIDAD[actividad.prioridad] ??
                                "Sin prioridad"}
                            </span>
                          </div>

                          {actividad.descripcion && (
                            <p className="text-slate-600 mb-2 whitespace-pre-line break-words">
                              {actividad.descripcion}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-4 text-sm text-slate-500">
                            <span className="flex items-center gap-1">
                              <Calendar className="w-4 h-4" aria-hidden="true" />
                              Creada: {formatearFecha(actividad.fecha_creacion)}
                            </span>
                            {actividad.fecha_vencimiento && (
                              <span className="flex items-center gap-1">
                                <Clock className="w-4 h-4" aria-hidden="true" />
                                Vence: {formatearFecha(actividad.fecha_vencimiento)}
                              </span>
                            )}
                            {asignado && (
                              <span className="flex items-center gap-1">
                                <User className="w-4 h-4" aria-hidden="true" />
                                {asignado}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col gap-2 shrink-0">
                          {actividad.estado !== "completada" && (
                            <button
                              type="button"
                              onClick={() => void avanzarEstado(actividad)}
                              disabled={avanzando}
                              className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                            >
                              {avanzando ? (
                                <LoaderCircle
                                  className="w-4 h-4 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <CircleCheck className="w-4 h-4" aria-hidden="true" />
                              )}
                              {actividad.estado === "pendiente"
                                ? "Iniciar"
                                : "Completar"}
                            </button>
                          )}

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => editarActividad(actividad)}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title="Editar"
                              aria-label={`Editar ${actividad.titulo}`}
                            >
                              <Pencil className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setIdAEliminar(actividad.id)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              title="Eliminar"
                              aria-label={`Eliminar ${actividad.titulo}`}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        abierto={idAEliminar !== null}
        alCerrar={() => setIdAEliminar(null)}
        alConfirmar={eliminarActividad}
        titulo="Eliminar Actividad"
        mensaje="¿Estás seguro de que deseas eliminar esta actividad? Esta acción no se puede deshacer."
        textoConfirmar="Eliminar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />
    </>
  );
}

/** Tres tarjetas fantasma con la misma silueta que las de verdad. */
function EsqueletoActividades() {
  return (
    <div className="space-y-4">
      {Array.from({ length: 3 }).map((_, indice) => (
        <div key={indice} className="border border-slate-200 rounded-xl p-4">
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-6 w-24" redondeo="rounded-full" />
            <Skeleton className="h-6 w-20" redondeo="rounded-full" />
          </div>
          <Skeleton className="h-4 w-3/4 mb-3" />
          <div className="flex flex-wrap gap-4">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="h-4 w-44" />
          </div>
        </div>
      ))}
    </div>
  );
}

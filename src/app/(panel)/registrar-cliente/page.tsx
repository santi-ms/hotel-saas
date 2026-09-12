"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Car,
  CircleAlert,
  CreditCard,
  Edit3,
  Globe,
  Hash,
  Mail,
  MessageCircle,
  Phone,
  Save,
  Search,
  Store,
  Trash2,
  User,
  Users,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { SkeletonTable } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useTituloPanel } from "@/components/CabeceraPanel";
import { api, mensajeDeError } from "@/lib/cliente-api";

/*
 * ABM de clientes. Port de RegistrarCliente.jsx.
 *
 * Se mantiene la forma del original: un único formulario que sirve para alta y
 * edición arriba, la tabla completa abajo y el buscador filtrando en memoria
 * (el backend acepta ?buscar= pero devolver la lista entera es lo que hace que
 * el chequeo local de DNI duplicado siga teniendo sentido).
 *
 * Lo que cambia, y por qué:
 *   - Campos nuevos `email` y `origen`. Un cliente que entró por la web o por
 *     WhatsApp ahora tiene dni = null en vez del DNI sintético "WEB-1234…", así
 *     que toda la pantalla tiene que tolerar el DNI vacío y, a cambio, mostrar
 *     de dónde vino cada persona.
 *   - El DELETE ahora responde 409 explicando cuántas reservas tiene el cliente.
 *     Ese mensaje se muestra tal cual en vez del "Error al eliminar cliente"
 *     genérico del original, que dejaba al recepcionista sin saber qué pasó.
 *   - Los ids son uuid: el banner de edición muestra el nombre, no el id.
 *
 * No se porta el estado `mensaje` del original: era código muerto de una
 * versión anterior a los toasts (nunca se seteaba con contenido).
 */

type Origen = "manual" | "web" | "whatsapp";

/** Fila de GET /api/clientes (columnasCliente + creadoEn ya localizado). */
type Cliente = {
  id: string;
  nombre: string;
  /** null en los clientes que creó la web o el bot. */
  dni: string | null;
  celular: string;
  patente: string | null;
  email: string | null;
  origen: Origen;
  creadoEn: string;
};

type Formulario = {
  nombre: string;
  dni: string;
  celular: string;
  patente: string;
  email: string;
};

const FORM_VACIO: Formulario = {
  nombre: "",
  dni: "",
  celular: "",
  patente: "",
  email: "",
};

type FiltroOrigen = Origen | "todos";

/** Mismo regex que usa el backend en app/api/clientes/_comun.ts. */
const FORMATO_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const CLASE_CAMPO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400";

const ESTILO_ORIGEN: Record<
  Origen,
  { etiqueta: string; icono: LucideIcon; clases: string }
> = {
  manual: {
    etiqueta: "Mostrador",
    icono: Store,
    clases: "bg-slate-100 text-slate-700 border-slate-200",
  },
  web: {
    etiqueta: "Web",
    icono: Globe,
    clases: "bg-blue-50 text-blue-700 border-blue-200",
  },
  whatsapp: {
    etiqueta: "WhatsApp",
    icono: MessageCircle,
    clases: "bg-green-50 text-green-700 border-green-200",
  },
};

const OPCIONES_ORIGEN: { valor: FiltroOrigen; etiqueta: string }[] = [
  { valor: "todos", etiqueta: "Todos los orígenes" },
  { valor: "manual", etiqueta: "Cargados en el mostrador" },
  { valor: "web", etiqueta: "Reserva web" },
  // "whatsapp" sigue existiendo como valor en la base (era el chatbot, que se
  // sacó del producto en la migración 0006) pero ya nadie lo escribe: no se
  // ofrece como filtro. La insignia de arriba queda por si hay filas viejas.
];

/* ─────────── helpers ─────────── */

/**
 * Formateo solo para mostrar: lo guardado es lo que tipeó la persona.
 *
 * A diferencia del original, un número que ya viene en formato internacional
 * ("+54 9 376 …", que es como los deja el bot de WhatsApp) se muestra tal cual:
 * pasarlo por el "XXX XXX-resto" del original lo dejaba ilegible.
 */
function formatearTelefono(telefono: string): string {
  const texto = telefono.trim();
  if (texto === "" || texto.startsWith("+")) return texto;

  const digitos = texto.replace(/\D/g, "");
  if (digitos.length >= 10) {
    return `${digitos.slice(0, 3)} ${digitos.slice(3, 6)}-${digitos.slice(6)}`;
  }
  return texto;
}

function InsigniaOrigen({ origen }: { origen: Origen }) {
  const { etiqueta, icono: Icono, clases } = ESTILO_ORIGEN[origen];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium ${clases}`}
    >
      <Icono className="w-3.5 h-3.5" aria-hidden="true" />
      {etiqueta}
    </span>
  );
}

/**
 * Devuelve el problema a mostrar, o null si los datos están bien.
 *
 * Las reglas del original se conservan para el alta de mostrador, que es donde
 * ayudan a quien tipea. En la edición se aflojan dos:
 *   - el DNI puede quedar vacío (los clientes de la web y del bot no tienen);
 *   - un DNI que ya estaba guardado y no cumple el formato (un pasaporte, por
 *     ejemplo: el backend acepta hasta 20 caracteres) no bloquea la edición, o
 *     no se le podría corregir el teléfono a esa persona sin inventarle un
 *     documento argentino.
 */
function validar(
  form: Formulario,
  clientes: Cliente[],
  editando: Cliente | null,
): string | null {
  if (form.nombre.trim() === "") return "El nombre es obligatorio";

  const dni = form.dni.trim();

  if (dni === "") {
    if (!editando) return "El DNI es obligatorio";
  } else if (!/^\d{7,8}$/.test(dni) && dni !== (editando?.dni ?? "")) {
    return "El DNI debe tener 7 u 8 dígitos numéricos";
  }

  if (form.celular.trim() === "") return "El celular es obligatorio";

  // El original solo sacaba los espacios, así que un "+54 9 11 …" no pasaba
  // nunca. Se descarta todo lo que no sea dígito y se cuenta eso.
  const digitos = form.celular.replace(/\D/g, "");
  if (!/^\d{8,15}$/.test(digitos)) {
    return "El celular debe tener entre 8 y 15 dígitos";
  }

  const email = form.email.trim();
  if (email !== "" && !FORMATO_EMAIL.test(email)) {
    return "El email no tiene un formato válido";
  }

  /*
   * Chequeo local de DNI duplicado, igual que el original. Es un atajo para
   * avisar antes de ir al servidor: la palabra final la tiene el backend, que
   * responde 409 y cuyo mensaje se muestra igual. Los clientes sin DNI no
   * entran en la comparación: si no, todos los de la web colisionarían entre sí.
   */
  if (dni !== "") {
    const duplicado = clientes.some(
      (c) => c.id !== editando?.id && (c.dni ?? "").trim() === dni,
    );
    if (duplicado) return "Ya existe un cliente con ese DNI";
  }

  return null;
}

/* ─────────── pantalla ─────────── */

export default function PaginaRegistrarCliente() {
  const toast = useToast();

  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<Formulario>(FORM_VACIO);
  const [editando, setEditando] = useState<Cliente | null>(null);
  const [guardando, setGuardando] = useState(false);

  const [busqueda, setBusqueda] = useState("");
  const [filtroOrigen, setFiltroOrigen] = useState<FiltroOrigen>("todos");

  const [clienteAEliminar, setClienteAEliminar] = useState<Cliente | null>(null);

  const refFormulario = useRef<HTMLElement>(null);
  const montado = useRef(true);

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // El título fijo de la ruta es "Clientes"; mientras se edita se avisa en la
  // barra, como hacía el original con pageTitle.
  useTituloPanel(editando ? "Editar Cliente" : "Clientes");

  /* ── datos ── */

  const cargarClientes = useCallback(async (silencioso = false) => {
    // En los refetch posteriores a guardar o borrar no se muestra el skeleton:
    // la tabla ya está en pantalla y hacerla desaparecer un instante se lee
    // como un parpadeo, no como "está cargando".
    if (!silencioso) setCargando(true);
    setError(null);
    try {
      const datos = await api.get<Cliente[]>("/api/clientes");
      if (!montado.current) return;
      setClientes(datos);
    } catch (e) {
      if (!montado.current) return;
      // El original se comía este error con un console.error y dejaba la tabla
      // vacía, indistinguible de un hotel sin clientes cargados.
      setClientes([]);
      setError(mensajeDeError(e, "No se pudieron cargar los clientes"));
    } finally {
      if (montado.current) setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarClientes();
  }, [cargarClientes]);

  /* ── derivados ── */

  const clientesFiltrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return clientes.filter((c) => {
      if (filtroOrigen !== "todos" && c.origen !== filtroOrigen) return false;
      if (texto === "") return true;
      return (
        c.nombre.toLowerCase().includes(texto) ||
        (c.dni ?? "").toLowerCase().includes(texto) ||
        c.celular.toLowerCase().includes(texto) ||
        (c.patente ?? "").toLowerCase().includes(texto) ||
        (c.email ?? "").toLowerCase().includes(texto)
      );
    });
  }, [clientes, busqueda, filtroOrigen]);

  const hayFiltros = busqueda.trim() !== "" || filtroOrigen !== "todos";

  const puedeGuardar =
    !guardando &&
    form.nombre.trim() !== "" &&
    form.celular.trim() !== "" &&
    (editando !== null || form.dni.trim() !== "");

  /* ── formulario ── */

  const cambiarCampo = (campo: keyof Formulario, valor: string) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
  };

  const cargarParaEditar = (cliente: Cliente) => {
    setForm({
      nombre: cliente.nombre,
      dni: cliente.dni ?? "",
      celular: cliente.celular,
      patente: cliente.patente ?? "",
      email: cliente.email ?? "",
    });
    setEditando(cliente);
    // El original hacía window.scrollTo(0, 0). Se apunta al formulario en vez
    // del tope de la ventana: funciona igual acá y no depende de quién sea el
    // contenedor que scrollea.
    refFormulario.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const cancelarEdicion = () => {
    if (guardando) return;
    setForm(FORM_VACIO);
    setEditando(null);
  };

  const guardar = async () => {
    if (guardando) return;

    const problema = validar(form, clientes, editando);
    if (problema) {
      toast.error(problema);
      return;
    }

    /*
     * El PUT es un reemplazo total y exige `dni` y `patente` explícitos: se
     * mandan como null cuando están vacíos. El original mandaba "" y así dejaba
     * la columna con una mezcla de cadenas vacías y NULL.
     */
    const cuerpo = {
      nombre: form.nombre.trim(),
      dni: form.dni.trim() || null,
      celular: form.celular.trim(),
      patente: form.patente.trim() || null,
      email: form.email.trim() || null,
    };

    setGuardando(true);
    try {
      if (editando) {
        await api.put(`/api/clientes/${editando.id}`, cuerpo);
        toast.success("Cliente actualizado correctamente");
      } else {
        await api.post("/api/clientes", cuerpo);
        toast.success("Cliente registrado correctamente");
      }
      if (!montado.current) return;
      setForm(FORM_VACIO);
      setEditando(null);
      await cargarClientes(true);
    } catch (e) {
      // El original mostraba "Error al registrar/actualizar cliente" para todo
      // lo que no fuera un 400. Acá se muestra el mensaje real: el 409 de DNI
      // duplicado y el 422 con el campo que no pasó la validación.
      toast.error(mensajeDeError(e, "No se pudo guardar el cliente"));
    } finally {
      if (montado.current) setGuardando(false);
    }
  };

  /* ── baja ── */

  const eliminarCliente = async () => {
    if (!clienteAEliminar) return;

    /*
     * A propósito sin try/catch: ConfirmModal espera esta promesa, y si
     * rechaza deja el diálogo abierto con mensajeDeError(e) adentro. Eso es lo
     * que hace visible el 409 nuevo ("No se puede eliminar: el cliente tiene 3
     * reservas asociadas…"), que es justo la explicación que el usuario
     * necesita para saber qué hacer.
     */
    await api.delete(`/api/clientes/${clienteAEliminar.id}`);
    toast.success("Cliente eliminado correctamente");

    // Si se estaba editando al que se acaba de borrar, el formulario quedaría
    // apuntando a un id que ya no existe y el próximo "Actualizar" daría 404.
    if (editando?.id === clienteAEliminar.id) {
      setForm(FORM_VACIO);
      setEditando(null);
    }

    await cargarClientes(true);
  };

  /* ── render ── */

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Formulario de alta / edición */}
      <section
        ref={refFormulario}
        className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200 scroll-mt-20"
      >
        {editando && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
            <div className="flex flex-wrap items-center gap-2 text-blue-700">
              <Edit3 className="w-5 h-5" aria-hidden="true" />
              <span className="font-medium">Editando a {editando.nombre}</span>
              <InsigniaOrigen origen={editando.origen} />
            </div>
            {editando.origen !== "manual" && (
              <p className="text-sm text-blue-700/80 mt-2">
                Este cliente se creó desde{" "}
                {editando.origen === "web" ? "la reserva web" : "WhatsApp"}: puede
                no tener DNI cargado y el campo se puede dejar vacío. El origen no
                cambia aunque lo edites desde el mostrador.
              </p>
            )}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
          noValidate
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label
                htmlFor="cliente-nombre"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Nombre completo *
              </label>
              <div className="relative">
                <User
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="cliente-nombre"
                  type="text"
                  autoComplete="off"
                  maxLength={120}
                  placeholder="Juan Pérez"
                  value={form.nombre}
                  onChange={(e) => cambiarCampo("nombre", e.target.value)}
                  className={CLASE_CAMPO}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cliente-dni"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                DNI {editando ? "(opcional)" : "*"}
              </label>
              <div className="relative">
                <CreditCard
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="cliente-dni"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  // En el alta se mantiene el tope de 8 del original. Editando
                  // puede haber un documento ya guardado más largo, y truncar la
                  // edición sería peor que permitirlo.
                  maxLength={editando ? 20 : 8}
                  placeholder={editando ? "Sin DNI cargado" : "12345678"}
                  value={form.dni}
                  onChange={(e) => cambiarCampo("dni", e.target.value)}
                  className={CLASE_CAMPO}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cliente-celular"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Celular *
              </label>
              <div className="relative">
                <Phone
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="cliente-celular"
                  type="tel"
                  autoComplete="off"
                  maxLength={30}
                  placeholder="11 1234-5678"
                  value={form.celular}
                  onChange={(e) => cambiarCampo("celular", e.target.value)}
                  className={CLASE_CAMPO}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cliente-email"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Email (opcional)
              </label>
              <div className="relative">
                <Mail
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="cliente-email"
                  type="email"
                  autoComplete="off"
                  maxLength={120}
                  placeholder="juan@ejemplo.com"
                  value={form.email}
                  onChange={(e) => cambiarCampo("email", e.target.value)}
                  className={CLASE_CAMPO}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="cliente-patente"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Patente del vehículo (opcional)
              </label>
              <div className="relative">
                <Car
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="cliente-patente"
                  type="text"
                  autoComplete="off"
                  maxLength={15}
                  placeholder="ABC123"
                  value={form.patente}
                  onChange={(e) => cambiarCampo("patente", e.target.value)}
                  className={`${CLASE_CAMPO} uppercase placeholder:normal-case`}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 mt-6">
            <button
              type="submit"
              disabled={!puedeGuardar}
              className="flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
            >
              {guardando ? (
                <span
                  className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"
                  aria-hidden="true"
                />
              ) : (
                <Save className="w-5 h-5" aria-hidden="true" />
              )}
              {editando ? "Actualizar Cliente" : "Registrar Cliente"}
            </button>

            {editando && (
              <button
                type="button"
                onClick={cancelarEdicion}
                disabled={guardando}
                className="flex items-center justify-center gap-2 bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50"
              >
                <XCircle className="w-5 h-5" aria-hidden="true" />
                Cancelar Edición
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Listado */}
      <section className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
              <Users className="w-6 h-6 text-green-600" aria-hidden="true" />
              Clientes Registrados ({clientesFiltrados.length})
            </h3>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  placeholder="Buscar cliente..."
                  aria-label="Buscar por nombre, DNI, celular, email o patente"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  className="w-full sm:w-64 bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400"
                />
              </div>

              <select
                value={filtroOrigen}
                onChange={(e) => setFiltroOrigen(e.target.value as FiltroOrigen)}
                aria-label="Filtrar por origen del cliente"
                className="bg-slate-50 border border-slate-300 rounded-xl px-4 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              >
                {OPCIONES_ORIGEN.map((opcion) => (
                  <option key={opcion.valor} value={opcion.valor}>
                    {opcion.etiqueta}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {cargando ? (
          <div className="p-8">
            <SkeletonTable filas={5} columnas={6} />
          </div>
        ) : error ? (
          <div
            role="alert"
            className="m-6 flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3"
          >
            <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="text-sm font-medium flex-1">{error}</span>
            <button
              type="button"
              onClick={() => void cargarClientes()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : clientesFiltrados.length === 0 ? (
          <EstadoVacio
            icono={Users}
            titulo={
              clientes.length === 0
                ? "Todavía no hay clientes registrados"
                : "No se encontraron clientes"
            }
            descripcion={
              clientes.length === 0
                ? "Cargá el primero con el formulario de arriba. Los que reserven por la web se agregan solos."
                : "Ningún cliente coincide con esa búsqueda."
            }
            accion={
              hayFiltros && clientes.length > 0
                ? {
                    etiqueta: "Limpiar filtros",
                    alHacerClick: () => {
                      setBusqueda("");
                      setFiltroOrigen("todos");
                    },
                  }
                : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Cliente
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    DNI
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Celular
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Patente
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Origen
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {clientesFiltrados.map((cliente) => (
                  <tr
                    key={cliente.id}
                    className="hover:bg-slate-50 transition-colors duration-200"
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="bg-green-100 p-2 rounded-full shrink-0">
                          <User
                            className="w-4 h-4 text-green-600"
                            aria-hidden="true"
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">
                            {cliente.nombre}
                          </p>
                          {cliente.email && (
                            <p className="text-xs text-slate-500 truncate">
                              {cliente.email}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>

                    {/*
                     * Los clientes de la web y del bot no tienen documento: se
                     * dice "Sin DNI" en vez de un guion, que se lee como si
                     * alguien se hubiera olvidado de cargarlo.
                     */}
                    <td className="px-6 py-4">
                      {cliente.dni ? (
                        <div className="flex items-center gap-2">
                          <Hash
                            className="w-4 h-4 text-slate-500 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-sm text-slate-700">{cliente.dni}</span>
                        </div>
                      ) : (
                        <span className="text-sm text-slate-400 italic">Sin DNI</span>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <Phone
                          className="w-4 h-4 text-slate-500 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="text-sm text-slate-700 whitespace-nowrap">
                          {formatearTelefono(cliente.celular)}
                        </span>
                      </div>
                    </td>

                    <td className="px-6 py-4">
                      {cliente.patente ? (
                        <div className="flex items-center gap-2">
                          <Car
                            className="w-4 h-4 text-slate-500 shrink-0"
                            aria-hidden="true"
                          />
                          <span className="text-sm text-slate-700 font-mono">
                            {cliente.patente.toUpperCase()}
                          </span>
                        </div>
                      ) : (
                        <span className="text-sm text-slate-400">-</span>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      <InsigniaOrigen origen={cliente.origen} />
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => cargarParaEditar(cliente)}
                          className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors duration-200"
                          title={`Editar a ${cliente.nombre}`}
                          aria-label={`Editar a ${cliente.nombre}`}
                        >
                          <Edit3 className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setClienteAEliminar(cliente)}
                          className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200"
                          title={`Eliminar a ${cliente.nombre}`}
                          aria-label={`Eliminar a ${cliente.nombre}`}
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
      </section>

      <ConfirmModal
        abierto={clienteAEliminar !== null}
        alCerrar={() => setClienteAEliminar(null)}
        alConfirmar={eliminarCliente}
        titulo="Eliminar Cliente"
        mensaje={
          clienteAEliminar
            ? `¿Estás seguro de que querés eliminar a ${clienteAEliminar.nombre}? Esta acción no se puede deshacer.`
            : ""
        }
        textoConfirmar="Eliminar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />
    </div>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  Check,
  CircleAlert,
  CircleCheckBig,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  User,
  UserPlus,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Modal } from "@/components/Modal";
import { SkeletonTable } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";

/*
 * Quién entra al sistema. Pantalla nueva: en el original no existía ninguna, y
 * el alta de usuarios se hacía corriendo comandos contra la base — o sea que
 * cada empleado nuevo de cada hotel dependía de que alguien con acceso al
 * servidor estuviera disponible.
 *
 * Tres cosas guían el diseño de acá:
 *
 *   1. El dueño tiene que poder resolver solo el ciclo completo: dar de alta,
 *      corregir un email mal tipeado, reiniciar una contraseña olvidada y
 *      sacarle el acceso a quien se fue. Sin llamar a nadie.
 *
 *   2. Las contraseñas se muestran UNA vez. La de alta la puede generar esta
 *      pantalla (mejor que "hotel2024" tipeada a mano) y la de reinicio la
 *      genera el servidor; las dos aparecen en el mismo cartel, con el email al
 *      lado, listas para copiar y pasar.
 *
 *   3. Lo que dejaría el hotel sin acceso no se puede hacer ni por accidente.
 *      Los botones que llevarían a eso no están, y si igual llegara un pedido
 *      hecho a mano, el servidor lo rechaza (ver PATCH en
 *      src/app/api/usuarios/route.ts): la pantalla es la comodidad, no la
 *      defensa.
 *
 * El rol NO se edita desde acá, a propósito: un empleado no puede volverse
 * dueño. Es el agujero exacto que tenía el sistema original y el endpoint ni
 * siquiera acepta el campo.
 */

/* ─────────── tipos ─────────── */

type Rol = "dueño" | "empleado";

/** Fila de GET /api/usuarios. */
type Usuario = {
  id: string;
  /** Nullable en la base: un usuario viejo puede no tenerlo cargado. */
  nombre: string | null;
  email: string;
  rol: Rol;
  activo: boolean;
  /** ISO en UTC; se muestra en la zona horaria del hotel. */
  creadoEn: string;
};

type RespuestaPassword = {
  password: string;
  usuario: { id: string; nombre: string | null; email: string };
};

type Formulario = {
  nombre: string;
  email: string;
  password: string;
};

const FORM_VACIO: Formulario = { nombre: "", email: "", password: "" };

type FiltroEstado = "todos" | "activos" | "inactivos";

/** Lo que se muestra una sola vez después de un alta o de un reinicio. */
type Credencial = {
  titulo: string;
  nombre: string;
  email: string;
  password: string;
};

/* ─────────── constantes ─────────── */

/** Mismo regex que usa el backend en app/api/clientes/_comun.ts. */
const FORMATO_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** El mínimo que exige el Zod de POST /api/usuarios. */
const LARGO_MINIMO_PASSWORD = 10;

const CAMPO_BASE =
  "w-full bg-slate-50 border border-slate-300 rounded-xl py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400";

const CLASE_CAMPO = `${CAMPO_BASE} pl-12 pr-4`;
const CLASE_CAMPO_PASSWORD = `${CAMPO_BASE} pl-12 pr-24 font-mono`;

const ESTILO_ROL: Record<
  Rol,
  { etiqueta: string; icono: LucideIcon; clases: string }
> = {
  "dueño": {
    etiqueta: "Dueño",
    icono: ShieldCheck,
    clases: "bg-amber-50 text-amber-700 border-amber-200",
  },
  empleado: {
    etiqueta: "Empleado",
    icono: User,
    clases: "bg-blue-50 text-blue-700 border-blue-200",
  },
};

const OPCIONES_ESTADO: { valor: FiltroEstado; etiqueta: string }[] = [
  { valor: "todos", etiqueta: "Todas las personas" },
  { valor: "activos", etiqueta: "Solo las que tienen acceso" },
  { valor: "inactivos", etiqueta: "Solo las desactivadas" },
];

/*
 * Mismo alfabeto que usa el servidor para las temporales (ver
 * src/app/api/usuarios/[id]/password/route.ts): sin 0/O ni 1/l/I, porque estas
 * contraseñas se dictan en voz alta o se copian en un papel.
 */
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/* ─────────── helpers ─────────── */

function generarPassword(): string {
  const valores = new Uint32Array(12);
  crypto.getRandomValues(valores);
  const letras = Array.from(valores, (v) => ALFABETO[v % ALFABETO.length]);
  return [
    letras.slice(0, 4).join(""),
    letras.slice(4, 8).join(""),
    letras.slice(8, 12).join(""),
  ].join("-");
}

function InsigniaRol({ rol }: { rol: Rol }) {
  const { etiqueta, icono: Icono, clases } = ESTILO_ROL[rol];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium ${clases}`}
    >
      <Icono className="w-3.5 h-3.5" aria-hidden="true" />
      {etiqueta}
    </span>
  );
}

function InsigniaEstado({ activo }: { activo: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full border text-xs font-medium ${
        activo
          ? "bg-green-50 text-green-700 border-green-200"
          : "bg-slate-100 text-slate-600 border-slate-200"
      }`}
    >
      {activo ? (
        <CircleCheckBig className="w-3.5 h-3.5" aria-hidden="true" />
      ) : (
        <Ban className="w-3.5 h-3.5" aria-hidden="true" />
      )}
      {activo ? "Puede entrar" : "Sin acceso"}
    </span>
  );
}

/** Nombre para mostrar. La columna `nombre` es nullable en la base. */
function nombreDe(usuario: Usuario): string {
  return usuario.nombre?.trim() || "Sin nombre";
}

/** Devuelve el problema a mostrar, o null si los datos están bien. */
function validar(form: Formulario, pidePassword: boolean): string | null {
  if (form.nombre.trim().length < 2) {
    return "Escribí el nombre y el apellido de la persona";
  }
  if (!FORMATO_EMAIL.test(form.email.trim())) {
    return "El email no tiene un formato válido";
  }
  if (pidePassword && form.password.length < LARGO_MINIMO_PASSWORD) {
    return `La contraseña necesita al menos ${LARGO_MINIMO_PASSWORD} caracteres`;
  }
  return null;
}

/* ─────────── pantalla ─────────── */

export default function PaginaUsuarios() {
  const toast = useToast();
  const { usuario: yo, hotel } = useSesion();

  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>("todos");

  const [formAbierto, setFormAbierto] = useState(false);
  /** null = alta; con valor = edición de esa persona. */
  const [editando, setEditando] = useState<Usuario | null>(null);
  const [form, setForm] = useState<Formulario>(FORM_VACIO);
  const [verPassword, setVerPassword] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const [aCambiarEstado, setACambiarEstado] = useState<Usuario | null>(null);
  const [aReiniciar, setAReiniciar] = useState<Usuario | null>(null);
  const [credencial, setCredencial] = useState<Credencial | null>(null);
  const [copiado, setCopiado] = useState(false);

  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  /* ── datos ── */

  const cargarUsuarios = useCallback(async (silencioso = false) => {
    // En los refetch de después de guardar no se muestra el skeleton: la tabla
    // ya está en pantalla y hacerla desaparecer un instante se lee como un
    // parpadeo, no como "está cargando".
    if (!silencioso) setCargando(true);
    setError(null);
    try {
      const datos = await api.get<Usuario[]>("/api/usuarios");
      if (!montado.current) return;
      setUsuarios(datos);
    } catch (e) {
      if (!montado.current) return;
      setUsuarios([]);
      setError(mensajeDeError(e, "No se pudo cargar la lista de personas"));
    } finally {
      if (montado.current) setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarUsuarios();
  }, [cargarUsuarios]);

  /* ── fechas ── */

  // La zona del hotel; hasta que responde la sesión, la del dispositivo.
  const zona = hotel?.zonaHoraria ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  const formatoAlta = useMemo(() => {
    const opciones: Intl.DateTimeFormatOptions = {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    };
    try {
      return new Intl.DateTimeFormat("es-AR", { ...opciones, timeZone: zona });
    } catch {
      // Una zona horaria mal cargada en la configuración del hotel haría
      // explotar el constructor y con él toda la pantalla. La fecha de alta no
      // vale eso: se cae a la zona del dispositivo.
      return new Intl.DateTimeFormat("es-AR", opciones);
    }
  }, [zona]);

  const formatearAlta = useCallback(
    (iso: string) => {
      const fecha = new Date(iso);
      return Number.isNaN(fecha.getTime()) ? "—" : formatoAlta.format(fecha);
    },
    [formatoAlta],
  );

  /* ── derivados ── */

  const ordenados = useMemo(
    () =>
      [...usuarios].sort((a, b) => {
        // Los dueños arriba; dentro de cada grupo, por antigüedad. Sin un orden
        // fijo la tabla se reacomoda sola después de cada guardado.
        if (a.rol !== b.rol) return a.rol === "dueño" ? -1 : 1;
        return a.creadoEn.localeCompare(b.creadoEn);
      }),
    [usuarios],
  );

  const visibles = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();
    return ordenados.filter((u) => {
      if (filtroEstado === "activos" && !u.activo) return false;
      if (filtroEstado === "inactivos" && u.activo) return false;
      if (texto === "") return true;
      return (
        (u.nombre ?? "").toLowerCase().includes(texto) ||
        u.email.toLowerCase().includes(texto)
      );
    });
  }, [ordenados, busqueda, filtroEstado]);

  const hayFiltros = busqueda.trim() !== "" || filtroEstado !== "todos";

  const dueñosActivos = useMemo(
    () => usuarios.filter((u) => u.rol === "dueño" && u.activo).length,
    [usuarios],
  );

  /*
   * Las dos razones por las que desactivar a alguien dejaría el hotel sin
   * administración. El servidor las verifica igual; acá se usan para no
   * ofrecer un botón que solo puede terminar en un cartel de error.
   */
  const motivoParaNoDesactivar = useCallback(
    (usuario: Usuario): string | null => {
      if (usuario.id === yo?.id) {
        return "No podés sacarte el acceso a vos mismo";
      }
      if (usuario.rol === "dueño" && usuario.activo && dueñosActivos <= 1) {
        return "Es el único dueño con acceso: sin él nadie puede administrar el hotel";
      }
      return null;
    },
    [yo?.id, dueñosActivos],
  );

  /* ── alta y edición ── */

  const abrirAlta = () => {
    setEditando(null);
    setForm(FORM_VACIO);
    setVerPassword(false);
    setFormAbierto(true);
  };

  const abrirEdicion = (usuario: Usuario) => {
    setEditando(usuario);
    setForm({
      nombre: usuario.nombre ?? "",
      email: usuario.email,
      password: "",
    });
    setVerPassword(false);
    setFormAbierto(true);
  };

  const cerrarFormulario = () => {
    if (guardando) return;
    setFormAbierto(false);
  };

  const guardar = async () => {
    if (guardando) return;

    const problema = validar(form, editando === null);
    if (problema) {
      toast.error(problema);
      return;
    }

    const nombre = form.nombre.trim();
    const email = form.email.trim().toLowerCase();

    setGuardando(true);
    try {
      if (editando) {
        await api.patch("/api/usuarios", { id: editando.id, nombre, email });
        if (!montado.current) return;
        toast.success("Datos actualizados");
      } else {
        await api.post("/api/usuarios", { nombre, email, password: form.password });
        if (!montado.current) return;
        // La contraseña no vuelve a estar disponible: el servidor guarda solo
        // el hash. Se muestra ahora o se reinicia después.
        setCredencial({
          titulo: "Empleado creado",
          nombre,
          email,
          password: form.password,
        });
      }

      setFormAbierto(false);
      setForm(FORM_VACIO);
      await cargarUsuarios(true);
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudo guardar"));
    } finally {
      if (montado.current) setGuardando(false);
    }
  };

  /* ── activar / desactivar ── */

  /*
   * Sin try/catch a propósito: ConfirmModal espera esta promesa y, si rechaza,
   * deja el diálogo abierto con el mensaje del servidor adentro. Ahí es donde
   * se lee el 409 del último dueño activo si alguien llegó hasta el botón por
   * un camino que la pantalla no previó.
   */
  const cambiarEstado = async () => {
    if (!aCambiarEstado) return;
    const activo = !aCambiarEstado.activo;

    await api.patch("/api/usuarios", { id: aCambiarEstado.id, activo });
    toast.success(
      activo
        ? `${nombreDe(aCambiarEstado)} vuelve a tener acceso`
        : `${nombreDe(aCambiarEstado)} ya no puede entrar`,
    );
    await cargarUsuarios(true);
  };

  /* ── reinicio de contraseña ── */

  const reiniciarPassword = async () => {
    if (!aReiniciar) return;

    const respuesta = await api.post<RespuestaPassword>(
      `/api/usuarios/${aReiniciar.id}/password`,
    );

    // No hace falta recargar la lista: la contraseña no se muestra en la tabla.
    setCredencial({
      titulo: "Contraseña nueva",
      nombre: nombreDe(aReiniciar),
      email: respuesta.usuario.email,
      password: respuesta.password,
    });
  };

  /* ── copiar credenciales ── */

  const copiarCredencial = async () => {
    if (!credencial) return;
    const texto = `Email: ${credencial.email}\nContraseña: ${credencial.password}`;

    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => {
        if (montado.current) setCopiado(false);
      }, 2000);
    } catch {
      // Sin HTTPS el navegador no expone el portapapeles. No es un error del
      // sistema: se le dice qué hacer en su lugar.
      toast.error("No pudimos copiar. Seleccioná los datos y copialos a mano.");
    }
  };

  /* ── render ── */

  /*
   * Cambiar el email de la PROPIA cuenta es la única acción de esta pantalla
   * que puede dejar el hotel sin administración, y no la ataja ninguna guarda
   * del servidor: con una letra de más, el dueño no vuelve a entrar (el login
   * pide el email nuevo), "olvidé mi contraseña" manda el enlace a una casilla
   * que no existe, y no hay otra cuenta con permiso para corregirlo. El aviso
   * aparece recién cuando el email escrito difiere del guardado: es el único
   * instante en que sirve.
   */
  const cambiandoMiEmail =
    editando !== null &&
    editando.id === yo?.id &&
    form.email.trim().toLowerCase() !== editando.email.toLowerCase();

  const puedeGuardar =
    !guardando &&
    form.nombre.trim() !== "" &&
    form.email.trim() !== "" &&
    (editando !== null || form.password.length >= LARGO_MINIMO_PASSWORD);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <AccionesTopbar>
        <button
          type="button"
          onClick={abrirAlta}
          className="inline-flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-3 py-2 rounded-xl text-sm font-medium transition-colors"
        >
          <UserPlus className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">Nuevo empleado</span>
        </button>
      </AccionesTopbar>

      {/* Qué significa esta pantalla, para quien la abre por primera vez */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="flex items-start gap-4">
          <div className="bg-green-100 p-2 rounded-full shrink-0">
            <Users className="w-5 h-5 text-green-600" aria-hidden="true" />
          </div>
          <div className="space-y-2 text-sm text-slate-600">
            <p className="font-semibold text-slate-800">
              Cada persona del hotel entra con su propia cuenta
            </p>
            <p>
              No compartan una sola: los pedidos, los gastos y los movimientos de
              stock quedan guardados con el nombre de quien los cargó, y con una
              cuenta compartida no hay forma de saber quién hizo qué cuando falta
              plata en la caja.
            </p>
            <p>
              Un empleado usa las pantallas del día a día —reservas, pedidos,
              clientes, gastos y stock—. Las de administración, incluida esta, son
              solo tuyas.
            </p>
            <p>
              Cuando alguien deja de trabajar acá, <strong>desactivalo</strong>:
              no puede volver a entrar y su historial queda intacto.
            </p>
          </div>
        </div>
      </section>

      {/* Listado */}
      <section className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
              <Users className="w-6 h-6 text-green-600" aria-hidden="true" />
              Personas con cuenta ({visibles.length})
            </h3>

            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative">
                <Search
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  placeholder="Buscar por nombre o email..."
                  aria-label="Buscar por nombre o email"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  className="w-full sm:w-64 bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent placeholder-slate-400"
                />
              </div>

              <select
                value={filtroEstado}
                onChange={(e) => setFiltroEstado(e.target.value as FiltroEstado)}
                aria-label="Filtrar por estado de la cuenta"
                className="bg-slate-50 border border-slate-300 rounded-xl px-4 py-2 text-slate-700 focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent"
              >
                {OPCIONES_ESTADO.map((opcion) => (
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
            <SkeletonTable filas={4} columnas={5} />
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
              onClick={() => void cargarUsuarios()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : visibles.length === 0 ? (
          <EstadoVacio
            icono={Users}
            titulo={
              usuarios.length === 0
                ? "Todavía no hay nadie cargado"
                : "No encontramos a nadie con eso"
            }
            descripcion={
              usuarios.length === 0
                ? "Agregá a la gente de recepción para que cada uno entre con su cuenta."
                : "Probá con otro nombre, otro email, o mostrá también las cuentas desactivadas."
            }
            accion={
              hayFiltros && usuarios.length > 0
                ? {
                    etiqueta: "Limpiar filtros",
                    alHacerClick: () => {
                      setBusqueda("");
                      setFiltroEstado("todos");
                    },
                  }
                : { etiqueta: "Agregar empleado", alHacerClick: abrirAlta }
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Persona
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Rol
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Estado
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Alta
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visibles.map((usuario) => {
                  const soyYo = usuario.id === yo?.id;
                  const motivo = motivoParaNoDesactivar(usuario);
                  const nombre = nombreDe(usuario);

                  return (
                    <tr
                      key={usuario.id}
                      className="hover:bg-slate-50 transition-colors duration-200"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <div
                            className={`p-2 rounded-full shrink-0 ${
                              usuario.activo ? "bg-green-100" : "bg-slate-100"
                            }`}
                          >
                            <User
                              className={`w-4 h-4 ${
                                usuario.activo ? "text-green-600" : "text-slate-400"
                              }`}
                              aria-hidden="true"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 flex items-center gap-2">
                              <span
                                className={
                                  usuario.nombre?.trim() ? "" : "italic text-slate-400"
                                }
                              >
                                {nombre}
                              </span>
                              {soyYo && (
                                <span className="text-xs font-normal text-slate-500">
                                  (vos)
                                </span>
                              )}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {usuario.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <InsigniaRol rol={usuario.rol} />
                      </td>

                      <td className="px-6 py-4">
                        <InsigniaEstado activo={usuario.activo} />
                      </td>

                      <td className="px-6 py-4">
                        <span className="text-sm text-slate-700 whitespace-nowrap">
                          {formatearAlta(usuario.creadoEn)}
                        </span>
                      </td>

                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => abrirEdicion(usuario)}
                            className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors duration-200"
                            title={`Editar el nombre o el email de ${nombre}`}
                            aria-label={`Editar a ${nombre}`}
                          >
                            <Edit3 className="w-4 h-4" aria-hidden="true" />
                          </button>

                          {/*
                            Para la propia cuenta no se ofrece: con la sesión
                            abierta se cambia en Mi cuenta, eligiendo la
                            contraseña en vez de recibir una generada. El
                            servidor también lo rechaza.
                          */}
                          {!soyYo && usuario.activo && (
                            <button
                              type="button"
                              onClick={() => setAReiniciar(usuario)}
                              className="p-2 text-amber-600 hover:bg-amber-50 rounded-lg transition-colors duration-200"
                              title={`Generar una contraseña nueva para ${nombre}`}
                              aria-label={`Generar una contraseña nueva para ${nombre}`}
                            >
                              <KeyRound className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}

                          {usuario.activo ? (
                            <button
                              type="button"
                              onClick={() => setACambiarEstado(usuario)}
                              disabled={motivo !== null}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                              title={motivo ?? `Sacarle el acceso a ${nombre}`}
                              aria-label={motivo ?? `Sacarle el acceso a ${nombre}`}
                            >
                              <Ban className="w-4 h-4" aria-hidden="true" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setACambiarEstado(usuario)}
                              className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors duration-200"
                              title={`Devolverle el acceso a ${nombre}`}
                              aria-label={`Devolverle el acceso a ${nombre}`}
                            >
                              <CircleCheckBig className="w-4 h-4" aria-hidden="true" />
                            </button>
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
      </section>

      {/* Alta y edición */}
      <Modal
        abierto={formAbierto}
        alCerrar={cerrarFormulario}
        titulo={editando ? "Editar datos" : "Nuevo empleado"}
        tamaño="md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void guardar();
          }}
          noValidate
          className="space-y-4"
        >
          {editando ? (
            <p className="text-sm text-slate-600">
              {editando.id === yo?.id
                ? "Es tu propia cuenta. Si cambiás el email, ese pasa a ser el que usás para entrar."
                : `Corregí el nombre o el email de ${nombreDe(editando)}. La contraseña no se toca acá: se reinicia con la llave del listado.`}
            </p>
          ) : (
            <p className="text-sm text-slate-600">
              Se crea con rol de <strong>empleado</strong>. Anotá la contraseña
              cuando aparezca: no se vuelve a mostrar.
            </p>
          )}

          <div>
            <label
              htmlFor="usuario-nombre"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Nombre y apellido *
            </label>
            <div className="relative">
              <User
                className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="usuario-nombre"
                type="text"
                autoComplete="off"
                maxLength={80}
                placeholder="María González"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                className={CLASE_CAMPO}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="usuario-email"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Email *
            </label>
            <div className="relative">
              <Mail
                className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="usuario-email"
                type="email"
                autoComplete="off"
                maxLength={120}
                placeholder="maria@tuhotel.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={CLASE_CAMPO}
              />
            </div>
            <p className="text-xs text-slate-500 mt-2">
              Con este email entra al sistema, así que tiene que ser suyo y no
              repetirse con el de otra cuenta.
            </p>

            {cambiandoMiEmail && (
              <p
                role="alert"
                className="mt-2 flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
              >
                <CircleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Estás cambiando <strong>tu propio</strong> email: la próxima vez
                  vas a entrar con este. Revisá letra por letra que esté bien, y
                  que sea una casilla a la que entrás — si queda mal escrito, no
                  hay otra cuenta que pueda arreglarlo.
                </span>
              </p>
            )}
          </div>

          {!editando && (
            <div>
              <label
                htmlFor="usuario-password"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Contraseña para su primer ingreso *
              </label>
              <div className="relative">
                <KeyRound
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="usuario-password"
                  type={verPassword ? "text" : "password"}
                  autoComplete="new-password"
                  maxLength={200}
                  placeholder="Al menos 10 caracteres"
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  className={CLASE_CAMPO_PASSWORD}
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setVerPassword((v) => !v)}
                    className="p-2 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                    title={verPassword ? "Ocultar" : "Mostrar"}
                    aria-label={
                      verPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                    }
                  >
                    {verPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForm((prev) => ({ ...prev, password: generarPassword() }));
                      setVerPassword(true);
                    }}
                    className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                    title="Generar una contraseña segura"
                    aria-label="Generar una contraseña segura"
                  >
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <p className="text-xs text-slate-500 mt-2">
                Usá el botón de las flechas y dejá que la genere el sistema: no
                tiene que ser una que se acuerde, la va a cambiar apenas entre.
              </p>
            </div>
          )}

          <div className="flex gap-3 justify-end pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={cerrarFormulario}
              disabled={guardando}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!puedeGuardar}
              className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {guardando ? (
                <span
                  className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"
                  aria-hidden="true"
                />
              ) : (
                <Save className="w-4 h-4" aria-hidden="true" />
              )}
              {editando ? "Guardar cambios" : "Crear empleado"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Activar / desactivar */}
      <ConfirmModal
        abierto={aCambiarEstado !== null}
        alCerrar={() => setACambiarEstado(null)}
        alConfirmar={cambiarEstado}
        titulo={
          aCambiarEstado?.activo ? "Sacarle el acceso" : "Devolverle el acceso"
        }
        mensaje={
          aCambiarEstado === null ? (
            ""
          ) : aCambiarEstado.activo ? (
            <>
              <strong>{nombreDe(aCambiarEstado)}</strong> no va a poder volver a
              entrar. Todo lo que cargó —pedidos, gastos, movimientos de stock—
              queda tal cual está, y si vuelve a trabajar se le devuelve el acceso
              desde esta misma pantalla.
              {/*
                No se promete lo que el sistema no hace: desactivar impide
                ingresar de nuevo, pero no invalida la sesión ya abierta (la
                cookie firmada vale hasta que vence). Decirle "no entra más" a
                quien acaba de echar a alguien es venderle una seguridad que no
                tiene; decirle esto le da algo para hacer.
              */}
              <span className="block mt-2">
                Si en este momento tiene el sistema abierto, esa sesión sigue
                andando hasta que venza —12 horas como mucho—. Si la baja es
                urgente, pedile que cierre sesión.
              </span>
            </>
          ) : (
            <>
              <strong>{nombreDe(aCambiarEstado)}</strong> vuelve a poder entrar con
              su email y su contraseña de antes. Si no se la acuerda, generale una
              nueva con la llave del listado.
            </>
          )
        }
        textoConfirmar={aCambiarEstado?.activo ? "Sacar el acceso" : "Dar acceso"}
        textoCancelar="Cancelar"
        tipo={aCambiarEstado?.activo ? "peligro" : "info"}
      />

      {/* Reinicio de contraseña */}
      <ConfirmModal
        abierto={aReiniciar !== null}
        alCerrar={() => setAReiniciar(null)}
        alConfirmar={reiniciarPassword}
        titulo="Generar una contraseña nueva"
        mensaje={
          aReiniciar === null ? (
            ""
          ) : (
            <>
              La contraseña actual de <strong>{nombreDe(aReiniciar)}</strong> deja
              de funcionar en el acto y el sistema genera una nueva. Te la
              mostramos una sola vez para que se la pases.
            </>
          )
        }
        textoConfirmar="Generar"
        textoCancelar="Cancelar"
        tipo="advertencia"
      />

      {/* Credenciales, una sola vez */}
      <Modal
        abierto={credencial !== null}
        alCerrar={() => {
          setCredencial(null);
          setCopiado(false);
        }}
        titulo={credencial?.titulo}
        tamaño="sm"
      >
        {credencial && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Pasale estos datos a <strong>{credencial.nombre}</strong>. La
              contraseña no se vuelve a mostrar: si se pierde, generá otra desde
              el listado.
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                  Email
                </p>
                <p className="text-sm text-slate-800 font-mono break-all">
                  {credencial.email}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                  Contraseña
                </p>
                <p className="text-lg text-slate-900 font-mono break-all">
                  {credencial.password}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void copiarCredencial()}
              className="w-full flex items-center justify-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2.5 rounded-xl font-medium transition-colors"
            >
              {copiado ? (
                <Check className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Copy className="w-4 h-4" aria-hidden="true" />
              )}
              {copiado ? "Copiado" : "Copiar email y contraseña"}
            </button>

            <p className="text-xs text-slate-500">
              Apenas entre, pedile que se ponga una contraseña propia desde Mi
              cuenta.
            </p>

            <div className="flex justify-end pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setCredencial(null);
                  setCopiado(false);
                }}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors"
              >
                Ya la anoté
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

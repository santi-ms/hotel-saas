"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  Bed,
  Building,
  CircleAlert,
  Edit3,
  Hash,
  Home,
  LayoutGrid,
  Save,
  Star,
  Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AccionesTopbar, useTituloPanel } from "@/components/CabeceraPanel";
import { ConfirmModal } from "@/components/ConfirmModal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Modal } from "@/components/Modal";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { formatearMoneda } from "@/lib/moneda";

/*
 * ABM de habitaciones. Port de AgregarHabitacion.jsx.
 *
 * Diferencias de contrato con el original, todas por el backend porteado:
 *
 *   - El id de la habitación es un uuid, no un entero. Donde el original
 *     mostraba "Editando habitación #{id}" ahora va el NÚMERO de habitación,
 *     que es lo que el operador reconoce; un uuid en pantalla no le dice nada.
 *
 *   - PUT /api/habitaciones/{id} es un REEMPLAZO TOTAL: lo que no mandás se
 *     guarda en NULL. El original mandaba solo numero/tipo/precio/capacidad/
 *     descripcion, así que portarlo literal borraría precioMinimo y
 *     precioMaximo — el rango que configura Lista de Precios y con el que se
 *     calcula el precio dinámico. Acá esos dos campos se reenvían tal como
 *     vinieron del GET.
 *
 *   - DELETE devuelve 409 cuando la habitación todavía tiene reservas, pedidos
 *     o conversaciones de WhatsApp, con el detalle de qué la está bloqueando.
 *     El original tapaba cualquier falla con un "Error al eliminar habitación"
 *     genérico; acá el mensaje del servidor se muestra adentro del diálogo de
 *     confirmación, que queda abierto.
 *
 *   - Se agrega el botón de inventario inicial (POST /api/habitaciones/sembrar).
 *     El endpoint original tenía las 15 habitaciones de un hotel escritas en el
 *     código; el porteado recibe la lista en el body, así que la pantalla la
 *     genera a partir de un rango de números.
 */

/* ─────────── tipos ─────────── */

type Habitacion = {
  id: string;
  numero: number;
  tipo: string;
  precio: number | null;
  precioMinimo: number | null;
  precioMaximo: number | null;
  capacidad: number;
  descripcion: string | null;
};

/** Cuerpo del POST y del PUT. El PUT reemplaza la fila entera. */
type CuerpoHabitacion = {
  numero: number;
  tipo: string;
  capacidad: number;
  precio: number | null;
  precioMinimo: number | null;
  precioMaximo: number | null;
  descripcion: string | null;
};

/** Item de la siembra: lo omitido se conserva, por eso no lleva nulls. */
type HabitacionSembrada = {
  numero: number;
  tipo: string;
  capacidad: number;
  precio?: number;
};

type RespuestaSiembra = {
  mensaje: string;
  resumen: {
    creadas: number;
    actualizadas: number;
    intactas: number;
    total: number;
  };
};

type FormHabitacion = {
  numero: string;
  tipo: string;
  capacidad: string;
  precio: string;
  descripcion: string;
};

type FormSiembra = {
  cantidad: string;
  numeroInicial: string;
  tipo: string;
  capacidad: string;
  precio: string;
};

/* ─────────── constantes ─────────── */

/*
 * Los `valor` viajan tal cual al backend, con la tilde de "estándar" incluida.
 * Cualquier reemplazo de estos literales tiene que respetarla: el badge y las
 * comparaciones del resto del sistema se hacen contra estas cadenas exactas.
 */
const TIPOS = [
  { valor: "estándar", etiqueta: "Estándar" },
  { valor: "confort", etiqueta: "Confort" },
  { valor: "suite", etiqueta: "Suite" },
  { valor: "premium", etiqueta: "Premium" },
] as const;

const CAPACIDADES_BASE = [1, 2, 3, 4, 5, 6];

const FORM_VACIO: FormHabitacion = {
  numero: "",
  tipo: "estándar",
  capacidad: "2",
  precio: "",
  descripcion: "",
};

const SIEMBRA_VACIA: FormSiembra = {
  cantidad: "10",
  numeroInicial: "101",
  tipo: "estándar",
  capacidad: "2",
  precio: "",
};

/*
 * El padding horizontal va aparte del resto porque dos campos llevan un ícono
 * adentro y necesitan más lugar a la izquierda. Sumar `pl-12` a una base que ya
 * trae `px-4` funcionaría por el orden en que Tailwind emite las utilidades,
 * pero deja el resultado atado a ese detalle; así no hay dos reglas peleando.
 */
const CAMPO_BASE =
  "w-full bg-slate-50 border border-slate-300 rounded-xl py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent placeholder-slate-400";

const CLASE_CAMPO = `${CAMPO_BASE} px-4`;
const CLASE_CAMPO_CON_ICONO = `${CAMPO_BASE} pl-12 pr-4`;
const CLASE_CAMPO_CON_SIGNO = `${CAMPO_BASE} pl-8 pr-4`;

const ESTILO_POR_TIPO: Record<string, string> = {
  "estándar": "bg-blue-100 text-blue-700 border-blue-200",
  confort: "bg-purple-100 text-purple-700 border-purple-200",
  suite: "bg-amber-100 text-amber-700 border-amber-200",
  premium: "bg-emerald-100 text-emerald-700 border-emerald-200",
};

const ICONO_POR_TIPO: Record<string, LucideIcon> = {
  "estándar": Bed,
  confort: Home,
  suite: Star,
  premium: Building,
};

/* ─────────── helpers ─────────── */

/*
 * El tipo llega como texto libre desde la base, así que se normaliza antes de
 * buscarlo en las tablas de arriba. El .normalize("NFC") no es paranoia: "á"
 * se puede guardar compuesta (U+00E1) o descompuesta (a + U+0301), las dos se
 * ven idénticas y sin normalizar la segunda caería siempre en el badge gris.
 */
function claveDeTipo(tipo: string | null | undefined): string {
  return (tipo ?? "").normalize("NFC").trim().toLowerCase();
}

function estiloDeTipo(tipo: string | null | undefined): string {
  return (
    ESTILO_POR_TIPO[claveDeTipo(tipo)] ??
    "bg-slate-100 text-slate-700 border-slate-200"
  );
}

function iconoDeTipo(tipo: string | null | undefined): LucideIcon {
  return ICONO_POR_TIPO[claveDeTipo(tipo)] ?? Home;
}

/** El original hacía tipo.charAt(0) sin guarda y una fila sin tipo lo rompía. */
function etiquetaDeTipo(tipo: string | null | undefined): string {
  const texto = (tipo ?? "").trim();
  if (texto === "") return "Sin tipo";
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function personas(cantidad: number): string {
  return cantidad === 1 ? "1 persona" : `${cantidad} personas`;
}

/**
 * Describe el rango del precio dinámico, o null si no hay ninguno configurado.
 *
 * Los dos extremos son independientes en la base: mostrar el que falta como
 * "$ 0" haría creer que la habitación puede llegar a cotizar cero.
 */
function rangoDinamico(
  minimo: number | null,
  maximo: number | null,
  moneda: string,
): string | null {
  if (minimo !== null && maximo !== null) {
    return `entre ${formatearMoneda(minimo, moneda)} y ${formatearMoneda(maximo, moneda)}`;
  }
  if (minimo !== null) return `con un mínimo de ${formatearMoneda(minimo, moneda)}`;
  if (maximo !== null) return `con un máximo de ${formatearMoneda(maximo, moneda)}`;
  return null;
}

function plural(cantidad: number, singular: string, varios: string): string {
  return cantidad === 1 ? singular : varios;
}

/* ─────────── esqueleto de carga ─────────── */

function TarjetaEsqueleto() {
  return (
    <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <Skeleton className="h-9 w-9" redondeo="rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>
        <Skeleton className="h-4 w-12" />
      </div>
      <Skeleton className="h-6 w-24 mb-2" redondeo="rounded-full" />
      <Skeleton className="h-3 w-20" />
    </div>
  );
}

/* ─────────── pantalla ─────────── */

export default function PaginaAgregarHabitacion() {
  const toast = useToast();
  const { hotel } = useSesion();
  const moneda = hotel?.moneda ?? "ARS";

  const [habitaciones, setHabitaciones] = useState<Habitacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<FormHabitacion>(FORM_VACIO);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const [aEliminar, setAEliminar] = useState<Habitacion | null>(null);

  const [mostrarSiembra, setMostrarSiembra] = useState(false);
  const [formSiembra, setFormSiembra] = useState<FormSiembra>(SIEMBRA_VACIA);
  const [sembrando, setSembrando] = useState(false);

  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  /* ── carga ── */

  const cargarHabitaciones = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      // Sin checkin/checkout el endpoint devuelve el precio CONFIGURADO, que es
      // el que esta pantalla edita. El dinámico es asunto de Lista de Precios.
      const datos = await api.get<Habitacion[]>("/api/habitaciones");
      if (!montado.current) return;
      setHabitaciones(datos);
    } catch (e) {
      if (!montado.current) return;
      setHabitaciones([]);
      setError(mensajeDeError(e, "No se pudieron cargar las habitaciones"));
    } finally {
      if (montado.current) setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargarHabitaciones();
  }, [cargarHabitaciones]);

  /* ── derivados ── */

  const habitacionEnEdicion = useMemo(
    () => habitaciones.find((h) => h.id === editandoId) ?? null,
    [habitaciones, editandoId],
  );

  const textoRangoDinamico = habitacionEnEdicion
    ? rangoDinamico(
        habitacionEnEdicion.precioMinimo,
        habitacionEnEdicion.precioMaximo,
        moneda,
      )
    : null;

  // El título fijo de la ruta ("Habitaciones") vive en el mapa TITULOS del
  // layout; acá solo se pisa mientras se está editando, como hacía el original
  // con pageTitle.
  useTituloPanel(
    habitacionEnEdicion
      ? `Editar habitación ${habitacionEnEdicion.numero}`
      : "Habitaciones",
  );

  /*
   * El select ofrece 1 a 6 igual que el original, pero el backend acepta hasta
   * 20 y la siembra o Lista de Precios pueden dejar una habitación de 8. Sin
   * esta opción extra, editar esa habitación mostraría el select en blanco y
   * cualquier toque la degradaría a 6, que la saca de las búsquedas de
   * disponibilidad por capacidad.
   */
  const capacidadForm = Number.parseInt(form.capacidad, 10);
  const capacidades = useMemo(() => {
    if (Number.isInteger(capacidadForm) && !CAPACIDADES_BASE.includes(capacidadForm)) {
      return [...CAPACIDADES_BASE, capacidadForm].sort((a, b) => a - b);
    }
    return CAPACIDADES_BASE;
  }, [capacidadForm]);
  const hayCapacidadExtra = capacidades.length > CAPACIDADES_BASE.length;

  /* ── alta y edición ── */

  const limpiarForm = () => {
    setForm(FORM_VACIO);
    setEditandoId(null);
  };

  const cargarParaEditar = (habitacion: Habitacion) => {
    setForm({
      numero: String(habitacion.numero),
      tipo: habitacion.tipo,
      capacidad: String(habitacion.capacidad ?? 2),
      precio: habitacion.precio === null ? "" : String(habitacion.precio),
      descripcion: habitacion.descripcion ?? "",
    });
    setEditandoId(habitacion.id);
    // El formulario está arriba de la grilla: sin esto el click en el lápiz de
    // una tarjeta del final no parece hacer nada.
    window.scrollTo(0, 0);
  };

  const guardar = async () => {
    if (guardando) return;

    const numeroTexto = form.numero.trim();
    if (numeroTexto === "" || form.tipo.trim() === "") {
      toast.error("El número y tipo de habitación son obligatorios");
      return;
    }

    const numero = Number.parseInt(numeroTexto, 10);
    if (!Number.isInteger(numero) || numero <= 0) {
      toast.error("El número de habitación debe ser un número positivo");
      return;
    }

    // Chequeo local, igual que el original: le da respuesta inmediata al
    // operador. El unique (hotelId, numero) de la base es el que manda de
    // verdad y devuelve 409 si alguien cargó el mismo número desde otra
    // pestaña mientras tanto.
    if (habitaciones.some((h) => h.numero === numero && h.id !== editandoId)) {
      toast.error("Ya existe una habitación con ese número");
      return;
    }

    const capacidad = Number.parseInt(form.capacidad, 10);
    if (!Number.isInteger(capacidad) || capacidad <= 0) {
      toast.error("La capacidad debe ser un número positivo");
      return;
    }

    const precioTexto = form.precio.trim();
    let precio: number | null = null;
    if (precioTexto !== "") {
      precio = Number.parseFloat(precioTexto);
      if (!Number.isFinite(precio) || precio < 0) {
        toast.error("El precio debe ser un número positivo");
        return;
      }
    }

    const descripcion = form.descripcion.trim();

    const cuerpo: CuerpoHabitacion = {
      numero,
      tipo: form.tipo,
      capacidad,
      precio,
      descripcion: descripcion === "" ? null : descripcion,
      /*
       * El rango del precio dinámico no se edita acá, pero el PUT reemplaza la
       * fila entera: omitirlo lo guardaría en NULL y le apagaría el precio
       * dinámico a la habitación sin que nadie lo pida. Se reenvía el que ya
       * tenía. En un alta no hay nada previo, así que van en null.
       */
      precioMinimo: habitacionEnEdicion?.precioMinimo ?? null,
      precioMaximo: habitacionEnEdicion?.precioMaximo ?? null,
    };

    setGuardando(true);
    try {
      if (editandoId) {
        await api.put(`/api/habitaciones/${editandoId}`, cuerpo);
        toast.success("Habitación actualizada correctamente");
      } else {
        await api.post("/api/habitaciones", cuerpo);
        toast.success("Habitación registrada correctamente");
      }
      limpiarForm();
      await cargarHabitaciones();
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudo guardar la habitación"));
    } finally {
      if (montado.current) setGuardando(false);
    }
  };

  /* ── borrado ── */

  /*
   * Sin try/catch a propósito: ConfirmModal espera la promesa, y si rechaza
   * deja el diálogo abierto mostrando el mensaje del servidor. Eso es lo que
   * hace visible el 409 con el detalle de qué reservas o pedidos bloquean el
   * borrado, en vez del "Error al eliminar habitación" del original.
   */
  const eliminarHabitacion = async () => {
    if (!aEliminar) return;
    await api.delete(`/api/habitaciones/${aEliminar.id}`);
    toast.success(`Habitación ${aEliminar.numero} eliminada correctamente`);
    if (editandoId === aEliminar.id) limpiarForm();
    await cargarHabitaciones();
  };

  /* ── siembra de inventario ── */

  const cantidadSiembra = Number.parseInt(formSiembra.cantidad, 10);
  const inicioSiembra = Number.parseInt(formSiembra.numeroInicial, 10);

  const numerosSiembra = useMemo(() => {
    if (
      !Number.isInteger(cantidadSiembra) ||
      !Number.isInteger(inicioSiembra) ||
      cantidadSiembra < 1 ||
      cantidadSiembra > 200 ||
      inicioSiembra < 1
    ) {
      return [];
    }
    return Array.from({ length: cantidadSiembra }, (_, i) => inicioSiembra + i);
  }, [cantidadSiembra, inicioSiembra]);

  // El endpoint es un upsert: los números que ya existen se pisan, no fallan.
  // Conviene decirlo antes de apretar el botón y no después.
  const yaExistentes = useMemo(() => {
    const existentes = new Set(habitaciones.map((h) => h.numero));
    return numerosSiembra.filter((n) => existentes.has(n));
  }, [numerosSiembra, habitaciones]);

  const abrirSiembra = () => {
    setFormSiembra(SIEMBRA_VACIA);
    setMostrarSiembra(true);
  };

  const sembrar = async () => {
    if (sembrando) return;

    if (numerosSiembra.length === 0) {
      toast.error(
        "Revisá la cantidad (1 a 200) y el número inicial: tienen que ser enteros positivos",
      );
      return;
    }

    const capacidad = Number.parseInt(formSiembra.capacidad, 10);
    if (!Number.isInteger(capacidad) || capacidad < 1 || capacidad > 20) {
      toast.error("La capacidad debe ser un número entero entre 1 y 20");
      return;
    }

    const precioTexto = formSiembra.precio.trim();
    let precio: number | undefined;
    if (precioTexto !== "") {
      const valor = Number.parseFloat(precioTexto);
      if (!Number.isFinite(valor) || valor < 0) {
        toast.error("El precio debe ser un número positivo");
        return;
      }
      precio = valor;
    }

    // Sin precio el campo se OMITE, no se manda null: en la siembra lo omitido
    // conserva el valor que ya tenía la habitación.
    const items: HabitacionSembrada[] = numerosSiembra.map((numero) => ({
      numero,
      tipo: formSiembra.tipo,
      capacidad,
      ...(precio === undefined ? {} : { precio }),
    }));

    setSembrando(true);
    try {
      const respuesta = await api.post<RespuestaSiembra>(
        "/api/habitaciones/sembrar",
        items,
      );
      toast.success(respuesta.mensaje, 6000);
      setMostrarSiembra(false);
      await cargarHabitaciones();
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudo cargar el inventario"));
    } finally {
      if (montado.current) setSembrando(false);
    }
  };

  /* ── render ── */

  const puedeGuardar =
    !guardando && form.numero.trim() !== "" && form.tipo.trim() !== "";

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <AccionesTopbar>
        <button
          type="button"
          onClick={abrirSiembra}
          className="inline-flex items-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-3 py-2 rounded-xl text-sm font-medium transition-colors"
        >
          <LayoutGrid className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">Inventario inicial</span>
        </button>
      </AccionesTopbar>

      {/* Formulario de alta / edición */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        {habitacionEnEdicion && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6">
            <div className="flex items-center gap-2 text-blue-700">
              <Edit3 className="w-5 h-5" aria-hidden="true" />
              {/* El original mostraba el id; con uuid no le sirve a nadie. */}
              <span className="font-medium">
                Editando habitación {habitacionEnEdicion.numero}
              </span>
            </div>
            {textoRangoDinamico && (
              <p className="text-xs text-blue-600 mt-1">
                Tiene precio dinámico {textoRangoDinamico}. Ese rango se conserva al
                guardar y se edita en Lista de Precios.
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label
              htmlFor="hab-numero"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Número de habitación *
            </label>
            <div className="relative">
              <Hash
                className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="hab-numero"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                placeholder="101, 102, 201..."
                value={form.numero}
                onChange={(e) => setForm({ ...form, numero: e.target.value })}
                className={CLASE_CAMPO_CON_ICONO}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="hab-tipo"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Tipo de habitación *
            </label>
            <select
              id="hab-tipo"
              value={form.tipo}
              onChange={(e) => setForm({ ...form, tipo: e.target.value })}
              className={CLASE_CAMPO}
            >
              {TIPOS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.etiqueta}
                </option>
              ))}
              {/* Una habitación cargada con otro tipo (siembra, importación) no
                  tiene que perderlo por abrir el formulario. */}
              {form.tipo !== "" &&
                !TIPOS.some((t) => t.valor === form.tipo) && (
                  <option value={form.tipo}>{etiquetaDeTipo(form.tipo)}</option>
                )}
            </select>
          </div>

          <div>
            <label
              htmlFor="hab-capacidad"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Capacidad (personas)
            </label>
            <select
              id="hab-capacidad"
              value={form.capacidad}
              onChange={(e) => setForm({ ...form, capacidad: e.target.value })}
              className={CLASE_CAMPO}
            >
              {capacidades.map((c) => (
                <option key={c} value={String(c)}>
                  {c === 6 && !hayCapacidadExtra ? "6+ personas" : personas(c)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="hab-precio"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Precio por noche (opcional)
            </label>
            <div className="relative">
              <span
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              >
                $
              </span>
              <input
                id="hab-precio"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="0.00"
                value={form.precio}
                onChange={(e) => setForm({ ...form, precio: e.target.value })}
                className={CLASE_CAMPO_CON_SIGNO}
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="hab-descripcion"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Descripción (opcional)
            </label>
            <textarea
              id="hab-descripcion"
              rows={3}
              maxLength={500}
              placeholder="Ej: Habitación con vista al mar, aire acondicionado, TV LED, minibar..."
              value={form.descripcion}
              onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              className={`${CLASE_CAMPO} resize-none`}
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 mt-6">
          <button
            type="button"
            onClick={() => void guardar()}
            disabled={!puedeGuardar}
            className="flex items-center justify-center gap-2 bg-orange-600 hover:bg-orange-700 text-white px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
          >
            {guardando ? (
              <span
                className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"
                aria-hidden="true"
              />
            ) : (
              <Save className="w-5 h-5" aria-hidden="true" />
            )}
            {editandoId ? "Actualizar Habitación" : "Agregar Habitación"}
          </button>

          {editandoId && (
            <button
              type="button"
              onClick={limpiarForm}
              disabled={guardando}
              className="flex items-center justify-center gap-2 bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-3 rounded-xl font-medium transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
              Cancelar Edición
            </button>
          )}
        </div>
      </section>

      {/* Habitaciones registradas */}
      <section className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
            <Building className="w-6 h-6 text-orange-600" aria-hidden="true" />
            Habitaciones Registradas ({habitaciones.length})
          </h3>
        </div>

        {cargando ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <TarjetaEsqueleto key={i} />
            ))}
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
              onClick={() => void cargarHabitaciones()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : habitaciones.length === 0 ? (
          <EstadoVacio
            icono={Home}
            titulo="No hay habitaciones registradas"
            descripcion="Cargá las habitaciones una por una con el formulario de arriba, o generá el inventario completo de una vez."
            accion={{
              etiqueta: "Cargar inventario inicial",
              alHacerClick: abrirSiembra,
            }}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-6">
            {habitaciones.map((habitacion) => {
              const IconoTipo = iconoDeTipo(habitacion.tipo);
              const enEdicion = habitacion.id === editandoId;

              return (
                <article
                  key={habitacion.id}
                  className={`bg-slate-50 rounded-xl p-4 border transition-all duration-200 hover:shadow-md ${
                    enEdicion
                      ? "border-blue-400 ring-2 ring-blue-200"
                      : "border-slate-200"
                  }`}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="bg-orange-600 p-2 rounded-lg">
                        <Home className="w-4 h-4 text-white" aria-hidden="true" />
                      </div>
                      <div>
                        <h4 className="font-semibold text-slate-800">
                          Habitación {habitacion.numero}
                        </h4>
                        <p className="text-sm text-slate-600">
                          Capacidad: {personas(habitacion.capacidad ?? 2)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => cargarParaEditar(habitacion)}
                        className="p-1 text-blue-600 hover:bg-blue-50 rounded transition-colors duration-200"
                        title={`Editar habitación ${habitacion.numero}`}
                        aria-label={`Editar habitación ${habitacion.numero}`}
                      >
                        <Edit3 className="w-4 h-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setAEliminar(habitacion)}
                        className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors duration-200"
                        title={`Eliminar habitación ${habitacion.numero}`}
                        aria-label={`Eliminar habitación ${habitacion.numero}`}
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium border ${estiloDeTipo(habitacion.tipo)}`}
                    >
                      <IconoTipo className="w-4 h-4" aria-hidden="true" />
                      {etiquetaDeTipo(habitacion.tipo)}
                    </div>

                    {/*
                     * Contra null, no contra falsy: el original usaba
                     * `habitacion.precio &&` y una habitación con precio 0
                     * cargado a propósito se veía igual que una sin precio
                     * configurado.
                     */}
                    {habitacion.precio !== null && (
                      <div className="text-sm text-green-600 font-semibold">
                        {formatearMoneda(habitacion.precio, moneda)} / noche
                      </div>
                    )}

                    {habitacion.descripcion && (
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {habitacion.descripcion}
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Confirmación de borrado */}
      <ConfirmModal
        abierto={aEliminar !== null}
        alCerrar={() => setAEliminar(null)}
        alConfirmar={eliminarHabitacion}
        titulo="Eliminar Habitación"
        mensaje={
          <>
            ¿Estás seguro de que deseas eliminar la habitación{" "}
            <strong>{aEliminar?.numero}</strong>? Esta acción no se puede deshacer.
          </>
        }
        textoConfirmar="Eliminar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />

      {/* Inventario inicial */}
      <Modal
        abierto={mostrarSiembra}
        alCerrar={() => {
          if (!sembrando) setMostrarSiembra(false);
        }}
        titulo="Cargar inventario inicial"
        tamaño="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Genera un rango de habitaciones consecutivas de una sola vez. Los números
            que ya existan se actualizan con el tipo y la capacidad que elijas; los que
            no existan se crean.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="siembra-cantidad"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Cantidad de habitaciones
              </label>
              <input
                id="siembra-cantidad"
                type="number"
                min="1"
                max="200"
                step="1"
                inputMode="numeric"
                value={formSiembra.cantidad}
                onChange={(e) =>
                  setFormSiembra({ ...formSiembra, cantidad: e.target.value })
                }
                className={CLASE_CAMPO}
              />
            </div>

            <div>
              <label
                htmlFor="siembra-inicial"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Número inicial
              </label>
              <input
                id="siembra-inicial"
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={formSiembra.numeroInicial}
                onChange={(e) =>
                  setFormSiembra({ ...formSiembra, numeroInicial: e.target.value })
                }
                className={CLASE_CAMPO}
              />
            </div>

            <div>
              <label
                htmlFor="siembra-tipo"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Tipo
              </label>
              <select
                id="siembra-tipo"
                value={formSiembra.tipo}
                onChange={(e) =>
                  setFormSiembra({ ...formSiembra, tipo: e.target.value })
                }
                className={CLASE_CAMPO}
              >
                {TIPOS.map((t) => (
                  <option key={t.valor} value={t.valor}>
                    {t.etiqueta}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="siembra-capacidad"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Capacidad (personas)
              </label>
              <input
                id="siembra-capacidad"
                type="number"
                min="1"
                max="20"
                step="1"
                inputMode="numeric"
                value={formSiembra.capacidad}
                onChange={(e) =>
                  setFormSiembra({ ...formSiembra, capacidad: e.target.value })
                }
                className={CLASE_CAMPO}
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="siembra-precio"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Precio por noche (opcional)
              </label>
              <input
                id="siembra-precio"
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                placeholder="Vacío conserva el precio que ya tenga cada habitación"
                value={formSiembra.precio}
                onChange={(e) =>
                  setFormSiembra({ ...formSiembra, precio: e.target.value })
                }
                className={CLASE_CAMPO}
              />
            </div>
          </div>

          {numerosSiembra.length === 0 ? (
            <p className="text-sm text-red-600">
              Poné una cantidad entre 1 y 200 y un número inicial positivo.
            </p>
          ) : (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-700 space-y-1">
              <p>
                Se van a procesar{" "}
                <strong>
                  {numerosSiembra.length}{" "}
                  {plural(numerosSiembra.length, "habitación", "habitaciones")}
                </strong>
                : de la {numerosSiembra[0]} a la{" "}
                {numerosSiembra[numerosSiembra.length - 1]}.
              </p>
              {yaExistentes.length > 0 && (
                <p className="text-amber-700">
                  {yaExistentes.length}{" "}
                  {plural(yaExistentes.length, "ya existe", "ya existen")} (
                  {yaExistentes.slice(0, 10).join(", ")}
                  {yaExistentes.length > 10 ? "…" : ""}) y se{" "}
                  {plural(yaExistentes.length, "actualiza", "actualizan")}.
                </p>
              )}
            </div>
          )}

          <div className="flex gap-3 justify-end pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setMostrarSiembra(false)}
              disabled={sembrando}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void sembrar()}
              disabled={sembrando || numerosSiembra.length === 0}
              className="px-4 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white font-medium transition-colors inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {sembrando && (
                <span
                  className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"
                  aria-hidden="true"
                />
              )}
              Cargar inventario
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

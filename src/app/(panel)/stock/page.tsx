"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  CircleAlert,
  Edit3,
  History,
  Minus,
  Package,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import ConfirmModal from "@/components/ConfirmModal";
import EstadoVacio from "@/components/EstadoVacio";
import Modal from "@/components/Modal";
import { SkeletonTable } from "@/components/Skeleton";
import { numeroCorto } from "@/components/TicketTermico";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";

/*
 * Control de Stock. Port de src/GestionarStock.jsx.
 *
 * ───────── LO QUE CAMBIA RESPECTO DEL ORIGINAL Y POR QUÉ ─────────
 *
 * 1. EL NÚMERO DE PEDIDO YA NO SE PARSEA DEL TEXTO. El original sacaba el
 *    distintivo "Pedido #N" del feed con /pedido #(\d+)/i sobre el motivo, o sea
 *    dependía de una frase que escribía el backend. Ahora movimientos_stock
 *    tiene `pedido_id` de verdad y el badge sale de ahí. Como el id pasó a ser
 *    un uuid, se muestra abreviado con numeroCorto(), el mismo formato que
 *    imprime el ticket, para que el número que se ve acá y el del comprobante
 *    sean el mismo.
 *
 * 2. EL BORRADO ES BAJA LÓGICA. DELETE marca `eliminado_en` en vez de borrar la
 *    fila, así que el historial de ventas del producto sobrevive y volver a
 *    darlo de alta con el mismo nombre lo reactiva. El texto del diálogo se
 *    corrigió: decía "esta acción no se puede deshacer" y ya no es cierto.
 *
 * 3. LA URL DEL FEED GLOBAL ES /api/stock/historial, sin el "/todos" del
 *    original (ese segmento existía sólo para esquivar el ruteo de FastAPI).
 *
 * 4. FECHAS EN LA ZONA DEL HOTEL. El original formateaba con toLocaleDateString
 *    sin timeZone, o sea con la zona del dispositivo: una recepción con la
 *    computadora mal configurada veía los movimientos corridos. Acá la zona sale
 *    de la sesión.
 *
 * 5. EL UPSERT SILENCIOSO SE AVISA. POST /stock pisa la cantidad cuando el
 *    nombre ya existe (semántica del original, se mantiene). Antes eso pasaba
 *    sin que nadie se enterara; ahora el formulario avisa ANTES de guardar que
 *    va a reemplazar, y el toast usa el mensaje real del servidor, que distingue
 *    "creado" de "actualizado".
 *
 * 6. LOS BOTONES +1/-1 SE BLOQUEAN MIENTRAS VIAJA EL PUT. En el original cada
 *    click leía la cantidad todavía sin refrescar, así que dos clicks rápidos
 *    mandaban dos veces el MISMO valor nuevo y una de las dos unidades se
 *    perdía.
 *
 * Todo lo demás —los filtros, el orden, quién ve qué, los colores del feed— es
 * el original tal cual, incluido el filtro "Stock bajo", que es más estricto que
 * el badge del mismo nombre (ver `pasaFiltroEstado`).
 */

/* ─────────── contratos de la API ─────────── */

const CATEGORIAS = ["bebidas", "comidas"] as const;
type CategoriaStock = (typeof CATEGORIAS)[number];

type TipoMovimiento = "entrada" | "salida" | "ajuste" | "venta";

/** GET /api/stock — array plano, ya ordenado por nombre. */
type Producto = {
  id: string;
  nombre_producto: string;
  categoria: CategoriaStock;
  cantidad: number;
  cantidad_minima: number;
  /** ISO con offset del hotel: "2026-09-03T10:15:00-03:00". */
  fecha_actualizacion: string;
};

/** POST /api/stock y PUT /api/stock/{id}. */
type RespuestaProducto = { mensaje: string; stock: Producto };

/**
 * Lo que las dos vistas de historial tienen en común.
 *
 * Los dos endpoints devuelven formas distintas a propósito (el del producto
 * trae usuario_id y no el nombre; el global al revés), así que la tarjeta pide
 * sólo lo que dibuja.
 */
type MovimientoVisible = {
  id: string;
  tipo: TipoMovimiento;
  cantidad_anterior: number;
  cantidad_nueva: number;
  diferencia: number;
  /** Unidades pedidas, que no siempre son las que salieron si no alcanzaba el stock. */
  cantidad_solicitada: number | null;
  motivo: string | null;
  pedido_id: string | null;
  fecha: string;
};

/** GET /api/stock/{id}/historial */
type MovimientoProducto = MovimientoVisible & {
  stock_id: string;
  usuario_id: string | null;
};

/** GET /api/stock/historial */
type MovimientoGlobal = MovimientoVisible & {
  stock_id: string;
  nombre_producto: string;
  categoria: CategoriaStock | null;
};

/* ─────────── filtros ─────────── */

type FiltroCategoria = "todas" | CategoriaStock;
type FiltroEstado = "todos" | "bajo" | "agotado";
type Orden = "nombre" | "cantidad" | "fecha";

const FILTROS_POR_DEFECTO = {
  busqueda: "",
  categoria: "todas" as FiltroCategoria,
  estado: "todos" as FiltroEstado,
  orden: "nombre" as Orden,
};

/* ─────────── formulario ─────────── */

type FormProducto = {
  nombre_producto: string;
  categoria: CategoriaStock;
  /*
   * Las cantidades viven como texto y se parsean al guardar. El original hacía
   * parseInt(value) || 0 en cada tecla, así que borrar el campo lo devolvía a
   * "0" y había que seleccionar el cero para escribir encima.
   */
  cantidad: string;
  cantidad_minima: string;
};

const FORM_VACIO: FormProducto = {
  nombre_producto: "",
  categoria: "bebidas",
  cantidad: "0",
  cantidad_minima: "0",
};

/** Sugerencias del datalist. Son las 12 del original, tal cual. */
const PRODUCTOS_SUGERIDOS = [
  "Coca Cola Vidrio",
  "Coca Cola Lata",
  "Coca Cola Plástico",
  "Agua Mineral 500ml",
  "Cerveza Quilmes",
  "Jugo de Naranja",
  "Café Expresso",
  "Cerveza Brahma",
  "Agua con Gas",
  "Gaseosa Sprite",
  "Vino Tinto",
  "Vino Blanco",
];

const CLASE_CAMPO =
  "w-full px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500";

/** Cuántos movimientos se traen en cada feed. */
const LIMITE_MOVIMIENTOS = 100;

/* ─────────── helpers ─────────── */

/** "" vale 0 (como el parseInt||0 del original); un texto no entero da NaN. */
function aEntero(texto: string): number {
  const limpio = texto.trim();
  if (limpio === "") return 0;
  const n = Number(limpio);
  return Number.isInteger(n) ? n : Number.NaN;
}

function normalizarNombre(nombre: string): string {
  return nombre.trim().toLowerCase();
}

/** Milisegundos de un ISO, o 0 si no se puede parsear (para no romper el orden). */
function instante(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

type EstadoProducto = { texto: string; clases: string; Icono: LucideIcon };

/**
 * El badge de la fila. OJO: no es el mismo criterio que el filtro "Stock bajo"
 * del selector, que además exige cantidad_minima > 0 (ver `pasaFiltroEstado`).
 */
function estadoDe(cantidad: number, minima: number): EstadoProducto {
  if (cantidad <= 0) {
    return {
      texto: "Sin stock",
      clases: "bg-red-100 text-red-700 border-red-200",
      Icono: AlertTriangle,
    };
  }
  if (cantidad <= minima) {
    return {
      texto: "Stock bajo",
      clases: "bg-yellow-100 text-yellow-700 border-yellow-200",
      Icono: AlertTriangle,
    };
  }
  return {
    texto: "En stock",
    clases: "bg-green-100 text-green-700 border-green-200",
    Icono: Package,
  };
}

/*
 * El filtro es MÁS estricto que el badge: un producto con cantidad_minima = 0
 * nunca cae en "Stock bajo" aunque esté al límite. Es del original y se copia
 * tal cual: aflojarlo cambiaría los números que la recepción viene mirando.
 */
function pasaFiltroEstado(producto: Producto, filtro: FiltroEstado): boolean {
  if (filtro === "agotado") return producto.cantidad <= 0;
  if (filtro === "bajo") {
    return (
      producto.cantidad > 0 &&
      producto.cantidad <= producto.cantidad_minima &&
      producto.cantidad_minima > 0
    );
  }
  return true;
}

const ETIQUETA_MOVIMIENTO: Record<TipoMovimiento, string> = {
  entrada: "Entrada",
  salida: "Salida",
  ajuste: "Ajuste manual",
  venta: "Venta",
};

type Tono = "positivo" | "negativo" | "neutro" | "neutroGlobal";

const TONOS: Record<Tono, { caja: string; icono: string; Icono: LucideIcon }> = {
  positivo: {
    caja: "bg-green-50 border-green-200",
    icono: "text-green-600",
    Icono: TrendingUp,
  },
  negativo: {
    caja: "bg-red-50 border-red-200",
    icono: "text-red-600",
    Icono: TrendingDown,
  },
  neutro: {
    caja: "bg-slate-50 border-slate-200",
    icono: "text-slate-500",
    Icono: ArrowUpDown,
  },
  neutroGlobal: {
    caja: "bg-blue-50 border-blue-200",
    icono: "text-blue-600",
    Icono: ArrowUpDown,
  },
};

/* ─────────── debounce ─────────── */

/*
 * Port de hooks/useDebounce.js. Está duplicado en configuracion-precios/page.tsx
 * con el mismo cuerpo: ésta es la segunda pantalla que lo necesita, así que ya
 * amerita subirlo a @/hooks (queda pedido en `necesitaCompartido`).
 */
function useValorDemorado<T>(valor: T, ms: number): T {
  const [demorado, setDemorado] = useState(valor);

  useEffect(() => {
    const id = setTimeout(() => setDemorado(valor), ms);
    return () => clearTimeout(id);
  }, [valor, ms]);

  return demorado;
}

/* ─────────── tarjeta de movimiento ─────────── */

type PropsTarjetaMovimiento = {
  movimiento: MovimientoVisible;
  /** El feed global además muestra el producto y pinta de azul los neutros. */
  variante: "producto" | "global";
  nombreProducto?: string;
  categoria?: CategoriaStock | null;
  formatearFecha: (iso: string | null) => string;
};

function TarjetaMovimiento({
  movimiento,
  variante,
  nombreProducto,
  categoria,
  formatearFecha,
}: PropsTarjetaMovimiento) {
  const global = variante === "global";
  const { diferencia } = movimiento;
  const esVenta = movimiento.tipo === "venta";

  /*
   * El original elegía entre flecha verde para arriba y flecha roja para abajo,
   * sin caso intermedio: un renombre (diferencia 0) aparecía con la flecha roja
   * de una salida. Los movimientos que no mueven unidades ahora usan el icono
   * neutro.
   */
  const tono: Tono =
    esVenta || diferencia < 0
      ? "negativo"
      : diferencia > 0
        ? "positivo"
        : global
          ? "neutroGlobal"
          : "neutro";

  const { caja, icono, Icono } = TONOS[tono];

  // Una venta de 5 unidades con sólo 2 en stock deja diferencia -2: sin esta
  // línea el número se lee como un error de carga.
  const salidaRecortada =
    movimiento.cantidad_solicitada !== null &&
    movimiento.cantidad_solicitada > Math.abs(diferencia);

  return (
    <div className={`p-4 rounded-lg border ${caja}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <Icono className={`w-5 h-5 mt-0.5 shrink-0 ${icono}`} aria-hidden="true" />

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="font-semibold text-slate-800">
                {ETIQUETA_MOVIMIENTO[movimiento.tipo]}
              </span>
              {movimiento.pedido_id && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium">
                  Pedido #{numeroCorto(movimiento.pedido_id)}
                </span>
              )}
            </div>

            {global && (
              <div className="text-sm font-medium text-slate-700 mb-1 truncate">
                {nombreProducto}
                {categoria && (
                  <span className="ml-2 text-xs text-slate-500">({categoria})</span>
                )}
              </div>
            )}

            <div className="text-sm text-slate-600">
              {global && <span className="font-medium">Cantidad: </span>}
              {movimiento.cantidad_anterior} → {movimiento.cantidad_nueva}
              {diferencia !== 0 && (
                <span
                  className={`ml-2 font-semibold ${
                    diferencia > 0 ? "text-green-600" : "text-red-600"
                  }`}
                >
                  ({diferencia > 0 ? "+" : ""}
                  {diferencia})
                </span>
              )}
            </div>

            {salidaRecortada && (
              <div className="text-xs text-amber-700 mt-1">
                Se pidieron {movimiento.cantidad_solicitada}: salieron{" "}
                {Math.abs(diferencia)} porque no había más stock.
              </div>
            )}

            {movimiento.motivo && (
              <div className="text-xs text-slate-500 mt-1 break-words">
                {movimiento.motivo}
              </div>
            )}
          </div>
        </div>

        <div className="text-xs text-slate-500 whitespace-nowrap">
          {formatearFecha(movimiento.fecha)}
        </div>
      </div>
    </div>
  );
}

/* ─────────── aviso de error reintentable ─────────── */

function AvisoError({
  mensaje,
  alReintentar,
}: {
  mensaje: string;
  alReintentar: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3"
    >
      <CircleAlert className="w-5 h-5 shrink-0" aria-hidden="true" />
      <span className="text-sm font-medium flex-1">{mensaje}</span>
      <button
        type="button"
        onClick={alReintentar}
        className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
      >
        Reintentar
      </button>
    </div>
  );
}

/* ─────────── pantalla ─────────── */

export default function PaginaStock() {
  const toast = useToast();
  const { usuario, hotel } = useSesion();

  // Alta, edición, borrado y ajuste son de dueño (POST y PUT contestan 403 a un
  // empleado). Mientras la sesión carga se muestra la vista de sólo lectura.
  const esDueño = usuario?.rol === "dueño";

  const [productos, setProductos] = useState<Producto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [logs, setLogs] = useState<MovimientoGlobal[]>([]);
  const [cargandoLogs, setCargandoLogs] = useState(true);
  const [errorLogs, setErrorLogs] = useState<string | null>(null);

  const [busqueda, setBusqueda] = useState(FILTROS_POR_DEFECTO.busqueda);
  const busquedaDemorada = useValorDemorado(busqueda, 300);
  const [filtroCategoria, setFiltroCategoria] = useState<FiltroCategoria>(
    FILTROS_POR_DEFECTO.categoria,
  );
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstado>(
    FILTROS_POR_DEFECTO.estado,
  );
  const [ordenarPor, setOrdenarPor] = useState<Orden>(FILTROS_POR_DEFECTO.orden);

  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [form, setForm] = useState<FormProducto>(FORM_VACIO);
  const [guardando, setGuardando] = useState(false);
  const [ajustandoId, setAjustandoId] = useState<string | null>(null);

  const [productoABorrar, setProductoABorrar] = useState<Producto | null>(null);

  const [productoHistorial, setProductoHistorial] = useState<Producto | null>(null);
  const [historial, setHistorial] = useState<MovimientoProducto[]>([]);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);
  const [errorHistorial, setErrorHistorial] = useState<string | null>(null);

  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  /* ── fechas ── */

  // La zona del hotel; hasta que responde la sesión, la del dispositivo (que es
  // lo único que usaba el original).
  const zona = hotel?.zonaHoraria ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  const formatoFecha = useMemo(
    () =>
      new Intl.DateTimeFormat("es-AR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: zona,
      }),
    [zona],
  );

  const formatearFecha = useCallback(
    (iso: string | null) => {
      if (!iso) return "N/A";
      const fecha = new Date(iso);
      return Number.isNaN(fecha.getTime()) ? "N/A" : formatoFecha.format(fecha);
    },
    [formatoFecha],
  );

  /* ── cargas ── */

  const cargarProductos = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await api.get<Producto[]>("/api/stock");
      if (!montado.current) return;
      setProductos(datos);
    } catch (e) {
      if (!montado.current) return;
      setProductos([]);
      setError(mensajeDeError(e, "No se pudo cargar el stock"));
    } finally {
      if (montado.current) setCargando(false);
    }
  }, []);

  const cargarLogs = useCallback(async () => {
    setCargandoLogs(true);
    setErrorLogs(null);
    try {
      // Sin "/todos": ese segmento del original existía sólo por el ruteo de
      // FastAPI.
      const datos = await api.get<MovimientoGlobal[]>("/api/stock/historial", {
        limite: LIMITE_MOVIMIENTOS,
      });
      if (!montado.current) return;
      setLogs(datos);
    } catch (e) {
      if (!montado.current) return;
      setLogs([]);
      // El original se comía este error en silencio y dejaba el feed vacío, que
      // se lee como "no hubo movimientos".
      setErrorLogs(mensajeDeError(e, "No se pudieron cargar los movimientos"));
    } finally {
      if (montado.current) setCargandoLogs(false);
    }
  }, []);

  useEffect(() => {
    void cargarProductos();
    void cargarLogs();
  }, [cargarProductos, cargarLogs]);

  /** Toda escritura de stock refresca las dos listas, igual que el original. */
  const refrescarTodo = useCallback(async () => {
    await Promise.all([cargarProductos(), cargarLogs()]);
  }, [cargarProductos, cargarLogs]);

  /* ── derivados ── */

  const productosFiltrados = useMemo(() => {
    const texto = normalizarNombre(busquedaDemorada);

    const filtrados = productos.filter((p) => {
      const coincideTexto =
        texto === "" || p.nombre_producto.toLowerCase().includes(texto);
      const coincideCategoria =
        filtroCategoria === "todas" || p.categoria === filtroCategoria;
      return coincideTexto && coincideCategoria && pasaFiltroEstado(p, filtroEstado);
    });

    return filtrados.sort((a, b) => {
      switch (ordenarPor) {
        case "cantidad":
          return a.cantidad - b.cantidad;
        case "fecha":
          return instante(b.fecha_actualizacion) - instante(a.fecha_actualizacion);
        default:
          return a.nombre_producto.localeCompare(b.nombre_producto, "es");
      }
    });
  }, [productos, busquedaDemorada, filtroCategoria, filtroEstado, ordenarPor]);

  const hayFiltros =
    busqueda.trim() !== "" ||
    filtroCategoria !== FILTROS_POR_DEFECTO.categoria ||
    filtroEstado !== FILTROS_POR_DEFECTO.estado;

  const limpiarFiltros = () => {
    setBusqueda(FILTROS_POR_DEFECTO.busqueda);
    setFiltroCategoria(FILTROS_POR_DEFECTO.categoria);
    setFiltroEstado(FILTROS_POR_DEFECTO.estado);
    setOrdenarPor(FILTROS_POR_DEFECTO.orden);
  };

  /*
   * POST /stock pisa la cantidad del producto que ya exista con ese nombre
   * (ignorando mayúsculas y espacios). Se detecta para avisarlo antes de
   * guardar, no después.
   */
  const productoQueSePisa = useMemo(() => {
    if (editandoId !== null) return null;
    const nombre = normalizarNombre(form.nombre_producto);
    if (nombre === "") return null;
    return (
      productos.find((p) => normalizarNombre(p.nombre_producto) === nombre) ?? null
    );
  }, [productos, form.nombre_producto, editandoId]);

  /* ── formulario ── */

  const refFormulario = useRef<HTMLElement>(null);
  const refNombre = useRef<HTMLInputElement>(null);
  const refDesplazamientoSuave = useRef(false);

  // Reemplaza al window.scrollTo del original: suave cuando se abre desde la
  // barra superior, instantáneo cuando se abre con el lápiz de una fila.
  useEffect(() => {
    if (!mostrarFormulario) return;
    refFormulario.current?.scrollIntoView({
      behavior: refDesplazamientoSuave.current ? "smooth" : "auto",
      block: "start",
    });
    refNombre.current?.focus({ preventScroll: true });
  }, [mostrarFormulario, editandoId]);

  const abrirAlta = () => {
    refDesplazamientoSuave.current = true;
    setForm(FORM_VACIO);
    setEditandoId(null);
    setMostrarFormulario(true);
  };

  const abrirEdicion = (producto: Producto) => {
    refDesplazamientoSuave.current = false;
    setForm({
      nombre_producto: producto.nombre_producto,
      categoria: producto.categoria,
      cantidad: String(producto.cantidad),
      cantidad_minima: String(producto.cantidad_minima),
    });
    setEditandoId(producto.id);
    setMostrarFormulario(true);
  };

  const cerrarFormulario = () => {
    if (guardando) return;
    setForm(FORM_VACIO);
    setEditandoId(null);
    setMostrarFormulario(false);
  };

  const guardar = async () => {
    if (guardando) return;

    const nombre = form.nombre_producto.trim();
    if (nombre === "") {
      toast.error("El nombre del producto es obligatorio");
      return;
    }

    const cantidad = aEntero(form.cantidad);
    const cantidadMinima = aEntero(form.cantidad_minima);

    if (Number.isNaN(cantidad) || cantidad < 0) {
      toast.error("La cantidad tiene que ser un número entero mayor o igual a cero");
      return;
    }
    if (Number.isNaN(cantidadMinima) || cantidadMinima < 0) {
      toast.error(
        "La cantidad mínima tiene que ser un número entero mayor o igual a cero",
      );
      return;
    }

    const cuerpo = {
      nombre_producto: nombre,
      categoria: form.categoria,
      cantidad,
      cantidad_minima: cantidadMinima,
    };

    setGuardando(true);
    try {
      if (editandoId !== null) {
        /*
         * A diferencia del original, NO se manda `motivo`. Aquel mandaba
         * siempre "Edición de producto desde Control de Stock", que pisaba al
         * motivo que arma el backend ("Renombre: 'X' → 'Y' | Cantidad: 3 → 5") y
         * dejaba un historial que no decía qué había cambiado.
         */
        const r = await api.put<RespuestaProducto>(`/api/stock/${editandoId}`, cuerpo);
        toast.success(r.mensaje || "Producto actualizado correctamente");
      } else {
        // El mensaje del servidor distingue "Stock creado correctamente" de
        // "Stock actualizado correctamente" según haya pisado o no un producto
        // existente. Mostrar el suyo es la única forma de que se note.
        const r = await api.post<RespuestaProducto>("/api/stock", cuerpo);
        toast.success(r.mensaje || "Stock guardado correctamente");
      }

      setForm(FORM_VACIO);
      setEditandoId(null);
      setMostrarFormulario(false);
      await refrescarTodo();
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudo guardar el producto"));
    } finally {
      if (montado.current) setGuardando(false);
    }
  };

  /* ── ajuste rápido de cantidad ── */

  const ajustarCantidad = async (producto: Producto, ajuste: number) => {
    if (!esDueño) {
      toast.error("Solo los administradores pueden modificar el stock");
      return;
    }
    if (ajustandoId !== null) return;

    const nueva = producto.cantidad + ajuste;
    if (nueva < 0) {
      toast.error("La cantidad no puede ser negativa");
      return;
    }

    setAjustandoId(producto.id);
    try {
      // Motivo explícito: el backend, sin él, escribiría "Cantidad: 5 → 4", que
      // repite lo que ya muestran las columnas y no dice que fue a mano.
      await api.put<RespuestaProducto>(`/api/stock/${producto.id}`, {
        cantidad: nueva,
        motivo: "Ajuste manual de cantidad",
      });
      toast.success("Cantidad actualizada correctamente");
      await refrescarTodo();
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudo actualizar la cantidad"));
    } finally {
      if (montado.current) setAjustandoId(null);
    }
  };

  /* ── baja ── */

  const darDeBaja = async () => {
    if (!productoABorrar) return;
    // Se deja propagar el error: ConfirmModal lo muestra adentro del diálogo y
    // no lo cierra, así que se puede reintentar sin volver a buscar la fila.
    const r = await api.delete<{ mensaje: string }>(`/api/stock/${productoABorrar.id}`);
    toast.success(r.mensaje || "Producto eliminado correctamente");
    await refrescarTodo();
  };

  /* ── historial de un producto ── */

  const abrirHistorial = async (producto: Producto) => {
    // El modal se abre YA, con su esqueleto. El original llamaba a
    // setMostrarHistorial(true) después del await, así que ante una respuesta
    // lenta no pasaba nada visible al hacer click.
    setProductoHistorial(producto);
    setHistorial([]);
    setErrorHistorial(null);
    setCargandoHistorial(true);
    try {
      const datos = await api.get<MovimientoProducto[]>(
        `/api/stock/${producto.id}/historial`,
        { limite: LIMITE_MOVIMIENTOS },
      );
      if (!montado.current) return;
      setHistorial(datos);
    } catch (e) {
      if (!montado.current) return;
      setErrorHistorial(mensajeDeError(e, "No se pudo cargar el historial"));
    } finally {
      if (montado.current) setCargandoHistorial(false);
    }
  };

  const cerrarHistorial = () => {
    setProductoHistorial(null);
    setHistorial([]);
    setErrorHistorial(null);
  };

  /* ── render ── */

  const tituloVacio =
    productos.length === 0
      ? "Todavía no hay productos cargados"
      : "No se encontraron productos";

  let accionVacio: { etiqueta: string; alHacerClick: () => void } | undefined;
  if (hayFiltros && productos.length > 0) {
    accionVacio = { etiqueta: "Limpiar filtros", alHacerClick: limpiarFiltros };
  } else if (productos.length === 0 && esDueño) {
    accionVacio = { etiqueta: "Agregar producto", alHacerClick: abrirAlta };
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <AccionesTopbar>
        <button
          type="button"
          onClick={() => void cargarProductos()}
          disabled={cargando}
          className="flex items-center gap-2 px-3 py-2 bg-surface-container-high hover:bg-surface-container-highest text-on-surface rounded-xl font-semibold text-sm transition-colors border border-outline-variant disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            refresh
          </span>
          Actualizar
        </button>
        {esDueño && (
          <button
            type="button"
            onClick={abrirAlta}
            className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
            Agregar Producto
          </button>
        )}
      </AccionesTopbar>

      {/* Filtros */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
          <div className="relative">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Buscar producto..."
              aria-label="Buscar producto por nombre"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value as FiltroCategoria)}
            aria-label="Filtrar por categoría"
            className="px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="todas">Todas las categorías</option>
            <option value="bebidas">Bebidas</option>
            <option value="comidas">Comidas</option>
          </select>

          <select
            value={filtroEstado}
            onChange={(e) => setFiltroEstado(e.target.value as FiltroEstado)}
            aria-label="Filtrar por estado de stock"
            className="px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="todos">Todos los estados</option>
            <option value="bajo">Stock bajo</option>
            <option value="agotado">Agotados</option>
          </select>

          <select
            value={ordenarPor}
            onChange={(e) => setOrdenarPor(e.target.value as Orden)}
            aria-label="Ordenar productos"
            className="px-4 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="nombre">Ordenar por nombre</option>
            <option value="cantidad">Ordenar por cantidad</option>
            <option value="fecha">Ordenar por fecha</option>
          </select>

          <button
            type="button"
            onClick={limpiarFiltros}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors"
          >
            Limpiar filtros
          </button>
        </div>
      </section>

      {/* Alta / edición — solo dueño */}
      {esDueño && mostrarFormulario && (
        <section
          ref={refFormulario}
          className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200 scroll-mt-24"
        >
          <h2 className="text-xl font-bold text-slate-800 mb-4">
            {editandoId ? "Editar Stock" : "Agregar Producto al Stock"}
          </h2>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="stock-nombre"
                className="block text-sm font-medium text-slate-700 mb-2"
              >
                Nombre del Producto *
              </label>
              <input
                id="stock-nombre"
                ref={refNombre}
                type="text"
                value={form.nombre_producto}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, nombre_producto: e.target.value }))
                }
                list="productos-sugeridos"
                placeholder="Ej: Coca Cola 350ml"
                className={CLASE_CAMPO}
              />
              <datalist id="productos-sugeridos">
                {PRODUCTOS_SUGERIDOS.map((producto) => (
                  <option key={producto} value={producto} />
                ))}
              </datalist>
            </div>

            {productoQueSePisa && (
              <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                Ya existe <strong>{productoQueSePisa.nombre_producto}</strong> con{" "}
                {productoQueSePisa.cantidad}{" "}
                {productoQueSePisa.cantidad === 1 ? "unidad" : "unidades"}. Al guardar
                se <strong>reemplaza</strong> la cantidad por la que cargues acá, no se
                suma.
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="stock-categoria"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Categoría *
                </label>
                <select
                  id="stock-categoria"
                  value={form.categoria}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      categoria: e.target.value as CategoriaStock,
                    }))
                  }
                  className={CLASE_CAMPO}
                >
                  <option value="bebidas">Bebidas</option>
                  <option value="comidas">Comidas</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="stock-cantidad"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Cantidad Actual *
                </label>
                <input
                  id="stock-cantidad"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={form.cantidad}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, cantidad: e.target.value }))
                  }
                  className={CLASE_CAMPO}
                />
              </div>

              <div>
                <label
                  htmlFor="stock-minima"
                  className="block text-sm font-medium text-slate-700 mb-2"
                >
                  Cantidad Mínima (Alerta)
                </label>
                <input
                  id="stock-minima"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={form.cantidad_minima}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, cantidad_minima: e.target.value }))
                  }
                  placeholder="Alerta cuando baje a este nivel"
                  className={CLASE_CAMPO}
                />
              </div>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => void guardar()}
                disabled={guardando}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2 rounded-lg font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                {guardando ? "Guardando..." : editandoId ? "Actualizar" : "Guardar"}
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
        </section>
      )}

      {/* Lista de stock */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        {cargando ? (
          <SkeletonTable filas={6} columnas={7} />
        ) : error ? (
          <AvisoError mensaje={error} alReintentar={() => void cargarProductos()} />
        ) : productosFiltrados.length === 0 ? (
          <EstadoVacio
            icono={Package}
            titulo={tituloVacio}
            descripcion={
              productos.length === 0
                ? "Cargá las bebidas y comidas del hotel para llevar el control de inventario."
                : "Ningún producto coincide con los filtros aplicados."
            }
            accion={accionVacio}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-3 px-4 font-semibold text-slate-700">
                    Producto
                  </th>
                  <th className="text-left py-3 px-4 font-semibold text-slate-700">
                    Categoría
                  </th>
                  <th className="text-center py-3 px-4 font-semibold text-slate-700">
                    Cantidad
                  </th>
                  <th className="text-center py-3 px-4 font-semibold text-slate-700">
                    Mínima
                  </th>
                  <th className="text-center py-3 px-4 font-semibold text-slate-700">
                    Estado
                  </th>
                  <th className="text-left py-3 px-4 font-semibold text-slate-700">
                    Última Actualización
                  </th>
                  <th className="text-center py-3 px-4 font-semibold text-slate-700">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {productosFiltrados.map((producto) => {
                  const estado = estadoDe(producto.cantidad, producto.cantidad_minima);
                  const ocupado = ajustandoId === producto.id;

                  return (
                    <tr
                      key={producto.id}
                      className="border-b border-slate-100 hover:bg-slate-50"
                    >
                      <td className="py-4 px-4">
                        <div className="font-medium text-slate-800">
                          {producto.nombre_producto}
                        </div>
                      </td>

                      <td className="py-4 px-4">
                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
                          {producto.categoria}
                        </span>
                      </td>

                      <td className="py-4 px-4">
                        <div className="flex items-center justify-center gap-2">
                          {esDueño ? (
                            <button
                              type="button"
                              onClick={() => void ajustarCantidad(producto, -1)}
                              disabled={ocupado || producto.cantidad <= 0}
                              className="p-1 text-red-600 hover:bg-red-50 rounded transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                              title={`Restar 1 a ${producto.nombre_producto}`}
                              aria-label={`Restar 1 a ${producto.nombre_producto}`}
                            >
                              <Minus className="w-4 h-4" aria-hidden="true" />
                            </button>
                          ) : (
                            <div className="w-6" />
                          )}

                          <span className="font-bold text-lg text-slate-800 min-w-[3rem] text-center">
                            {producto.cantidad}
                          </span>

                          {esDueño ? (
                            <button
                              type="button"
                              onClick={() => void ajustarCantidad(producto, 1)}
                              disabled={ocupado}
                              className="p-1 text-green-600 hover:bg-green-50 rounded transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
                              title={`Sumar 1 a ${producto.nombre_producto}`}
                              aria-label={`Sumar 1 a ${producto.nombre_producto}`}
                            >
                              <Plus className="w-4 h-4" aria-hidden="true" />
                            </button>
                          ) : (
                            <div className="w-6" />
                          )}
                        </div>
                      </td>

                      <td className="py-4 px-4 text-center text-slate-600">
                        {producto.cantidad_minima || "-"}
                      </td>

                      <td className="py-4 px-4 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border ${estado.clases}`}
                        >
                          <estado.Icono className="w-3 h-3" aria-hidden="true" />
                          {estado.texto}
                        </span>
                      </td>

                      <td className="py-4 px-4 text-sm text-slate-500 whitespace-nowrap">
                        {formatearFecha(producto.fecha_actualizacion)}
                      </td>

                      <td className="py-4 px-4">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => void abrirHistorial(producto)}
                            className="p-2 text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
                            title={`Ver historial de ${producto.nombre_producto}`}
                            aria-label={`Ver historial de ${producto.nombre_producto}`}
                          >
                            <History className="w-4 h-4" aria-hidden="true" />
                          </button>

                          {esDueño && (
                            <>
                              <button
                                type="button"
                                onClick={() => abrirEdicion(producto)}
                                className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                title={`Editar ${producto.nombre_producto}`}
                                aria-label={`Editar ${producto.nombre_producto}`}
                              >
                                <Edit3 className="w-4 h-4" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setProductoABorrar(producto)}
                                className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                title={`Eliminar ${producto.nombre_producto}`}
                                aria-label={`Eliminar ${producto.nombre_producto}`}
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
      </section>

      {/* Logs de movimientos */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="bg-purple-600 p-2 rounded-lg">
              <History className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-800">Logs de Movimientos</h2>
              <p className="text-sm text-slate-600">
                Últimos {LIMITE_MOVIMIENTOS} movimientos de stock de todo el hotel
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void cargarLogs()}
            disabled={cargandoLogs}
            className="shrink-0 bg-slate-100 hover:bg-slate-200 text-slate-700 px-4 py-2 rounded-lg font-medium transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            <RefreshCw
              className={`w-4 h-4 ${cargandoLogs ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Actualizar
          </button>
        </div>

        {cargandoLogs ? (
          <SkeletonTable filas={4} columnas={3} />
        ) : errorLogs ? (
          <AvisoError mensaje={errorLogs} alReintentar={() => void cargarLogs()} />
        ) : logs.length === 0 ? (
          <EstadoVacio
            icono={History}
            titulo="No hay movimientos registrados"
            descripcion="Acá van a aparecer las ventas descontadas por pedidos, las entradas y los ajustes manuales."
          />
        ) : (
          <div className="space-y-3 max-h-[600px] overflow-y-auto">
            {logs.map((mov) => (
              <TarjetaMovimiento
                key={mov.id}
                movimiento={mov}
                variante="global"
                nombreProducto={mov.nombre_producto}
                categoria={mov.categoria}
                formatearFecha={formatearFecha}
              />
            ))}
          </div>
        )}
      </section>

      {/* Historial de un producto */}
      <Modal
        abierto={productoHistorial !== null}
        alCerrar={cerrarHistorial}
        titulo="Historial de Movimientos"
        tamaño="xl"
      >
        <p className="text-slate-600 -mt-2 mb-4">
          {productoHistorial?.nombre_producto}
        </p>

        {cargandoHistorial ? (
          <SkeletonTable filas={4} columnas={3} />
        ) : errorHistorial ? (
          <AvisoError
            mensaje={errorHistorial}
            alReintentar={() => {
              if (productoHistorial) void abrirHistorial(productoHistorial);
            }}
          />
        ) : historial.length === 0 ? (
          <EstadoVacio
            icono={History}
            titulo="No hay movimientos registrados"
            descripcion="Este producto todavía no registró entradas, ventas ni ajustes."
          />
        ) : (
          <div className="space-y-3">
            {historial.map((mov) => (
              <TarjetaMovimiento
                key={mov.id}
                movimiento={mov}
                variante="producto"
                formatearFecha={formatearFecha}
              />
            ))}
            {historial.length === LIMITE_MOVIMIENTOS && (
              <p className="text-xs text-slate-500 text-center pt-2">
                Se muestran los {LIMITE_MOVIMIENTOS} movimientos más recientes.
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* Baja de producto */}
      <ConfirmModal
        abierto={productoABorrar !== null}
        alCerrar={() => setProductoABorrar(null)}
        alConfirmar={darDeBaja}
        titulo="Eliminar Producto del Stock"
        mensaje={
          <>
            ¿Eliminar <strong>{productoABorrar?.nombre_producto}</strong> del stock?
            Deja de aparecer en el catálogo y en los pedidos, pero su historial de
            movimientos se conserva. Para recuperarlo, volvé a darlo de alta con el
            mismo nombre.
          </>
        }
        textoConfirmar="Eliminar"
        textoCancelar="Cancelar"
        tipo="peligro"
      />
    </div>
  );
}

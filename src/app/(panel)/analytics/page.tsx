"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BarChart3,
  BedDouble,
  Calendar,
  CalendarX,
  CircleAlert,
  Eye,
  Home,
  PieChart as IconoTorta,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Skeleton, SkeletonStats } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { hoyEn } from "@/lib/fechas";
import { formatearMoneda } from "@/lib/moneda";

/*
 * Tablero de analítica del dueño. Port de src/DashboardAnalytics.jsx.
 *
 * ─────────── QUÉ CONSUME CADA BLOQUE ───────────
 *
 *   Tarjetas KPI (4)          GET /api/analytics/dashboard
 *                             Mes calendario EN CURSO, del día 1 al final de
 *                             hoy en la zona del hotel. No acepta rango.
 *
 *   Gráfico 1, líneas         GET /api/analytics/ingresos-por-dia?dias=N
 *   "Ingresos Diarios"        N = 7 | 15 | 30 | 60 (el <select> de la card).
 *                             Devuelve EXACTAMENTE N puntos, en orden y con los
 *                             días sin movimiento en cero: se dibuja crudo.
 *
 *   Gráfico 2, torta          GET /api/analytics/formas-pago
 *   "Formas de Pago"          Mismo mes que las tarjetas (mismo helper del
 *                             backend, así que los dos números cierran).
 *
 *   Gráfico 3, barras         GET /api/ocupacion-estadisticas
 *   "Ocupación por            ?fecha_inicio=hoy-29&fecha_fin=hoy
 *    Habitación"              OJO: cuelga de la raíz, no de /analytics. Es el
 *   + tabla de detalle        único endpoint que PRORRATEA la plata entre las
 *                             noches en vez de imputarla al check-in. Su
 *                             respuesta viene anidada por tipo de habitación y
 *                             se aplana acá (filasOcupacion), igual que en el
 *                             original: el mismo array alimenta el gráfico y la
 *                             tabla.
 *
 *   Tabla "Detalle Diario"    GET /api/analytics/detalle-diario
 *                             ?fecha_inicio=…&fecha_fin=…  (fecha_fin INCLUIDA)
 *
 *   Botón "Exportar"          GET /api/analytics/reporte-mensual?mes=&anio=
 *                             En el sistema viejo esta ruta NO EXISTÍA: el botón
 *                             devolvía 404 y moría en un console.error, así que
 *                             nunca funcionó. Ahora existe y devuelve los mismos
 *                             campos que el dashboard para el mes que se pida.
 *
 *   Números de habitación     GET /api/habitaciones
 *   de la tabla diaria        `habitaciones_ids` del detalle diario son UUID
 *                             (antes eran ids numéricos), y una columna con
 *                             UUID no le dice nada a nadie. Con este mapa se
 *                             muestran los NÚMEROS de habitación. Si el pedido
 *                             falla, la columna degrada a la cantidad sola.
 *
 * ─────────── DIFERENCIAS DELIBERADAS CON EL ORIGINAL ───────────
 *
 *   - EL BOTÓN EXPORTAR FUNCIONA, y si falla lo dice. Manda `anio` sin eñe (el
 *     original mandaba `año` URL-encodeado), escapa las celdas del CSV y libera
 *     el object URL. El escape ya no es cosmético: con moneda en dólares
 *     formatearMoneda() mete una coma de miles y sin comillas partía la fila.
 *
 *   - LAS FECHAS SALEN DE LA ZONA DEL HOTEL. El original mezclaba dos criterios:
 *     toISOString() (UTC) para /ocupacion-estadisticas —que después de las 21 h
 *     argentinas se iba al día siguiente— y la hora del dispositivo para el
 *     detalle diario. Acá todo sale de hoyEn(hotel.zonaHoraria).
 *
 *   - EL EJE X NO SE CORRE UN DÍA. formatearFecha() hacía new Date("2026-09-03"),
 *     que JS parsea como medianoche UTC y en Argentina muestra el 02/09. Las
 *     fechas "YYYY-MM-DD" se formatean acá sin construir un Date con parseo UTC,
 *     así que el gráfico y la tabla muestran siempre el mismo día.
 *
 *   - UN SOLO FORMATO DE MONEDA. El original convivía con formatARS en unos
 *     lugares y `$${value.toLocaleString()}` en otros. Todo pasa por
 *     formatearMoneda() con la moneda del hotel, que ya no es siempre ARS.
 *
 *   - ERRORES POR BLOQUE, CON EL MENSAJE REAL. El original tiraba las tres
 *     primeras llamadas en serie dentro del mismo try: si fallaba la primera las
 *     otras ni salían y toda la pantalla se reemplazaba por un cartel. Acá cada
 *     bloque carga por su cuenta, muestra el mensaje que devolvió la API y tiene
 *     su propio "Reintentar".
 *
 *   - "ACTUALIZAR" ACTUALIZA TODO. En el original refrescaba 3 de los 5 pedidos:
 *     la serie de ingresos y el detalle diario quedaban viejos.
 *
 *   - "DATOS ACTUALIZADOS" ES LA HORA DE LA ÚLTIMA CARGA, no la del último
 *     render como antes (bastaba abrir un tooltip para que se "actualizara").
 *
 * Lo que NO se toca, aunque se vea raro: el gráfico de barras sigue mezclando
 * pesos y porcentaje en dos ejes Y, y las tarjetas siguen midiendo el mes en
 * curso mientras el gráfico de barras mide los últimos 30 días. Son las
 * lecturas que el dueño ya tiene incorporadas.
 */

/* ─────────── CONTRATOS DE LA API (ver los route.ts citados arriba) ─────────── */

type ResumenAnalytics = {
  periodo: string;
  anio: number;
  mes: number;
  dias: number;
  total_reservas: number;
  total_pedidos: number;
  total_gastos_count: number;
  ingresos_reservas: number;
  ingresos_pedidos: number;
  total_ingresos: number;
  total_gastos_monto: number;
  beneficio_neto: number;
  tasa_ocupacion: number;
  /** No son las libres: es el total de habitaciones. El nombre viene del original. */
  habitaciones_disponibles: number;
  total_habitaciones: number;
};

type PuntoIngresos = {
  fecha: string;
  reservas: number;
  pedidos: number;
  total: number;
};

type FormaPagoApi = {
  forma_pago: string;
  cantidad: number;
  monto: number;
  reservas_cantidad: number;
  reservas_monto: number;
  pedidos_cantidad: number;
  pedidos_monto: number;
};

type HabitacionOcupacion = {
  numero: number;
  capacidad: number;
  precio: number | null;
  dias_ocupados: number;
  dias_disponibles: number;
  tasa_ocupacion: number;
  total_reservas: number;
  ingresos: number;
};

type OcupacionEstadisticas = {
  periodo: { inicio: string; fin: string; dias: number };
  resumen: {
    total_habitaciones: number;
    habitaciones_ocupadas: number;
    habitaciones_libres: number;
    tasa_ocupacion: number;
    tasa_ocupacion_ponderada: number;
  };
  por_tipo: Record<
    string,
    {
      total_habitaciones: number;
      capacidad_total: number;
      habitaciones: HabitacionOcupacion[];
    }
  >;
  reservas_activas: number;
};

type MontoPorForma = { forma_pago: string; monto: number };

type DiaDetalle = {
  fecha: string;
  reservas: {
    monto_total: number;
    cantidad: number;
    /** Mentira heredada: son las habitaciones que hacen CHECK-IN ese día. */
    habitaciones_ocupadas: number;
    habitaciones_con_checkin: number;
    /** UUID, no números de habitación. */
    habitaciones_ids: string[];
    formas_pago: MontoPorForma[];
  };
  pedidos: {
    monto_total: number;
    cantidad: number;
    formas_pago: MontoPorForma[];
  };
  total_dia: number;
};

type DetalleDiario = {
  fecha_inicio: string;
  fecha_fin: string;
  dias: DiaDetalle[];
  resumen: {
    /** Acá son CANTIDADES, no plata (en /api/resumen-dia el mismo nombre es plata). */
    total_reservas: number;
    total_pedidos: number;
    total_ingresos_reservas: number;
    total_ingresos_pedidos: number;
    total_ingresos: number;
  };
};

type HabitacionListada = { id: string; numero: number };

/**
 * Props que recharts le pasa a la etiqueta de cada porción de la torta.
 *
 * Se declara sólo lo que se usa: el tipo completo (PieLabelRenderProps) mezcla
 * los atributos SVG del texto con los campos del dato, que del lado de recharts
 * son `any` porque dependen de lo que uno le haya pasado en `data`.
 */
type EtiquetaTorta = {
  percent?: number;
  payload?: { forma_pago?: string };
};

/** Fila del gráfico de barras y de la tabla de ocupación, ya aplanada. */
type FilaOcupacion = {
  /** `${tipo}-${numero}`: en el original la key era sólo el número y dos
   *  habitaciones de distinto tipo con el mismo número duplicaban keys. */
  clave: string;
  habitacion: number;
  tipo: string;
  capacidad: number;
  precio: number;
  dias_ocupados: number;
  dias_disponibles: number;
  tasa_ocupacion: number;
  total_reservas: number;
  ingresos: number;
};

/* ─────────── CONSTANTES ─────────── */

/** Paleta de la torta, en el mismo orden que el original. */
const COLORES = [
  "#8B5CF6",
  "#10B981",
  "#F59E0B",
  "#EF4444",
  "#3B82F6",
  "#8B5A2C",
  "#EC4899",
  "#6B7280",
  "#84CC16",
  "#F97316",
] as const;

const PERIODOS_INGRESOS = [7, 15, 30, 60] as const;

/** Ventana del gráfico de ocupación. El título de la card dice lo mismo. */
const DIAS_OCUPACION = 30;

const ALTO_GRAFICO = 300;
const ALTO_GRAFICO_OCUPACION = 400;

type TipoFiltro = "dia" | "semana" | "mes";

const ETIQUETA_FILTRO: Record<TipoFiltro, string> = {
  dia: "Hoy",
  semana: "7 días",
  mes: "Mes",
};

/* ─────────── HELPERS ─────────── */

function conCero(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Aritmética de calendario sobre "YYYY-MM-DD".
 *
 * Usa UTC a propósito y sin riesgo: el string entra y sale como calendario puro,
 * nunca se lo interpreta como un instante, así que no hay huso que pueda correr
 * el día. Es la diferencia con el toISOString() del original, que sí convertía
 * un instante real a UTC.
 */
function sumarDias(ymd: string, dias: number): string {
  const [año, mes, dia] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(año, mes - 1, dia + dias));
  return `${t.getUTCFullYear()}-${conCero(t.getUTCMonth() + 1)}-${conCero(t.getUTCDate())}`;
}

function primerDiaDelMes(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`;
}

/** "2026-09-03" → "03/09". Sin construir Date: el eje no puede correrse un día. */
function fechaCorta(ymd: string): string {
  const partes = ymd.split("-");
  return partes.length === 3 ? `${partes[2]}/${partes[1]}` : ymd;
}

/** "2026-09-03" → "jue, 03/09/2026". El Date se arma con partes locales. */
function fechaConDiaDeSemana(ymd: string): string {
  const [año, mes, dia] = ymd.split("-").map(Number);
  if (!año || !mes || !dia) return ymd;

  return new Date(año, mes - 1, dia).toLocaleDateString("es-AR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Los valores de recharts llegan como número, string o array. */
function aNumero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/** Escapa una celda de CSV. El original unía con comas sin comillas. */
function celdaCsv(valor: string | number): string {
  const texto = String(valor);
  return /[",;\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

function colorPorTasa(tasa: number): string {
  if (tasa >= 80) return "bg-green-500";
  return tasa >= 50 ? "bg-yellow-500" : "bg-red-500";
}

function rendimientoPorTasa(tasa: number): { etiqueta: string; clases: string } {
  if (tasa >= 80) return { etiqueta: "Excelente", clases: "bg-green-100 text-green-800" };
  if (tasa >= 50) return { etiqueta: "Bueno", clases: "bg-yellow-100 text-yellow-800" };
  return { etiqueta: "Bajo", clases: "bg-red-100 text-red-800" };
}

/* ─────────── ESTADO DE UN PEDIDO ─────────── */

type Recurso<T> = {
  datos: T | null;
  cargando: boolean;
  error: string | null;
};

/**
 * Un pedido a la API con sus tres estados y protección contra respuestas que
 * llegan tarde: cambiar el período de 60 a 7 días dos veces seguidas podía
 * dejar en pantalla la serie del pedido viejo, que en el original no se
 * descartaba nunca.
 */
function useRecurso<T>() {
  const [estado, setEstado] = useState<Recurso<T>>({
    datos: null,
    cargando: true,
    error: null,
  });
  const ultimoPedido = useRef(0);

  const cargar = useCallback(
    async (pedir: () => Promise<T>, mensajePorDefecto: string) => {
      const numero = ++ultimoPedido.current;
      setEstado((previo) => ({ ...previo, cargando: true, error: null }));

      try {
        const datos = await pedir();
        if (ultimoPedido.current !== numero) return;
        setEstado({ datos, cargando: false, error: null });
      } catch (e) {
        if (ultimoPedido.current !== numero) return;
        setEstado({
          datos: null,
          cargando: false,
          error: mensajeDeError(e, mensajePorDefecto),
        });
      }
    },
    [],
  );

  return { estado, cargar };
}

/* ─────────── PIEZAS DE PRESENTACIÓN ─────────── */

function Tarjeta({
  titulo,
  icono,
  acciones,
  cuerpoSinRelleno = false,
  children,
}: {
  titulo: string;
  icono?: ReactNode;
  acciones?: ReactNode;
  cuerpoSinRelleno?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-6 lg:flex-row lg:items-center lg:justify-between">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-slate-800">
          {icono}
          {titulo}
        </h3>
        {acciones}
      </div>
      <div className={cuerpoSinRelleno ? "" : "p-6"}>{children}</div>
    </div>
  );
}

function BloqueError({
  mensaje,
  alReintentar,
}: {
  mensaje: string;
  alReintentar: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 sm:flex-row sm:items-center"
    >
      <CircleAlert className="w-5 h-5 shrink-0 text-red-600" aria-hidden="true" />
      <span className="flex-1 text-sm font-medium text-red-800">{mensaje}</span>
      <button
        type="button"
        onClick={alReintentar}
        className="self-start rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 sm:self-auto"
      >
        Reintentar
      </button>
    </div>
  );
}

/* ─────────── PANTALLA ─────────── */

export default function PaginaAnalytics() {
  const router = useRouter();
  const toast = useToast();
  const { hotel } = useSesion();

  const zonaHoraria = hotel?.zonaHoraria ?? null;
  const moneda = hotel?.moneda ?? "ARS";

  // "Hoy" es el del hotel, no el del dispositivo, y empieza en null para que el
  // HTML del servidor y el del navegador coincidan.
  const [hoy, setHoy] = useState<string | null>(null);

  const [periodoIngresos, setPeriodoIngresos] = useState<number>(30);
  const [fechaInicio, setFechaInicio] = useState("");
  const [fechaFin, setFechaFin] = useState("");
  const [exportando, setExportando] = useState(false);
  const [actualizadoEn, setActualizadoEn] = useState<Date | null>(null);
  const [numerosDeHabitacion, setNumerosDeHabitacion] = useState<
    ReadonlyMap<string, number>
  >(new Map());

  const { estado: estadoResumen, cargar: pedirResumen } = useRecurso<ResumenAnalytics>();
  const { estado: estadoIngresos, cargar: pedirIngresos } = useRecurso<PuntoIngresos[]>();
  const { estado: estadoFormas, cargar: pedirFormas } = useRecurso<FormaPagoApi[]>();
  const { estado: estadoOcupacion, cargar: pedirOcupacion } =
    useRecurso<OcupacionEstadisticas>();
  const { estado: estadoDetalle, cargar: pedirDetalle } = useRecurso<DetalleDiario>();

  /* ── carga ── */

  const cargarResumen = useCallback(() => {
    void pedirResumen(
      () => api.get<ResumenAnalytics>("/api/analytics/dashboard"),
      "No se pudo cargar el resumen del mes",
    );
  }, [pedirResumen]);

  const cargarFormas = useCallback(() => {
    void pedirFormas(
      () => api.get<FormaPagoApi[]>("/api/analytics/formas-pago"),
      "No se pudieron cargar las formas de pago",
    );
  }, [pedirFormas]);

  const cargarIngresos = useCallback(() => {
    void pedirIngresos(
      () =>
        api.get<PuntoIngresos[]>("/api/analytics/ingresos-por-dia", {
          dias: periodoIngresos,
        }),
      "No se pudieron cargar los ingresos diarios",
    );
  }, [pedirIngresos, periodoIngresos]);

  const cargarOcupacion = useCallback(() => {
    if (!hoy) return;

    // hoy-29 .. hoy son 30 días exactos: el backend ahora INCLUYE fecha_fin (el
    // viejo la dejaba afuera y por eso el original pedía hoy-30).
    void pedirOcupacion(
      () =>
        api.get<OcupacionEstadisticas>("/api/ocupacion-estadisticas", {
          fecha_inicio: sumarDias(hoy, -(DIAS_OCUPACION - 1)),
          fecha_fin: hoy,
        }),
      "No se pudo cargar la ocupación por habitación",
    );
  }, [hoy, pedirOcupacion]);

  const cargarDetalle = useCallback(() => {
    if (!fechaInicio || !fechaFin) return;

    void pedirDetalle(
      () =>
        api.get<DetalleDiario>("/api/analytics/detalle-diario", {
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin,
        }),
      "No se pudo cargar el detalle diario",
    );
  }, [fechaInicio, fechaFin, pedirDetalle]);

  // Sin estado de error visible: es un dato accesorio (traduce UUID a números de
  // habitación) y la tabla sabe funcionar sin él.
  const cargarHabitaciones = useCallback(() => {
    void api
      .get<HabitacionListada[]>("/api/habitaciones")
      .then((filas) =>
        // La tupla va anotada o TS infiere (string | number)[][] y no entra al Map.
        setNumerosDeHabitacion(
          new Map(filas.map((h): [string, number] => [h.id, h.numero])),
        ),
      )
      .catch(() => setNumerosDeHabitacion(new Map()));
  }, []);

  useEffect(() => {
    if (zonaHoraria && hoy === null) setHoy(hoyEn(zonaHoraria));
  }, [zonaHoraria, hoy]);

  // Default del detalle diario: del 1 del mes a hoy, igual que el original.
  useEffect(() => {
    if (!hoy || fechaInicio) return;
    setFechaInicio(primerDiaDelMes(hoy));
    setFechaFin(hoy);
  }, [hoy, fechaInicio]);

  useEffect(() => {
    cargarResumen();
    cargarFormas();
    cargarHabitaciones();
  }, [cargarResumen, cargarFormas, cargarHabitaciones]);

  useEffect(() => cargarIngresos(), [cargarIngresos]);
  useEffect(() => cargarOcupacion(), [cargarOcupacion]);
  useEffect(() => cargarDetalle(), [cargarDetalle]);

  useEffect(() => {
    if (estadoResumen.datos) setActualizadoEn(new Date());
  }, [estadoResumen.datos]);

  const actualizarTodo = useCallback(() => {
    cargarResumen();
    cargarFormas();
    cargarIngresos();
    cargarOcupacion();
    cargarDetalle();
    cargarHabitaciones();
  }, [
    cargarResumen,
    cargarFormas,
    cargarIngresos,
    cargarOcupacion,
    cargarDetalle,
    cargarHabitaciones,
  ]);

  /* ── derivados ── */

  const resumen = estadoResumen.datos;
  const puntosIngresos = estadoIngresos.datos ?? [];
  const formasPago = estadoFormas.datos ?? [];
  const detalle = estadoDetalle.datos;

  const sinIngresosEnPeriodo =
    puntosIngresos.length === 0 || puntosIngresos.every((p) => p.total === 0);

  const totalFormasPago = formasPago.reduce((suma, f) => suma + f.monto, 0);

  /*
   * Aplanado del objeto anidado por tipo. Es la única transformación real de la
   * pantalla y alimenta el gráfico de barras Y la tabla de detalle, igual que en
   * el original. Se ordena por número de habitación: el backend agrupa por tipo,
   * y sin ordenar el eje X saltaba (101, 105, 102…).
   */
  const filasOcupacion = useMemo<FilaOcupacion[]>(() => {
    const datos = estadoOcupacion.datos;
    if (!datos) return [];

    const filas: FilaOcupacion[] = [];

    for (const [tipo, grupo] of Object.entries(datos.por_tipo)) {
      for (const hab of grupo.habitaciones) {
        filas.push({
          clave: `${tipo}-${hab.numero}`,
          habitacion: hab.numero,
          tipo,
          capacidad: hab.capacidad ?? 0,
          precio: hab.precio ?? 0,
          dias_ocupados: hab.dias_ocupados ?? 0,
          dias_disponibles: hab.dias_disponibles ?? 0,
          tasa_ocupacion: hab.tasa_ocupacion ?? 0,
          total_reservas: hab.total_reservas ?? 0,
          ingresos: hab.ingresos ?? 0,
        });
      }
    }

    return filas.sort((a, b) => a.habitacion - b.habitacion);
  }, [estadoOcupacion.datos]);

  const rangosRapidos = useMemo(() => {
    if (!hoy) return null;
    return {
      dia: { inicio: hoy, fin: hoy },
      semana: { inicio: sumarDias(hoy, -6), fin: hoy },
      mes: { inicio: primerDiaDelMes(hoy), fin: hoy },
    } satisfies Record<TipoFiltro, { inicio: string; fin: string }>;
  }, [hoy]);

  /*
   * El botón marcado se DERIVA de las fechas. En el original era un estado
   * aparte, así que tocar un date picker dejaba "Mes" resaltado con un rango que
   * no era el del mes.
   */
  const filtroActivo: TipoFiltro | null = useMemo(() => {
    if (!rangosRapidos) return null;
    const tipos: TipoFiltro[] = ["dia", "semana", "mes"];
    return (
      tipos.find(
        (t) =>
          rangosRapidos[t].inicio === fechaInicio && rangosRapidos[t].fin === fechaFin,
      ) ?? null
    );
  }, [rangosRapidos, fechaInicio, fechaFin]);

  const aplicarFiltroRapido = (tipo: TipoFiltro) => {
    if (!rangosRapidos) return;
    setFechaInicio(rangosRapidos[tipo].inicio);
    setFechaFin(rangosRapidos[tipo].fin);
  };

  /** Los UUID del detalle diario, traducidos a números de habitación. */
  const numerosDe = useCallback(
    (ids: string[]): number[] =>
      ids
        .map((id) => numerosDeHabitacion.get(id))
        .filter((n): n is number => n !== undefined)
        .sort((a, b) => a - b),
    [numerosDeHabitacion],
  );

  /* ── exportación ── */

  const exportarReporte = async () => {
    // El mes que se exporta es el que muestran las tarjetas; si el resumen no
    // cargó, el mes en curso del hotel.
    const mes = resumen?.mes ?? (hoy ? Number(hoy.slice(5, 7)) : null);
    const anio = resumen?.anio ?? (hoy ? Number(hoy.slice(0, 4)) : null);

    if (!mes || !anio) {
      toast.error("Todavía no sabemos qué mes exportar: probá de nuevo en un momento");
      return;
    }

    setExportando(true);
    try {
      // `anio` sin eñe a propósito: la ruta acepta las tres grafías, pero mandar
      // el parámetro en ASCII no depende de cómo codifique la eñe el navegador.
      const reporte = await api.get<ResumenAnalytics>("/api/analytics/reporte-mensual", {
        mes,
        anio,
      });

      const filas: (string | number)[][] = [
        ["Reporte Mensual", reporte.periodo],
        [""],
        ["RESUMEN"],
        ["Total Reservas", reporte.total_reservas],
        ["Total Pedidos", reporte.total_pedidos],
        ["Ingresos Reservas", formatearMoneda(reporte.ingresos_reservas, moneda)],
        ["Ingresos Pedidos", formatearMoneda(reporte.ingresos_pedidos, moneda)],
        ["Total Gastos", formatearMoneda(reporte.total_gastos_monto, moneda)],
        ["Beneficio Neto", formatearMoneda(reporte.beneficio_neto, moneda)],
        ["Tasa Ocupación", `${reporte.tasa_ocupacion}%`],
      ];

      const csv = filas.map((fila) => fila.map(celdaCsv).join(",")).join("\r\n");

      // \uFEFF es el BOM. Sin él, Excel en es-AR abre el archivo como ANSI y
      // rompe todos los acentos. Va escapado y no como carácter literal para
      // que no quede un invisible dando vueltas en el código.
      const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `reporte_${mes}_${anio}.csv`;
      enlace.click();
      // El original nunca lo liberaba: el blob quedaba en memoria hasta recargar.
      URL.revokeObjectURL(url);

      toast.success(`Reporte de ${reporte.periodo} descargado`);
    } catch (e) {
      // El original sólo hacía console.error: el dueño clickeaba y no pasaba nada.
      toast.error(mensajeDeError(e, "No se pudo generar el reporte mensual"));
    } finally {
      setExportando(false);
    }
  };

  /* ── vista ── */

  const beneficioPositivo = (resumen?.beneficio_neto ?? 0) >= 0;

  return (
    <>
      <AccionesTopbar>
        <button
          type="button"
          onClick={actualizarTodo}
          className="flex items-center gap-2 px-3 py-2 bg-surface-container-high hover:bg-surface-container-highest text-on-surface rounded-xl font-semibold text-sm transition-colors border border-outline-variant"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            refresh
          </span>
          Actualizar
        </button>
        <button
          type="button"
          onClick={exportarReporte}
          disabled={exportando}
          className="flex items-center gap-2 px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-xl font-semibold text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            download
          </span>
          {exportando ? "Exportando…" : "Exportar"}
        </button>
      </AccionesTopbar>

      <div className="space-y-8 max-w-7xl mx-auto">
        {/* ─────────── KPIs DEL MES EN CURSO ─────────── */}

        {estadoResumen.error ? (
          <BloqueError mensaje={estadoResumen.error} alReintentar={cargarResumen} />
        ) : estadoResumen.cargando || !resumen ? (
          <SkeletonStats />
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-sm text-slate-600 font-medium">Ingresos Totales</p>
                  <p className="text-3xl font-bold text-green-600">
                    {formatearMoneda(resumen.total_ingresos, moneda)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Reservas: {formatearMoneda(resumen.ingresos_reservas, moneda)} +
                    Pedidos: {formatearMoneda(resumen.ingresos_pedidos, moneda)}
                  </p>
                </div>
                <div className="bg-green-100 p-3 rounded-xl">
                  <TrendingUp className="w-8 h-8 text-green-600" aria-hidden="true" />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-sm text-slate-600 font-medium">Beneficio Neto</p>
                  <p
                    className={`text-3xl font-bold ${
                      beneficioPositivo ? "text-green-600" : "text-red-600"
                    }`}
                  >
                    {formatearMoneda(resumen.beneficio_neto, moneda)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Ingresos: {formatearMoneda(resumen.total_ingresos, moneda)} - Gastos:{" "}
                    {formatearMoneda(resumen.total_gastos_monto, moneda)}
                  </p>
                </div>
                <div
                  className={`p-3 rounded-xl ${
                    beneficioPositivo ? "bg-green-100" : "bg-red-100"
                  }`}
                >
                  {beneficioPositivo ? (
                    <TrendingUp className="w-8 h-8 text-green-600" aria-hidden="true" />
                  ) : (
                    <TrendingDown className="w-8 h-8 text-red-600" aria-hidden="true" />
                  )}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-sm text-slate-600 font-medium">Tasa de Ocupación</p>
                  <p className="text-3xl font-bold text-blue-600">
                    {resumen.tasa_ocupacion}%
                  </p>
                  <p className="text-xs text-slate-500 mt-1">{resumen.periodo}</p>
                </div>
                <div className="bg-blue-100 p-3 rounded-xl">
                  <Home className="w-8 h-8 text-blue-600" aria-hidden="true" />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
              <div className="flex items-center justify-between">
                <div className="flex-1">
                  <p className="text-sm text-slate-600 font-medium">Total Reservas</p>
                  <p className="text-3xl font-bold text-purple-600">
                    {resumen.total_reservas}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">{resumen.periodo}</p>
                </div>
                <div className="bg-purple-100 p-3 rounded-xl">
                  <Users className="w-8 h-8 text-purple-600" aria-hidden="true" />
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ─────────── INGRESOS DIARIOS + FORMAS DE PAGO ─────────── */}

        <section className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <Tarjeta
            titulo="Ingresos Diarios"
            icono={<BarChart3 className="w-5 h-5 text-indigo-600" aria-hidden="true" />}
            acciones={
              <select
                aria-label="Período del gráfico de ingresos"
                value={periodoIngresos}
                onChange={(e) => setPeriodoIngresos(Number(e.target.value))}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {PERIODOS_INGRESOS.map((dias) => (
                  <option key={dias} value={dias}>
                    {dias} días
                  </option>
                ))}
              </select>
            }
          >
            {estadoIngresos.error ? (
              <BloqueError mensaje={estadoIngresos.error} alReintentar={cargarIngresos} />
            ) : estadoIngresos.cargando ? (
              <Skeleton className="w-full" alto={ALTO_GRAFICO} redondeo="rounded-xl" />
            ) : sinIngresosEnPeriodo ? (
              <EstadoVacio
                icono={BarChart3}
                titulo="Sin ingresos en el período"
                descripcion={`No hay reservas ni pedidos cobrados en los últimos ${periodoIngresos} días.`}
                tamaño="sm"
              />
            ) : (
              <ResponsiveContainer width="100%" height={ALTO_GRAFICO}>
                <LineChart data={puntosIngresos}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="fecha" tickFormatter={(valor: string) => fechaCorta(valor)} />
                  <YAxis
                    width={90}
                    tickFormatter={(valor: number) => formatearMoneda(valor, moneda)}
                  />
                  <Tooltip
                    formatter={(valor, nombre) => [
                      formatearMoneda(aNumero(valor), moneda),
                      nombre,
                    ]}
                    labelFormatter={(etiqueta) => fechaConDiaDeSemana(String(etiqueta))}
                  />
                  <Line
                    type="monotone"
                    dataKey="reservas"
                    stroke="#8B5CF6"
                    strokeWidth={2}
                    name="Reservas"
                  />
                  <Line
                    type="monotone"
                    dataKey="pedidos"
                    stroke="#10B981"
                    strokeWidth={2}
                    name="Pedidos"
                  />
                  <Line
                    type="monotone"
                    dataKey="total"
                    stroke="#3B82F6"
                    strokeWidth={3}
                    name="Total"
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </Tarjeta>

          <Tarjeta
            titulo="Formas de Pago"
            icono={<IconoTorta className="w-5 h-5 text-indigo-600" aria-hidden="true" />}
          >
            {estadoFormas.error ? (
              <BloqueError mensaje={estadoFormas.error} alReintentar={cargarFormas} />
            ) : estadoFormas.cargando ? (
              <Skeleton className="w-full" alto={ALTO_GRAFICO} redondeo="rounded-xl" />
            ) : formasPago.length === 0 || totalFormasPago === 0 ? (
              <EstadoVacio
                icono={IconoTorta}
                titulo="Sin cobros este mes"
                descripcion="Cuando se carguen reservas o pedidos cobrados vas a ver acá el reparto por forma de pago."
                tamaño="sm"
              />
            ) : (
              <ResponsiveContainer width="100%" height={ALTO_GRAFICO}>
                <PieChart>
                  <Pie
                    data={formasPago}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    // El porcentaje lo calcula recharts sobre la suma de la torta.
                    label={({ percent, payload }: EtiquetaTorta) =>
                      `${payload?.forma_pago ?? ""} ${((percent ?? 0) * 100).toFixed(0)}%`
                    }
                    outerRadius={80}
                    dataKey="monto"
                    // El original no lo seteaba y el tooltip mostraba el índice.
                    nameKey="forma_pago"
                  >
                    {formasPago.map((forma, indice) => (
                      <Cell
                        key={forma.forma_pago}
                        fill={COLORES[indice % COLORES.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(valor, nombre) => [
                      formatearMoneda(aNumero(valor), moneda),
                      nombre,
                    ]}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </Tarjeta>
        </section>

        {/* ─────────── OCUPACIÓN POR HABITACIÓN ─────────── */}

        <Tarjeta
          titulo={`Ocupación por Habitación (Últimos ${DIAS_OCUPACION} días)`}
          icono={<BedDouble className="w-5 h-5 text-indigo-600" aria-hidden="true" />}
        >
          {estadoOcupacion.error ? (
            <BloqueError mensaje={estadoOcupacion.error} alReintentar={cargarOcupacion} />
          ) : estadoOcupacion.cargando ? (
            <Skeleton
              className="w-full"
              alto={ALTO_GRAFICO_OCUPACION}
              redondeo="rounded-xl"
            />
          ) : filasOcupacion.length === 0 ? (
            <EstadoVacio
              icono={BedDouble}
              titulo="No hay habitaciones cargadas"
              descripcion="Sin habitaciones no se puede medir la ocupación."
              accion={{
                etiqueta: "Cargar habitaciones",
                alHacerClick: () => router.push("/agregar-habitacion"),
              }}
            />
          ) : (
            // Dos ejes Y con unidades distintas (plata a la izquierda, % a la
            // derecha). Se replica tal cual: es la lectura que el dueño ya tiene
            // incorporada. Y el tooltip discrimina por el `name` de cada serie,
            // así que renombrarlas rompe el formateo.
            <ResponsiveContainer width="100%" height={ALTO_GRAFICO_OCUPACION}>
              <BarChart
                data={filasOcupacion}
                margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  dataKey="habitacion"
                  tickFormatter={(valor: number) => `Hab. ${valor}`}
                />
                <YAxis
                  yAxisId="precio"
                  orientation="left"
                  width={90}
                  tickFormatter={(valor: number) => formatearMoneda(valor, moneda)}
                />
                <YAxis
                  yAxisId="ocupacion"
                  orientation="right"
                  tickFormatter={(valor: number) => `${valor}%`}
                />
                <Tooltip
                  formatter={(valor, nombre) =>
                    nombre === "Tasa Ocupación"
                      ? [`${aNumero(valor)}%`, nombre]
                      : [formatearMoneda(aNumero(valor), moneda), nombre]
                  }
                  labelFormatter={(etiqueta) => `Habitación ${etiqueta}`}
                />
                <Bar
                  yAxisId="precio"
                  dataKey="precio"
                  fill="#10B981"
                  name="Precio"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  yAxisId="ocupacion"
                  dataKey="tasa_ocupacion"
                  fill="#8B5CF6"
                  name="Tasa Ocupación"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Tarjeta>

        {/* ─────────── TABLA DE OCUPACIÓN (mismo array que el gráfico) ─────────── */}

        <Tarjeta
          titulo="Detalles de Ocupación por Habitación"
          icono={<Eye className="w-6 h-6 text-indigo-600" aria-hidden="true" />}
          cuerpoSinRelleno
        >
          {estadoOcupacion.error ? (
            <div className="p-6">
              <BloqueError
                mensaje={estadoOcupacion.error}
                alReintentar={cargarOcupacion}
              />
            </div>
          ) : estadoOcupacion.cargando ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" redondeo="rounded-lg" />
              ))}
            </div>
          ) : filasOcupacion.length === 0 ? (
            <EstadoVacio
              icono={BedDouble}
              titulo="Sin habitaciones para mostrar"
              descripcion="La tabla se arma con las mismas habitaciones del gráfico de arriba."
              tamaño="sm"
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
                      Tipo
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Días Ocupados
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Tasa Ocupación
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Total Reservas
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Ingresos
                    </th>
                    <th className="px-6 py-4 text-left text-sm font-medium text-slate-700">
                      Rendimiento
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filasOcupacion.map((fila) => {
                    const rendimiento = rendimientoPorTasa(fila.tasa_ocupacion);

                    return (
                      <tr
                        key={fila.clave}
                        className="hover:bg-slate-50 transition-colors duration-200"
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <Home
                              className="w-4 h-4 text-slate-500"
                              aria-hidden="true"
                            />
                            <span className="text-sm font-medium text-slate-900">
                              Habitación {fila.habitacion}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800 capitalize">
                            {fila.tipo}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm text-slate-700">
                            {fila.dias_ocupados} / {fila.dias_disponibles}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 bg-slate-200 rounded-full h-2 min-w-[60px]">
                              <div
                                className={`h-2 rounded-full ${colorPorTasa(
                                  fila.tasa_ocupacion,
                                )}`}
                                style={{
                                  width: `${Math.min(fila.tasa_ocupacion, 100)}%`,
                                }}
                              />
                            </div>
                            <span className="text-sm font-medium text-slate-700 min-w-[50px]">
                              {fila.tasa_ocupacion}%
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm text-slate-700">
                            {fila.total_reservas}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span className="text-sm font-semibold text-green-600">
                            {formatearMoneda(fila.ingresos, moneda)}
                          </span>
                        </td>
                        <td className="px-6 py-4">
                          <span
                            className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${rendimiento.clases}`}
                          >
                            {rendimiento.etiqueta}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Tarjeta>

        {/* ─────────── DETALLE DIARIO ─────────── */}

        <Tarjeta
          titulo="Detalle Diario de Reservas y Pedidos"
          icono={<Calendar className="w-6 h-6 text-indigo-600" aria-hidden="true" />}
          cuerpoSinRelleno
          acciones={
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex gap-2">
                {(Object.keys(ETIQUETA_FILTRO) as TipoFiltro[]).map((tipo) => (
                  <button
                    key={tipo}
                    type="button"
                    onClick={() => aplicarFiltroRapido(tipo)}
                    disabled={!rangosRapidos}
                    aria-pressed={filtroActivo === tipo}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 ${
                      filtroActivo === tipo
                        ? "bg-indigo-600 text-white"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {ETIQUETA_FILTRO[tipo]}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Fecha de inicio del detalle diario"
                  value={fechaInicio}
                  disabled={!hoy}
                  onChange={(e) => {
                    if (e.target.value) setFechaInicio(e.target.value);
                  }}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                />
                <span className="text-slate-500">a</span>
                <input
                  type="date"
                  aria-label="Fecha de fin del detalle diario"
                  value={fechaFin}
                  disabled={!hoy}
                  onChange={(e) => {
                    if (e.target.value) setFechaFin(e.target.value);
                  }}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
                />
              </div>
            </div>
          }
        >
          {detalle && !estadoDetalle.error && (
            <div className="p-4 bg-indigo-50 border-b border-slate-200">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-sm">
                <div>
                  <p className="text-slate-600">Total Reservas</p>
                  <p className="text-lg font-bold text-slate-800">
                    {detalle.resumen.total_reservas}
                  </p>
                </div>
                <div>
                  <p className="text-slate-600">Total Pedidos</p>
                  <p className="text-lg font-bold text-slate-800">
                    {detalle.resumen.total_pedidos}
                  </p>
                </div>
                <div>
                  <p className="text-slate-600">Ingresos Reservas</p>
                  <p className="text-lg font-bold text-green-600">
                    {formatearMoneda(detalle.resumen.total_ingresos_reservas, moneda)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-600">Ingresos Pedidos</p>
                  <p className="text-lg font-bold text-green-600">
                    {formatearMoneda(detalle.resumen.total_ingresos_pedidos, moneda)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-600">Total Ingresos</p>
                  <p className="text-lg font-bold text-indigo-600">
                    {formatearMoneda(detalle.resumen.total_ingresos, moneda)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {estadoDetalle.error ? (
            <div className="p-6">
              <BloqueError mensaje={estadoDetalle.error} alReintentar={cargarDetalle} />
            </div>
          ) : estadoDetalle.cargando ? (
            <div className="p-6 space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" redondeo="rounded-lg" />
              ))}
            </div>
          ) : !detalle || detalle.dias.length === 0 ? (
            <EstadoVacio
              icono={CalendarX}
              titulo="No hay datos para el período seleccionado"
              descripcion="Probá con otro rango de fechas."
              tamaño="sm"
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-slate-700 uppercase tracking-wider">
                      Fecha
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-slate-700 uppercase tracking-wider">
                      Reservas
                    </th>
                    {/*
                      El original decía "Hab. Ocupadas", pero el backend cuenta
                      las que hacen CHECK-IN ese día: un huésped de cinco noches
                      aparece sólo el día que entra. Se corrige el rótulo, no el
                      número. Para ocupación real está el gráfico de arriba.
                    */}
                    <th className="px-4 py-3 text-left text-xs font-medium text-slate-700 uppercase tracking-wider">
                      Hab. con Check-in
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-slate-700 uppercase tracking-wider">
                      Pago Reservas
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-slate-700 uppercase tracking-wider">
                      Pedidos
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-slate-700 uppercase tracking-wider">
                      Pago Pedidos
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-slate-700 uppercase tracking-wider">
                      Total Día
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-slate-200">
                  {detalle.dias.map((dia, indice) => {
                    const numeros = numerosDe(dia.reservas.habitaciones_ids);

                    return (
                      <tr
                        key={dia.fecha}
                        className={indice % 2 === 0 ? "bg-white" : "bg-slate-50"}
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="text-sm font-medium text-slate-900">
                            {fechaConDiaDeSemana(dia.fecha)}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm">
                            <div className="font-medium text-slate-900">
                              {formatearMoneda(dia.reservas.monto_total, moneda)}
                            </div>
                            <div className="text-slate-500">
                              {dia.reservas.cantidad} reserva
                              {dia.reservas.cantidad !== 1 ? "s" : ""}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm">
                            <div className="font-medium text-slate-900">
                              {dia.reservas.habitaciones_con_checkin}
                            </div>
                            {numeros.length > 0 && (
                              <div className="text-xs text-slate-500">
                                Hab: {numeros.join(", ")}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm space-y-1">
                            {dia.reservas.formas_pago.length > 0 ? (
                              dia.reservas.formas_pago.map((fp) => (
                                <div
                                  key={fp.forma_pago}
                                  className="flex items-center gap-2"
                                >
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-800">
                                    {fp.forma_pago}
                                  </span>
                                  <span className="text-slate-600">
                                    {formatearMoneda(fp.monto, moneda)}
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-slate-400 text-xs">-</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm">
                            <div className="font-medium text-slate-900">
                              {formatearMoneda(dia.pedidos.monto_total, moneda)}
                            </div>
                            <div className="text-slate-500">
                              {dia.pedidos.cantidad} pedido
                              {dia.pedidos.cantidad !== 1 ? "s" : ""}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm space-y-1">
                            {dia.pedidos.formas_pago.length > 0 ? (
                              dia.pedidos.formas_pago.map((fp) => (
                                <div
                                  key={fp.forma_pago}
                                  className="flex items-center gap-2"
                                >
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800">
                                    {fp.forma_pago}
                                  </span>
                                  <span className="text-slate-600">
                                    {formatearMoneda(fp.monto, moneda)}
                                  </span>
                                </div>
                              ))
                            ) : (
                              <span className="text-slate-400 text-xs">-</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-sm font-bold text-indigo-600">
                            {formatearMoneda(dia.total_dia, moneda)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Tarjeta>

        {/* ─────────── PIE ─────────── */}

        <div className="bg-white rounded-xl shadow-lg p-6 border border-slate-200">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <IconoTorta className="w-5 h-5 text-indigo-500" aria-hidden="true" />
              <span className="text-slate-600 text-sm">
                {/* Hora de la última carga, no la del último render como en el original. */}
                Datos actualizados:{" "}
                {actualizadoEn ? actualizadoEn.toLocaleString("es-AR") : "—"}
              </span>
            </div>
            <div className="text-sm text-slate-500">
              Período analizado: {resumen?.periodo ?? "—"}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

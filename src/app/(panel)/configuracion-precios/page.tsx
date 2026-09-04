"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  CircleAlert,
  DollarSign,
  Edit3,
  Home,
  RefreshCw,
  Save,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { EstadoVacio } from "@/components/EstadoVacio";
import { SkeletonTable } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { hoyEn } from "@/lib/fechas";
import { formatearMoneda, formatearMonedaDecimal } from "@/lib/moneda";

/*
 * Lista de precios. Port de ConfiguracionPrecios.jsx.
 *
 * Diferencias de contrato con el original, todas por el backend porteado:
 *   - Los query params son `checkin`/`checkout`, no `fecha_checkin`/`fecha_checkout`.
 *   - El precio dinámico ya NO pisa `precio`: viene aparte en `precioCalculado`.
 *     Eso arregla de raíz un bug feo del original — allá, con fechas elegidas,
 *     `precio` llegaba con el valor calculado y el PUT (individual o masivo)
 *     lo guardaba como precio FIJO de la habitación. Acá lo que se manda es
 *     siempre `hab.precio`, el configurado.
 *   - Los campos son camelCase (precioMinimo/precioMaximo) y el PUT es un
 *     reemplazo total: hay que mandar numero, tipo y capacidad sí o sí.
 *
 * Y dos correcciones propias señaladas en el mapa: la validación del rango ya
 * no se saltea con un 0 (usaba truthiness) y el `min` de los date pickers sale
 * de la zona horaria del hotel, no de toISOString() en UTC.
 */

type Habitacion = {
  id: string;
  numero: number;
  tipo: string;
  precio: number | null;
  precioMinimo: number | null;
  precioMaximo: number | null;
  capacidad: number;
  descripcion: string | null;
  /** Solo llega cuando el GET incluyó checkin y checkout. */
  precioCalculado?: number;
};

/** Cuerpo del PUT: el endpoint reemplaza la fila entera, no parchea. */
type CuerpoHabitacion = {
  numero: number;
  tipo: string;
  capacidad: number;
  precio: number | null;
  precioMinimo: number | null;
  precioMaximo: number | null;
  descripcion: string | null;
};

type Precios = Pick<CuerpoHabitacion, "precio" | "precioMinimo" | "precioMaximo">;

type FormPrecios = { precio: string; precioMinimo: string; precioMaximo: string };

type FormMasivo = { capacidad: string; precioMinimo: string; precioMaximo: string };

type Cotizaciones = {
  usdVenta: number | null;
  brlPorUsd: number | null;
  cargando: boolean;
  error: string | null;
  ultimaActualizacion: Date | null;
};

const FORM_VACIO: FormPrecios = { precio: "", precioMinimo: "", precioMaximo: "" };
const MASIVO_VACIO: FormMasivo = { capacidad: "", precioMinimo: "", precioMaximo: "" };

const URL_DOLAR = "https://dolarapi.com/v1/dolares/oficial";
const URL_CAMBIO = "https://open.er-api.com/v6/latest/USD";

const CLASE_CAMPO =
  "w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent";

/* ─────────── helpers de números ─────────── */

/** "" → null; texto no numérico → NaN, para que la validación lo cace. */
function aNumero(texto: string): number | null {
  const limpio = texto.trim();
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : Number.NaN;
}

function aTexto(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? "" : String(valor);
}

/**
 * Devuelve el problema a mostrar, o null si está todo bien.
 *
 * El original hacía `if (precioMin && precioMax && precioMin >= precioMax)`:
 * con un 0 en cualquiera de los dos la comparación ni se evaluaba y se guardaba
 * un rango inválido. Acá el control es por `!== null`.
 */
function validarPrecios(
  precio: number | null,
  minimo: number | null,
  maximo: number | null,
): string | null {
  const campos: ReadonlyArray<readonly [string, number | null]> = [
    ["fijo", precio],
    ["mínimo", minimo],
    ["máximo", maximo],
  ];

  for (const [etiqueta, valor] of campos) {
    if (valor !== null && (Number.isNaN(valor) || valor < 0)) {
      return `El precio ${etiqueta} tiene que ser un número mayor o igual a cero`;
    }
  }

  if (minimo !== null && maximo !== null && minimo >= maximo) {
    return "El precio mínimo debe ser menor al precio máximo";
  }

  return null;
}

/** Arma el cuerpo completo del PUT reusando los datos que ya están en memoria. */
function cuerpoDe(hab: Habitacion, precios: Precios): CuerpoHabitacion {
  return {
    numero: hab.numero,
    tipo: hab.tipo,
    capacidad: hab.capacidad ?? 2,
    descripcion: hab.descripcion ?? null,
    ...precios,
  };
}

function plural(cantidad: number, singular: string, varios: string): string {
  return cantidad === 1 ? singular : varios;
}

/* ─────────── debounce ─────────── */

/*
 * Reemplaza a hooks/useDebounce.js del original. Vive acá y no en @/hooks
 * porque es lo único que lo usa por ahora; si aparece una segunda pantalla que
 * lo necesite, conviene subirlo a un módulo compartido.
 */
function useValorDemorado<T>(valor: T, ms: number): T {
  const [demorado, setDemorado] = useState(valor);

  useEffect(() => {
    const id = setTimeout(() => setDemorado(valor), ms);
    return () => clearTimeout(id);
  }, [valor, ms]);

  return demorado;
}

/* ─────────── cotizaciones ─────────── */

async function pedirJson<T>(url: string): Promise<T> {
  // Timeout propio: el original no tenía ninguno y una API externa colgada
  // dejaba el banner en "Obteniendo cotizaciones..." para siempre.
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!respuesta.ok) throw new Error(`El proveedor respondió ${respuesta.status}`);
  return (await respuesta.json()) as T;
}

/* ─────────── calculadora de vuelto ─────────── */

type PropsCalculadora = {
  usdVenta: number;
  brlPorUsd: number;
  moneda: string;
};

function CalculadoraVuelto({ usdVenta, brlPorUsd, moneda }: PropsCalculadora) {
  const [monedaCobro, setMonedaCobro] = useState<"USD" | "BRL">("USD");
  const [cobrar, setCobrar] = useState("");
  const [recibio, setRecibio] = useState("");

  const arsPorBrl = usdVenta / brlPorUsd;
  const tasa = monedaCobro === "USD" ? usdVenta : arsPorBrl;

  const montoCobrar = Number(cobrar) || 0;
  const montoRecibio = Number(recibio) || 0;
  const diferencia = montoRecibio - montoCobrar;
  const vuelto = diferencia * tasa;

  const hayResultado = montoCobrar > 0 && montoRecibio > 0;

  return (
    <div className="bg-white rounded-2xl shadow-lg border border-slate-200 p-5">
      <div className="flex items-center gap-2 mb-4">
        <span className="material-symbols-outlined text-blue-600 text-xl" aria-hidden="true">
          calculate
        </span>
        <h3 className="text-sm font-semibold text-slate-700">
          Calculadora de vuelto en pesos
        </h3>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <div>
          <span className="block text-xs font-medium text-slate-500 mb-1">Moneda</span>
          <div className="flex rounded-xl overflow-hidden border border-slate-300">
            <button
              type="button"
              onClick={() => setMonedaCobro("USD")}
              aria-pressed={monedaCobro === "USD"}
              className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${
                monedaCobro === "USD"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              🇺🇸 USD
            </button>
            <button
              type="button"
              onClick={() => setMonedaCobro("BRL")}
              aria-pressed={monedaCobro === "BRL"}
              className={`flex-1 py-2.5 text-sm font-semibold transition-colors ${
                monedaCobro === "BRL"
                  ? "bg-green-600 text-white"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100"
              }`}
            >
              🇧🇷 BRL
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="vuelto-cobrar"
            className="block text-xs font-medium text-slate-500 mb-1"
          >
            A cobrar ({monedaCobro})
          </label>
          <input
            id="vuelto-cobrar"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={cobrar}
            onChange={(e) => setCobrar(e.target.value)}
            placeholder="Ej: 50"
            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div>
          <label
            htmlFor="vuelto-recibio"
            className="block text-xs font-medium text-slate-500 mb-1"
          >
            Recibió ({monedaCobro})
          </label>
          <input
            id="vuelto-recibio"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={recibio}
            onChange={(e) => setRecibio(e.target.value)}
            placeholder="Ej: 100"
            className="w-full bg-slate-50 border border-slate-300 rounded-xl px-4 py-2.5 text-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-500 mb-1">
            Vuelto en pesos
          </span>
          {!hayResultado ? (
            <div className="w-full bg-slate-50 border border-dashed border-slate-300 rounded-xl px-4 py-2.5 text-slate-400 text-sm">
              Ingresá los montos
            </div>
          ) : diferencia === 0 ? (
            <div className="w-full bg-slate-100 border border-slate-300 rounded-xl px-4 py-2.5 text-slate-600 text-sm font-semibold">
              ✓ Exacto, sin vuelto
            </div>
          ) : diferencia < 0 ? (
            <div className="w-full bg-red-50 border border-red-300 rounded-xl px-4 py-2.5 text-red-700 text-sm font-bold">
              {/*
               * Con decimales, a diferencia del original: allá el formateador
               * de USD/BRL redondeaba y "faltan 50,50" se leía como "faltan
               * 50", que en la caja son centavos que nadie cobra.
               */}
              Falta {formatearMonedaDecimal(Math.abs(diferencia), monedaCobro)}
            </div>
          ) : (
            <div className="w-full bg-green-50 border border-green-300 rounded-xl px-4 py-2.5">
              <p className="text-xs text-green-600 leading-none mb-0.5">
                Vuelto ({formatearMonedaDecimal(diferencia, monedaCobro)})
              </p>
              <p className="text-base font-bold text-green-700 leading-tight">
                {formatearMoneda(Math.round(vuelto), moneda)}
              </p>
            </div>
          )}
        </div>
      </div>

      {(cobrar || recibio) && (
        <button
          type="button"
          onClick={() => {
            setCobrar("");
            setRecibio("");
          }}
          className="mt-3 text-xs text-slate-400 hover:text-slate-600 flex items-center gap-1 transition-colors"
        >
          <X className="w-3 h-3" aria-hidden="true" /> Limpiar
        </button>
      )}
    </div>
  );
}

/* ─────────── pantalla ─────────── */

export default function PaginaConfiguracionPrecios() {
  const toast = useToast();
  const { usuario, hotel } = useSesion();

  const esDueño = usuario?.rol === "dueño";
  const moneda = hotel?.moneda ?? "ARS";
  /*
   * dolarapi cotiza pesos ARGENTINOS por dólar. Para un hotel que factura en
   * otra moneda esas conversiones serían números inventados, así que el bloque
   * de cambio y la calculadora de vuelto se esconden. El hotel del original
   * cobra en ARS: para él la pantalla queda idéntica.
   */
  const hayTipoDeCambio = moneda === "ARS";

  const [habitaciones, setHabitaciones] = useState<Habitacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [busqueda, setBusqueda] = useState("");
  const busquedaDemorada = useValorDemorado(busqueda, 300);
  const [tipoFiltro, setTipoFiltro] = useState("todos");

  const [fechaCheckin, setFechaCheckin] = useState("");
  const [fechaCheckout, setFechaCheckout] = useState("");

  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [form, setForm] = useState<FormPrecios>(FORM_VACIO);
  const [guardando, setGuardando] = useState(false);

  const [mostrarMasiva, setMostrarMasiva] = useState(false);
  const [formMasivo, setFormMasivo] = useState<FormMasivo>(MASIVO_VACIO);
  const [aplicandoMasivo, setAplicandoMasivo] = useState(false);

  const [cotizaciones, setCotizaciones] = useState<Cotizaciones>({
    usdVenta: null,
    brlPorUsd: null,
    cargando: true,
    error: null,
    ultimaActualizacion: null,
  });

  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  /* ── cotizaciones ── */

  const cargarCotizaciones = useCallback(async () => {
    setCotizaciones((prev) => ({ ...prev, cargando: true, error: null }));
    try {
      const [dolar, cambio] = await Promise.all([
        pedirJson<{ venta?: number }>(URL_DOLAR),
        pedirJson<{ rates?: Record<string, number> }>(URL_CAMBIO),
      ]);

      const usdVenta = Number(dolar?.venta);
      const brlPorUsd = Number(cambio?.rates?.BRL);

      // Sin este chequeo un cambio de formato del proveedor deja NaN adentro y
      // toda la tabla muestra "$ NaN" en vez de avisar que falló.
      if (
        !Number.isFinite(usdVenta) ||
        usdVenta <= 0 ||
        !Number.isFinite(brlPorUsd) ||
        brlPorUsd <= 0
      ) {
        throw new Error("El proveedor devolvió una cotización inesperada");
      }

      if (!montado.current) return;
      setCotizaciones({
        usdVenta,
        brlPorUsd,
        cargando: false,
        error: null,
        ultimaActualizacion: new Date(),
      });
    } catch {
      if (!montado.current) return;
      setCotizaciones((prev) => ({
        ...prev,
        cargando: false,
        error: "No se pudo obtener el tipo de cambio",
      }));
    }
  }, []);

  useEffect(() => {
    if (!hayTipoDeCambio) return;
    void cargarCotizaciones();
  }, [hayTipoDeCambio, cargarCotizaciones]);

  const convertirUSD = useCallback(
    (ars: number | null): number | null => {
      if (!cotizaciones.usdVenta || !ars) return null;
      return Math.round(ars / cotizaciones.usdVenta);
    },
    [cotizaciones.usdVenta],
  );

  const convertirBRL = useCallback(
    (ars: number | null): number | null => {
      if (!cotizaciones.usdVenta || !cotizaciones.brlPorUsd || !ars) return null;
      return Math.round((ars / cotizaciones.usdVenta) * cotizaciones.brlPorUsd);
    },
    [cotizaciones.usdVenta, cotizaciones.brlPorUsd],
  );

  /* ── habitaciones ── */

  // Las fechas solo viajan si están las dos Y el rango tiene sentido: pedir el
  // precio de un check-out anterior al check-in devuelve el mínimo de todas las
  // habitaciones, que se lee como una tarifa real y no lo es.
  const rangoValido =
    fechaCheckin !== "" && fechaCheckout !== "" && fechaCheckout > fechaCheckin;
  const rangoInvertido =
    fechaCheckin !== "" && fechaCheckout !== "" && fechaCheckout <= fechaCheckin;

  const cargarHabitaciones = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const datos = await api.get<Habitacion[]>(
        "/api/habitaciones",
        rangoValido ? { checkin: fechaCheckin, checkout: fechaCheckout } : undefined,
      );
      if (!montado.current) return;
      setHabitaciones(datos);
    } catch (e) {
      if (!montado.current) return;
      setHabitaciones([]);
      setError(mensajeDeError(e, "No se pudieron cargar las habitaciones"));
    } finally {
      if (montado.current) setCargando(false);
    }
  }, [fechaCheckin, fechaCheckout, rangoValido]);

  useEffect(() => {
    void cargarHabitaciones();
  }, [cargarHabitaciones]);

  /* ── derivados ── */

  const tipos = useMemo(() => {
    const vistos: string[] = [];
    for (const hab of habitaciones) {
      if (hab.tipo && !vistos.includes(hab.tipo)) vistos.push(hab.tipo);
    }
    return vistos;
  }, [habitaciones]);

  const habitacionesFiltradas = useMemo(() => {
    const texto = busquedaDemorada.trim().toLowerCase();
    return habitaciones.filter((hab) => {
      // El original hacía hab.tipo.toLowerCase() sin guarda: un tipo nulo
      // rompía la pantalla entera.
      const tipo = (hab.tipo ?? "").toLowerCase();
      const coincideBusqueda =
        texto === "" || String(hab.numero).includes(texto) || tipo.includes(texto);
      const coincideTipo = tipoFiltro === "todos" || hab.tipo === tipoFiltro;
      return coincideBusqueda && coincideTipo;
    });
  }, [habitaciones, busquedaDemorada, tipoFiltro]);

  const porCapacidad = useMemo(() => {
    const mapa = new Map<number, Habitacion[]>();
    for (const hab of habitaciones) {
      const capacidad = hab.capacidad ?? 2;
      const grupo = mapa.get(capacidad);
      if (grupo) grupo.push(hab);
      else mapa.set(capacidad, [hab]);
    }
    return mapa;
  }, [habitaciones]);

  const capacidadesDisponibles = useMemo(
    () => [...porCapacidad.keys()].sort((a, b) => a - b),
    [porCapacidad],
  );

  const capacidadElegida = Number.parseInt(formMasivo.capacidad, 10);
  const grupoElegido = Number.isInteger(capacidadElegida)
    ? (porCapacidad.get(capacidadElegida) ?? [])
    : [];

  const habitacionEnEdicion =
    habitaciones.find((hab) => hab.id === editandoId) ?? null;

  const hayFiltros = busqueda.trim() !== "" || tipoFiltro !== "todos";

  // La zona horaria del hotel, no la del dispositivo: el original usaba
  // toISOString(), que cerca de medianoche en Argentina adelanta un día y
  // bloquea el check-in de hoy.
  const hoy = hotel ? hoyEn(hotel.zonaHoraria) : "";

  /* ── edición individual ── */

  const cargarParaEditar = (hab: Habitacion) => {
    // Siempre el precio CONFIGURADO. Con fechas elegidas, `precioCalculado`
    // trae el dinámico; guardarlo como precio fijo congelaría la tarifa.
    setForm({
      precio: aTexto(hab.precio),
      precioMinimo: aTexto(hab.precioMinimo),
      precioMaximo: aTexto(hab.precioMaximo),
    });
    setEditandoId(hab.id);
  };

  const cancelarEdicion = () => {
    if (guardando) return;
    setForm(FORM_VACIO);
    setEditandoId(null);
  };

  const guardarPrecios = async () => {
    const hab = habitacionEnEdicion;
    if (!hab || guardando) return;

    const precio = aNumero(form.precio);
    const precioMinimo = aNumero(form.precioMinimo);
    const precioMaximo = aNumero(form.precioMaximo);

    const problema = validarPrecios(precio, precioMinimo, precioMaximo);
    if (problema) {
      toast.error(problema);
      return;
    }

    setGuardando(true);
    try {
      await api.put(
        `/api/habitaciones/${hab.id}`,
        cuerpoDe(hab, { precio, precioMinimo, precioMaximo }),
      );
      toast.success("Precios actualizados correctamente");
      setForm(FORM_VACIO);
      setEditandoId(null);
      await cargarHabitaciones();
    } catch (e) {
      toast.error(mensajeDeError(e, "No se pudieron actualizar los precios"));
    } finally {
      if (montado.current) setGuardando(false);
    }
  };

  /* ── configuración masiva ── */

  const elegirCapacidad = (valor: string) => {
    const capacidad = Number.parseInt(valor, 10);
    const grupo = Number.isInteger(capacidad) ? (porCapacidad.get(capacidad) ?? []) : [];
    const conRango = grupo.find((h) => h.precioMinimo || h.precioMaximo);

    // El original llamaba dos veces a setFormMasivo leyendo el mismo estado
    // viejo y el segundo pisaba al primero. Un solo set con el actualizador.
    setFormMasivo((prev) => ({
      capacidad: valor,
      precioMinimo: conRango ? aTexto(conRango.precioMinimo) : prev.precioMinimo,
      precioMaximo: conRango ? aTexto(conRango.precioMaximo) : prev.precioMaximo,
    }));
  };

  const aplicarPreciosPorCapacidad = async () => {
    if (aplicandoMasivo) return;

    if (
      formMasivo.capacidad === "" ||
      formMasivo.precioMinimo.trim() === "" ||
      formMasivo.precioMaximo.trim() === ""
    ) {
      toast.error("Tenés que completar todos los campos");
      return;
    }

    const capacidad = Number.parseInt(formMasivo.capacidad, 10);
    const precioMinimo = aNumero(formMasivo.precioMinimo);
    const precioMaximo = aNumero(formMasivo.precioMaximo);

    if (!Number.isInteger(capacidad) || capacidad <= 0) {
      toast.error("La capacidad debe ser un número positivo");
      return;
    }

    if (
      precioMinimo === null ||
      precioMaximo === null ||
      Number.isNaN(precioMinimo) ||
      Number.isNaN(precioMaximo) ||
      precioMinimo <= 0 ||
      precioMaximo <= 0
    ) {
      toast.error("Los precios deben ser números positivos");
      return;
    }

    if (precioMinimo >= precioMaximo) {
      toast.error("El precio mínimo debe ser menor al precio máximo");
      return;
    }

    const aCambiar = habitaciones.filter((h) => (h.capacidad ?? 2) === capacidad);
    if (aCambiar.length === 0) {
      toast.error(`No hay habitaciones con capacidad de ${capacidad} personas`);
      return;
    }

    setAplicandoMasivo(true);

    // Un PUT por habitación, secuencial, igual que el original: no hay endpoint
    // bulk. Sigue sin ser atómico, pero ahora se informa QUÉ habitaciones
    // fallaron, que era lo que dejaba al operador sin saber dónde mirar.
    let actualizadas = 0;
    const fallaron: number[] = [];

    for (const hab of aCambiar) {
      try {
        // `precio` se mantiene tal cual estaba: la masiva configura el rango,
        // no toca el precio fijo.
        await api.put(
          `/api/habitaciones/${hab.id}`,
          cuerpoDe(hab, { precio: hab.precio, precioMinimo, precioMaximo }),
        );
        actualizadas++;
      } catch {
        fallaron.push(hab.numero);
      }
    }

    if (actualizadas > 0) {
      toast.success(
        `Precios actualizados para ${actualizadas} ${plural(actualizadas, "habitación", "habitaciones")} de ${capacidad} ${plural(capacidad, "persona", "personas")}`,
      );
    }
    if (fallaron.length > 0) {
      toast.error(
        `No se pudo actualizar ${plural(fallaron.length, "la habitación", "las habitaciones")} ${fallaron.join(", ")}`,
        8000,
      );
    }

    setFormMasivo(MASIVO_VACIO);
    setMostrarMasiva(false);
    await cargarHabitaciones();
    if (montado.current) setAplicandoMasivo(false);
  };

  /* ── render ── */

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Configuración masiva por capacidad — solo dueño */}
      {esDueño && (
        <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                <DollarSign className="w-5 h-5 text-orange-600" aria-hidden="true" />
                Configuración masiva por capacidad
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Configurá rangos de precios para todas las habitaciones de una misma
                capacidad
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMostrarMasiva((v) => !v)}
              aria-expanded={mostrarMasiva}
              className="shrink-0 px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-xl transition-all duration-200 flex items-center gap-2"
            >
              {mostrarMasiva ? (
                <>
                  <X className="w-4 h-4" aria-hidden="true" />
                  Ocultar
                </>
              ) : (
                <>
                  <Edit3 className="w-4 h-4" aria-hidden="true" />
                  Configurar
                </>
              )}
            </button>
          </div>

          {mostrarMasiva && (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="masivo-capacidad"
                    className="block text-sm font-medium text-slate-700 mb-2"
                  >
                    Capacidad (personas) *
                  </label>
                  <select
                    id="masivo-capacidad"
                    value={formMasivo.capacidad}
                    onChange={(e) => elegirCapacidad(e.target.value)}
                    className={CLASE_CAMPO}
                  >
                    <option value="">Seleccionar capacidad</option>
                    {capacidadesDisponibles.map((cap) => {
                      const cantidad = porCapacidad.get(cap)?.length ?? 0;
                      return (
                        <option key={cap} value={cap}>
                          {cap} {plural(cap, "persona", "personas")} ({cantidad}{" "}
                          {plural(cantidad, "habitación", "habitaciones")})
                        </option>
                      );
                    })}
                  </select>
                  {grupoElegido.length > 0 && (
                    <p className="text-xs text-slate-500 mt-1">
                      Habitaciones: {grupoElegido.map((h) => h.numero).join(", ")}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="masivo-minimo"
                    className="block text-sm font-medium text-slate-700 mb-2"
                  >
                    Precio mínimo *
                  </label>
                  <input
                    id="masivo-minimo"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={formMasivo.precioMinimo}
                    onChange={(e) =>
                      setFormMasivo((prev) => ({ ...prev, precioMinimo: e.target.value }))
                    }
                    placeholder="Ej: 80000"
                    className={CLASE_CAMPO}
                  />
                </div>

                <div>
                  <label
                    htmlFor="masivo-maximo"
                    className="block text-sm font-medium text-slate-700 mb-2"
                  >
                    Precio máximo *
                  </label>
                  <input
                    id="masivo-maximo"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={formMasivo.precioMaximo}
                    onChange={(e) =>
                      setFormMasivo((prev) => ({ ...prev, precioMaximo: e.target.value }))
                    }
                    placeholder="Ej: 120000"
                    className={CLASE_CAMPO}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={aplicarPreciosPorCapacidad}
                disabled={aplicandoMasivo || cargando}
                className="w-full md:w-auto px-6 py-3 bg-gradient-to-r from-orange-500 to-red-600 text-white rounded-xl font-semibold hover:from-orange-600 hover:to-red-700 transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-5 h-5" aria-hidden="true" />
                {aplicandoMasivo
                  ? "Aplicando..."
                  : `Aplicar a todas las habitaciones de ${
                      formMasivo.capacidad
                        ? `${capacidadElegida} ${plural(capacidadElegida, "persona", "personas")}`
                        : "esta capacidad"
                    }`}
              </button>
            </div>
          )}
        </section>
      )}

      {/* Selector de fechas para precios dinámicos */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="flex items-center gap-2 mb-4">
          <Calendar className="w-5 h-5 text-orange-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-slate-800">
            Calcular precios dinámicos
          </h2>
        </div>
        <p className="text-sm text-slate-600 mb-4">
          Elegí un rango de fechas para ver los precios calculados según la
          disponibilidad. Los precios aumentan cuando hay menos habitaciones libres.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="fecha-checkin"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Fecha check-in
            </label>
            <input
              id="fecha-checkin"
              type="date"
              value={fechaCheckin}
              onChange={(e) => setFechaCheckin(e.target.value)}
              min={hoy || undefined}
              className={CLASE_CAMPO}
            />
          </div>
          <div>
            <label
              htmlFor="fecha-checkout"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Fecha check-out
            </label>
            <input
              id="fecha-checkout"
              type="date"
              value={fechaCheckout}
              onChange={(e) => setFechaCheckout(e.target.value)}
              min={fechaCheckin || hoy || undefined}
              className={CLASE_CAMPO}
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => {
                setFechaCheckin("");
                setFechaCheckout("");
              }}
              className="w-full px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-all duration-200 flex items-center justify-center gap-2"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              Limpiar fechas
            </button>
          </div>
        </div>

        {rangoInvertido && (
          <p className="mt-3 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2">
            El check-out tiene que ser posterior al check-in. Mientras tanto se muestran
            los precios configurados.
          </p>
        )}
      </section>

      {hayTipoDeCambio && (
        <>
          {/* Banner de cotizaciones */}
          <section className="bg-white rounded-2xl shadow-lg p-5 border border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-2">
                <span
                  className="material-symbols-outlined text-blue-600 text-xl"
                  aria-hidden="true"
                >
                  currency_exchange
                </span>
                <span className="text-sm font-semibold text-slate-700">
                  Tipo de cambio oficial
                </span>
                {cotizaciones.ultimaActualizacion && (
                  <span className="text-xs text-slate-400">
                    ·{" "}
                    {`actualizado ${cotizaciones.ultimaActualizacion.toLocaleTimeString(
                      "es-AR",
                      { hour: "2-digit", minute: "2-digit" },
                    )}`}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {cotizaciones.cargando ? (
                  <span className="text-sm text-slate-400 animate-pulse">
                    Obteniendo cotizaciones...
                  </span>
                ) : cotizaciones.error ? (
                  <span className="text-sm text-red-500">{cotizaciones.error}</span>
                ) : (
                  <>
                    <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 rounded-xl px-4 py-2">
                      <span className="text-lg" aria-hidden="true">
                        🇺🇸
                      </span>
                      <div>
                        <p className="text-xs text-slate-500 leading-none">USD oficial</p>
                        <p className="text-sm font-bold text-blue-700">
                          1 USD = {formatearMoneda(cotizaciones.usdVenta, moneda)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-xl px-4 py-2">
                      <span className="text-lg" aria-hidden="true">
                        🇧🇷
                      </span>
                      <div>
                        <p className="text-xs text-slate-500 leading-none">BRL oficial</p>
                        <p className="text-sm font-bold text-green-700">
                          1 BRL ={" "}
                          {formatearMoneda(
                            (cotizaciones.usdVenta ?? 0) / (cotizaciones.brlPorUsd ?? 1),
                            moneda,
                          )}
                        </p>
                      </div>
                    </div>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void cargarCotizaciones()}
                  disabled={cotizaciones.cargando}
                  className="p-2 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all duration-200 disabled:opacity-40"
                  title="Actualizar cotizaciones"
                  aria-label="Actualizar cotizaciones"
                >
                  <RefreshCw
                    className={`w-4 h-4 ${cotizaciones.cargando ? "animate-spin" : ""}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
          </section>

          {/* Calculadora de vuelto: solo con cotizaciones cargadas */}
          {!cotizaciones.cargando &&
            !cotizaciones.error &&
            cotizaciones.usdVenta !== null &&
            cotizaciones.brlPorUsd !== null && (
              <CalculadoraVuelto
                usdVenta={cotizaciones.usdVenta}
                brlPorUsd={cotizaciones.brlPorUsd}
                moneda={moneda}
              />
            )}
        </>
      )}

      {/* Filtros */}
      <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="relative">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              placeholder="Buscar por número o tipo..."
              aria-label="Buscar habitación por número o tipo"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-12 pr-4 py-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:border-transparent placeholder-slate-400"
            />
          </div>
          <div>
            <select
              value={tipoFiltro}
              onChange={(e) => setTipoFiltro(e.target.value)}
              aria-label="Filtrar por tipo de habitación"
              className={CLASE_CAMPO}
            >
              <option value="todos">Todos los tipos</option>
              {tipos.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {tipo}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Lista de habitaciones */}
      <section className="bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h3 className="text-xl font-semibold text-slate-800 flex items-center gap-2">
            <Home className="w-6 h-6 text-orange-600" aria-hidden="true" />
            Habitaciones ({habitacionesFiltradas.length})
          </h3>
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
              onClick={() => void cargarHabitaciones()}
              className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors"
            >
              Reintentar
            </button>
          </div>
        ) : habitacionesFiltradas.length === 0 ? (
          <div className="p-8">
            <EstadoVacio
              icono={Home}
              titulo={
                habitaciones.length === 0
                  ? "Todavía no hay habitaciones cargadas"
                  : "No se encontraron habitaciones"
              }
              descripcion={
                habitaciones.length === 0
                  ? "Cargá las habitaciones del hotel para poder configurarles precios."
                  : "Ninguna habitación coincide con los filtros aplicados."
              }
              accion={
                hayFiltros && habitaciones.length > 0
                  ? {
                      etiqueta: "Limpiar filtros",
                      alHacerClick: () => {
                        setBusqueda("");
                        setTipoFiltro("todos");
                      },
                    }
                  : undefined
              }
            />
          </div>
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
                  <th className="px-6 py-4 text-right text-sm font-medium text-slate-700">
                    Precio {moneda}
                  </th>
                  {hayTipoDeCambio && (
                    <>
                      <th className="px-6 py-4 text-right text-sm font-medium text-slate-700">
                        <span className="flex items-center justify-end gap-1">
                          🇺🇸 USD
                        </span>
                      </th>
                      <th className="px-6 py-4 text-right text-sm font-medium text-slate-700">
                        <span className="flex items-center justify-end gap-1">
                          🇧🇷 BRL
                        </span>
                      </th>
                    </>
                  )}
                  <th className="px-6 py-4 text-right text-sm font-medium text-slate-700">
                    Rango de precios
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-slate-700">
                    Capacidad
                  </th>
                  {esDueño && (
                    <th className="px-6 py-4 text-center text-sm font-medium text-slate-700">
                      Acciones
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {habitacionesFiltradas.map((hab) => {
                  // Con fechas elegidas el backend manda el dinámico aparte;
                  // sin fechas se muestra el configurado.
                  const precioActual = hab.precioCalculado ?? hab.precio ?? 0;
                  const precioMinimo = hab.precioMinimo ?? 0;
                  const precioMaximo = hab.precioMaximo ?? 0;
                  // Truthiness a propósito: calcularPrecioDinamico() del
                  // backend también trata un 0 como "sin rango configurado".
                  const tieneRango = Boolean(hab.precioMinimo && hab.precioMaximo);
                  const precioEnRango =
                    tieneRango &&
                    precioActual >= precioMinimo &&
                    precioActual <= precioMaximo;
                  const mostrarTendencia = rangoValido && tieneRango;

                  const posicion =
                    tieneRango && precioMaximo > precioMinimo
                      ? Math.min(
                          100,
                          Math.max(
                            0,
                            ((precioActual - precioMinimo) /
                              (precioMaximo - precioMinimo)) *
                              100,
                          ),
                        )
                      : null;

                  const enUSD = convertirUSD(precioActual);
                  const enBRL = convertirBRL(precioActual);

                  return (
                    <tr
                      key={hab.id}
                      className="hover:bg-slate-50 transition-colors duration-200"
                    >
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <Home className="w-5 h-5 text-orange-500" aria-hidden="true" />
                          <span className="font-medium text-slate-900">
                            Habitación {hab.numero}
                          </span>
                        </div>
                      </td>

                      <td className="px-6 py-4">
                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800 capitalize">
                          {hab.tipo}
                        </span>
                      </td>

                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {mostrarTendencia &&
                            (precioActual > precioMinimo ? (
                              <TrendingUp
                                className="w-4 h-4 text-red-500"
                                aria-label="Por encima del mínimo"
                              />
                            ) : (
                              <TrendingDown
                                className="w-4 h-4 text-green-500"
                                aria-label="En el mínimo del rango"
                              />
                            ))}
                          <span className="text-lg font-bold text-green-600">
                            {formatearMoneda(precioActual, moneda)}
                          </span>
                        </div>
                        {mostrarTendencia && (
                          <p className="text-xs text-slate-500 mt-1">
                            {precioEnRango ? "Precio dinámico calculado" : "Precio fijo"}
                          </p>
                        )}
                      </td>

                      {hayTipoDeCambio && (
                        <>
                          <td className="px-6 py-4 text-right">
                            {cotizaciones.cargando ? (
                              <span className="text-xs text-slate-400 animate-pulse">
                                ...
                              </span>
                            ) : (
                              <span className="text-sm font-semibold text-blue-600">
                                {enUSD === null ? "—" : formatearMoneda(enUSD, "USD")}
                              </span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-right">
                            {cotizaciones.cargando ? (
                              <span className="text-xs text-slate-400 animate-pulse">
                                ...
                              </span>
                            ) : (
                              <span className="text-sm font-semibold text-green-700">
                                {enBRL === null ? "—" : formatearMoneda(enBRL, "BRL")}
                              </span>
                            )}
                          </td>
                        </>
                      )}

                      <td className="px-6 py-4 text-right">
                        {tieneRango ? (
                          <div>
                            <div className="text-sm text-slate-700">
                              <span className="text-green-600">
                                {formatearMoneda(precioMinimo, moneda)}
                              </span>
                              <span className="mx-2 text-slate-400">-</span>
                              <span className="text-red-600">
                                {formatearMoneda(precioMaximo, moneda)}
                              </span>
                            </div>
                            {/*
                             * La barra del original tenía width fijo en 100% y
                             * no decía nada. Se mantiene el degradé y se le
                             * suma la marca de dónde cae el precio vigente
                             * dentro del rango, que es la pregunta real.
                             */}
                            <div
                              className="relative w-full bg-slate-200 rounded-full h-2 mt-2"
                              title={
                                posicion === null
                                  ? undefined
                                  : `El precio vigente está al ${Math.round(posicion)}% del rango`
                              }
                            >
                              <div className="bg-gradient-to-r from-green-500 to-red-500 h-2 w-full rounded-full" />
                              {posicion !== null && (
                                <span
                                  className="absolute top-1/2 w-1 h-4 -translate-y-1/2 -translate-x-1/2 rounded-full bg-slate-800 ring-2 ring-white"
                                  style={{ left: `${posicion}%` }}
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-sm text-slate-400 italic">
                            Sin rango configurado
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-4 text-center">
                        <span className="text-sm text-slate-700">
                          {hab.capacidad ?? 2}{" "}
                          {plural(hab.capacidad ?? 2, "persona", "personas")}
                        </span>
                      </td>

                      {esDueño && (
                        <td className="px-6 py-4 text-center">
                          <button
                            type="button"
                            onClick={() => cargarParaEditar(hab)}
                            className="p-2 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded-lg transition-all duration-200"
                            title={`Editar precios de la habitación ${hab.numero}`}
                            aria-label={`Editar precios de la habitación ${hab.numero}`}
                          >
                            <Edit3 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edición de precios — solo dueño */}
      <Modal
        abierto={Boolean(esDueño && habitacionEnEdicion)}
        alCerrar={cancelarEdicion}
        titulo={
          habitacionEnEdicion
            ? `Editar precios · Habitación ${habitacionEnEdicion.numero}`
            : "Editar precios"
        }
        tamaño="sm"
      >
        <div className="space-y-4">
          <div>
            <label
              htmlFor="editar-precio"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Precio fijo (opcional)
            </label>
            <input
              id="editar-precio"
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={form.precio}
              onChange={(e) => setForm((prev) => ({ ...prev, precio: e.target.value }))}
              placeholder="Precio fijo si no hay rango"
              className={CLASE_CAMPO}
            />
          </div>

          <div>
            <label
              htmlFor="editar-minimo"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Precio mínimo
            </label>
            <input
              id="editar-minimo"
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={form.precioMinimo}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, precioMinimo: e.target.value }))
              }
              placeholder="Precio cuando hay mucha disponibilidad"
              className={CLASE_CAMPO}
            />
          </div>

          <div>
            <label
              htmlFor="editar-maximo"
              className="block text-sm font-medium text-slate-700 mb-2"
            >
              Precio máximo
            </label>
            <input
              id="editar-maximo"
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={form.precioMaximo}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, precioMaximo: e.target.value }))
              }
              placeholder="Precio cuando hay poca disponibilidad"
              className={CLASE_CAMPO}
            />
          </div>

          {/*
           * El original dejaba guardar medio rango sin decir nada y después el
           * precio dinámico no se aplicaba nunca. No se bloquea (se podía
           * hacer), pero al menos se avisa.
           */}
          {(form.precioMinimo.trim() === "") !== (form.precioMaximo.trim() === "") && (
            <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              Con un solo extremo cargado el precio dinámico no se aplica: hace falta el
              mínimo y el máximo.
            </p>
          )}

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <p className="text-sm text-blue-800">
              <strong>💡 Cómo funciona:</strong> el sistema calcula el precio entre el
              mínimo y el máximo según la disponibilidad. Menos habitaciones libres =
              precio más alto.
            </p>
          </div>
        </div>

        <div className="flex gap-3 mt-6">
          <button
            type="button"
            onClick={() => void guardarPrecios()}
            disabled={guardando}
            className="flex-1 bg-gradient-to-r from-orange-500 to-red-600 text-white px-6 py-3 rounded-xl font-semibold hover:from-orange-600 hover:to-red-700 transition-all duration-200 flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Save className="w-5 h-5" aria-hidden="true" />
            {guardando ? "Guardando..." : "Guardar precios"}
          </button>
          <button
            type="button"
            onClick={cancelarEdicion}
            disabled={guardando}
            className="px-6 py-3 bg-slate-100 text-slate-700 rounded-xl font-semibold hover:bg-slate-200 transition-all duration-200 disabled:opacity-50"
          >
            Cancelar
          </button>
        </div>
      </Modal>
    </div>
  );
}

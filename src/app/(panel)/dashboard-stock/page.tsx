"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle,
  CircleAlert,
  Package,
  PieChart,
  ShoppingCart,
  TrendingUp,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import EstadoVacio from "@/components/EstadoVacio";
import { Skeleton } from "@/components/Skeleton";
import { useToast } from "@/components/Toast";
import { useSesion } from "@/hooks/useSesion";
import { api, mensajeDeError } from "@/lib/cliente-api";

/*
 * Dashboard de Stock. Port de src/DashboardStock.jsx.
 *
 * ESTA PANTALLA NUNCA SE VIO ANDANDO. En el original GET /stock/estadisticas
 * quedaba tapado por GET /stock/{stock_id} (FastAPI matchea por orden de
 * registro), devolvía 422 y el componente hacía `return null`: pantalla en
 * blanco desde siempre. Acá el endpoint funciona, así que estos números se
 * muestran por primera vez y hubo que resolver cómo se leen.
 *
 * ───────── LO QUE CAMBIA RESPECTO DEL ORIGINAL Y POR QUÉ ─────────
 *
 * 1. LOS CUATRO INDICADORES SE SOLAPAN Y AHORA SE DICE. `productos_en_stock`
 *    son todos los que tienen cantidad > 0, e INCLUYE a los que están bajo el
 *    mínimo; o sea que total ≠ en stock + bajo mínimo + agotados. El original
 *    ponía los cuatro números en cuatro tarjetas iguales, sin ninguna pista, y
 *    la lectura natural ("¿por qué no cierran?") era que el sistema contaba
 *    mal. Cada tarjeta lleva ahora una aclaración de una línea, y debajo va una
 *    barra con los tres grupos que SÍ parten el catálogo sin repetir a nadie:
 *    con margen, bajo el mínimo y agotados.
 *
 * 2. YA NO HAY PANTALLA EN BLANCO. Si el pedido falla se muestra el mensaje
 *    real de la API con un botón "Reintentar". En el original el error solo
 *    aparecía en un toast que se iba solo, y el botón "Actualizar" vivía dentro
 *    del árbol que no se renderizaba: no quedaba forma de recuperarse sin
 *    recargar el navegador.
 *
 * 3. RESPUESTA DEFENSIVA. El original accedía a estadisticas.resumen.*,
 *    .por_categoria.bebidas.total, etc. sin optional chaining: un campo de
 *    menos y el render explotaba entero. Acá la respuesta pasa por
 *    `normalizar()`, que completa lo que falte con 0 y listas vacías.
 *
 * 4. LAS CATEGORÍAS NO SON DOS CAJAS FIJAS. El original tenía "bebidas" y
 *    "comidas" escritas en el JSX; hoy el enum de la base tiene esas dos, pero
 *    si mañana suma una, acá aparece con estilo neutro en vez de desaparecer
 *    del desglose sin que nadie se entere.
 *
 * 5. Mientras carga se muestran esqueletos con los títulos ya puestos, en vez
 *    del spinner de pantalla completa: el botón "Actualizar" queda disponible
 *    desde el primer segundo.
 *
 * Sigue siendo de solo lectura y con refresco manual: un único pedido al montar
 * y otro por cada click en "Actualizar". No hay polling, y no se navega desde
 * acá a la pantalla de gestión, igual que antes.
 */

/* ─────────── contrato de GET /api/stock/estadisticas ─────────── */

type ResumenStock = {
  total_productos: number;
  /** cantidad > 0. OJO: incluye a los que están bajo el mínimo. */
  productos_en_stock: number;
  /** cantidad > 0, cantidad_minima > 0 y cantidad <= cantidad_minima. */
  productos_bajo_minimo: number;
  productos_agotados: number;
};

type ProductoAgotado = {
  id: string;
  nombre_producto: string;
  categoria: string;
};

type ProductoBajoMinimo = ProductoAgotado & {
  cantidad: number;
  cantidad_minima: number;
};

type ProductoVendido = {
  nombre_producto: string;
  /** Unidades pedidas en ventas de los últimos 30 días (ventana del backend). */
  cantidad_vendida: number;
  stock_actual: number;
};

type ResumenCategoria = { total: number; en_stock: number; agotados: number };

type Estadisticas = {
  resumen: ResumenStock;
  productos_agotados: ProductoAgotado[];
  productos_bajo_minimo: ProductoBajoMinimo[];
  productos_mas_vendidos: ProductoVendido[];
  por_categoria: Record<string, ResumenCategoria>;
};

/**
 * La misma forma pero tolerante: así se tipa lo que llega por la red.
 *
 * No es desconfianza del endpoint —es nuestro—, es que esta pantalla dibuja
 * cuatro bloques independientes y no tiene por qué caerse entera si uno solo
 * viene incompleto tras un deploy a medias.
 */
type Parcial<T> = { [K in keyof T]?: T[K] | null };

type RespuestaEstadisticas = Parcial<{
  resumen: Parcial<ResumenStock>;
  productos_agotados: ProductoAgotado[];
  productos_bajo_minimo: ProductoBajoMinimo[];
  productos_mas_vendidos: ProductoVendido[];
  por_categoria: Record<string, Parcial<ResumenCategoria> | null>;
}>;

const entero = (valor: number | null | undefined): number =>
  typeof valor === "number" && Number.isFinite(valor) ? valor : 0;

function normalizar(respuesta: RespuestaEstadisticas | null): Estadisticas {
  // Las anotaciones no son adorno: sin ellas el `?? {}` ensancha el tipo a `{}`
  // y el acceso a las propiedades no compila.
  const resumen: Parcial<ResumenStock> = respuesta?.resumen ?? {};
  const crudoPorCategoria: Record<string, Parcial<ResumenCategoria> | null> =
    respuesta?.por_categoria ?? {};

  const porCategoria: Record<string, ResumenCategoria> = {};
  for (const [clave, valores] of Object.entries(crudoPorCategoria)) {
    porCategoria[clave] = {
      total: entero(valores?.total),
      en_stock: entero(valores?.en_stock),
      agotados: entero(valores?.agotados),
    };
  }

  return {
    resumen: {
      total_productos: entero(resumen.total_productos),
      productos_en_stock: entero(resumen.productos_en_stock),
      productos_bajo_minimo: entero(resumen.productos_bajo_minimo),
      productos_agotados: entero(resumen.productos_agotados),
    },
    productos_agotados: respuesta?.productos_agotados ?? [],
    productos_bajo_minimo: respuesta?.productos_bajo_minimo ?? [],
    productos_mas_vendidos: respuesta?.productos_mas_vendidos ?? [],
    por_categoria: porCategoria,
  };
}

const ESTADISTICAS_VACIAS = normalizar(null);

/* ─────────── categorías ─────────── */

type EstiloCategoria = {
  clave: string;
  etiqueta: string;
  caja: string;
  titulo: string;
};

const CATEGORIAS_CONOCIDAS: readonly EstiloCategoria[] = [
  {
    clave: "bebidas",
    etiqueta: "Bebidas",
    caja: "bg-blue-50 border-blue-200",
    titulo: "text-blue-800",
  },
  {
    clave: "comidas",
    etiqueta: "Comidas",
    caja: "bg-orange-50 border-orange-200",
    titulo: "text-orange-800",
  },
];

/** Las dos de siempre en su orden y color, más cualquier otra que traiga la API. */
function categoriasVisibles(porCategoria: Record<string, ResumenCategoria>) {
  const extras = Object.keys(porCategoria)
    .filter((clave) => !CATEGORIAS_CONOCIDAS.some((c) => c.clave === clave))
    .sort()
    .map<EstiloCategoria>((clave) => ({
      clave,
      etiqueta: clave.charAt(0).toUpperCase() + clave.slice(1),
      caja: "bg-slate-50 border-slate-200",
      titulo: "text-slate-800",
    }));

  return [...CATEGORIAS_CONOCIDAS, ...extras];
}

/* ─────────── piezas de la pantalla ─────────── */

function AvisoError({
  mensaje,
  alReintentar,
  reintentando,
}: {
  mensaje: string;
  alReintentar: () => void;
  reintentando: boolean;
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
        disabled={reintentando}
        className="self-start sm:self-auto bg-white hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg border border-red-200 transition-colors disabled:opacity-50"
      >
        {reintentando ? "Reintentando…" : "Reintentar"}
      </button>
    </div>
  );
}

function Tarjeta({
  titulo,
  Icono,
  colorIcono,
  children,
}: {
  titulo: string;
  Icono: LucideIcon;
  colorIcono: string;
  children: ReactNode;
}) {
  return (
    <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
      <h3 className="text-xl font-bold text-slate-800 mb-4 flex items-center gap-2">
        <Icono className={`w-5 h-5 ${colorIcono}`} aria-hidden="true" />
        {titulo}
      </h3>
      {children}
    </section>
  );
}

function FilasCargando({ filas = 3, alto = "h-16" }: { filas?: number; alto?: string }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: filas }).map((_, i) => (
        <Skeleton key={i} className={`${alto} w-full`} redondeo="rounded-lg" />
      ))}
    </div>
  );
}

/* ─────────── pantalla ─────────── */

export default function PaginaDashboardStock() {
  const toast = useToast();
  const { hotel } = useSesion();

  const [estadisticas, setEstadisticas] = useState<Estadisticas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actualizado, setActualizado] = useState<Date | null>(null);

  // Para saber, dentro del catch, si en pantalla quedaron números viejos. Con
  // el estado directo la función dejaría de ser estable y el efecto de montaje
  // se dispararía de nuevo en cada carga.
  const teniaDatos = useRef(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const respuesta = await api.get<RespuestaEstadisticas>("/api/stock/estadisticas");
      setEstadisticas(normalizar(respuesta));
      setActualizado(new Date());
      teniaDatos.current = true;
    } catch (e) {
      const mensaje = mensajeDeError(e, "No se pudieron cargar las estadísticas de stock");
      setError(mensaje);
      // Los datos anteriores se conservan a propósito: son viejos, pero sirven
      // más que una pantalla vacía. El toast es porque el cartel de error queda
      // arriba de todo y el usuario que apretó "Actualizar" puede estar mirando
      // el final de la página.
      if (teniaDatos.current) toast.error(mensaje);
    } finally {
      setCargando(false);
    }
  }, [toast]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const datos = estadisticas ?? ESTADISTICAS_VACIAS;
  const { resumen } = datos;

  const cargandoInicial = cargando && estadisticas === null;
  const sinDatos = estadisticas === null && error !== null;
  const catalogoVacio = estadisticas !== null && resumen.total_productos === 0;

  /*
   * El tercer grupo: con unidades y por encima del mínimo. Es la resta que hace
   * que los números cierren, porque `productos_en_stock` ya incluye a los que
   * están bajo el mínimo. Un producto sin mínimo configurado cae también acá,
   * que es lo correcto: nadie declaró cuándo hay que reponerlo.
   */
  const conMargen = Math.max(0, resumen.productos_en_stock - resumen.productos_bajo_minimo);

  const grupos = [
    {
      clave: "margen",
      etiqueta: "Con margen",
      detalle: "por encima del mínimo",
      valor: conMargen,
      color: "bg-emerald-500",
    },
    {
      clave: "bajo",
      etiqueta: "Bajo el mínimo",
      detalle: "hay que reponer",
      valor: resumen.productos_bajo_minimo,
      color: "bg-amber-400",
    },
    {
      clave: "agotados",
      etiqueta: "Agotados",
      detalle: "sin unidades",
      valor: resumen.productos_agotados,
      color: "bg-red-500",
    },
  ];

  // Denominador propio: si alguna vez los tres grupos no dieran el total, la
  // barra sigue siendo una barra y no un dibujo con un hueco inexplicable.
  const baseReparto = grupos.reduce((suma, g) => suma + g.valor, 0);

  const indicadores = [
    {
      clave: "total",
      titulo: "Total de productos",
      aclaracion: "activos en el catálogo",
      valor: resumen.total_productos,
      Icono: Package,
      fondo: "bg-blue-100",
      colorIcono: "text-blue-600",
      colorNumero: "text-slate-800",
    },
    {
      clave: "en-stock",
      titulo: "Con stock",
      // La aclaración que faltaba: es el motivo por el que los cuatro números
      // no suman el total.
      aclaracion:
        resumen.productos_bajo_minimo > 0
          ? `al menos 1 unidad, incluidos los ${resumen.productos_bajo_minimo} bajo el mínimo`
          : "al menos 1 unidad",
      valor: resumen.productos_en_stock,
      Icono: CheckCircle,
      fondo: "bg-green-100",
      colorIcono: "text-green-600",
      colorNumero: "text-green-700",
    },
    {
      clave: "bajo-minimo",
      titulo: "Bajo el mínimo",
      aclaracion: "ya contados en «Con stock»",
      valor: resumen.productos_bajo_minimo,
      Icono: AlertTriangle,
      fondo: "bg-yellow-100",
      colorIcono: "text-yellow-600",
      colorNumero: "text-yellow-700",
    },
    {
      clave: "agotados",
      titulo: "Agotados",
      aclaracion: "sin unidades disponibles",
      valor: resumen.productos_agotados,
      Icono: XCircle,
      fondo: "bg-red-100",
      colorIcono: "text-red-600",
      colorNumero: "text-red-700",
    },
  ];

  const maxVendidas = Math.max(
    1,
    ...datos.productos_mas_vendidos.map((p) => p.cantidad_vendida),
  );

  const horaActualizacion =
    actualizado &&
    new Intl.DateTimeFormat("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: hotel?.zonaHoraria,
    }).format(actualizado);

  return (
    <>
      <AccionesTopbar>
        {horaActualizacion && (
          <span className="hidden sm:inline text-xs text-on-surface-variant">
            Actualizado {horaActualizacion}
          </span>
        )}
        <button
          type="button"
          onClick={() => void cargar()}
          disabled={cargando}
          className="flex items-center gap-2 px-3 py-2 bg-primary-container hover:bg-primary text-white rounded-xl font-semibold text-sm transition-colors disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            refresh
          </span>
          Actualizar
        </button>
      </AccionesTopbar>

      <div className="space-y-6 max-w-7xl mx-auto" aria-busy={cargando}>
        {error && (
          <AvisoError
            mensaje={error}
            alReintentar={() => void cargar()}
            reintentando={cargando}
          />
        )}

        {sinDatos ? null : catalogoVacio ? (
          <section className="bg-white rounded-2xl shadow-lg border border-slate-200">
            {/* Sin botón: esta pantalla nunca llevó a la de gestión de stock. */}
            <EstadoVacio
              icono={Package}
              titulo="Todavía no hay productos en el catálogo"
              descripcion="Cuando se carguen productos en Control de Stock vas a ver acá el resumen del inventario, las alertas de reposición y el ranking de ventas."
            />
          </section>
        ) : (
          <>
            {/* Resumen general */}
            <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {indicadores.map((indicador) => (
                <div
                  key={indicador.clave}
                  className="bg-white rounded-xl shadow-lg p-6 border border-slate-200"
                >
                  <div className="flex items-start gap-3">
                    <div className={`${indicador.fondo} p-3 rounded-lg shrink-0`}>
                      <indicador.Icono
                        className={`w-6 h-6 ${indicador.colorIcono}`}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-slate-600 font-medium">
                        {indicador.titulo}
                      </p>
                      {cargandoInicial ? (
                        <Skeleton className="h-8 w-16 my-1" redondeo="rounded-lg" />
                      ) : (
                        <p className={`text-2xl font-bold ${indicador.colorNumero}`}>
                          {indicador.valor}
                        </p>
                      )}
                      <p className="text-xs text-slate-500">{indicador.aclaracion}</p>
                    </div>
                  </div>
                </div>
              ))}
            </section>

            {/* Reparto del catálogo: lo que las cuatro tarjetas no pueden mostrar */}
            <section className="bg-white rounded-2xl shadow-lg p-6 border border-slate-200">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                <h3 className="text-xl font-bold text-slate-800">
                  Cómo se reparte el catálogo
                </h3>
                {!cargandoInicial && (
                  <span className="text-sm text-slate-500">
                    {resumen.total_productos}{" "}
                    {resumen.total_productos === 1 ? "producto" : "productos"}
                  </span>
                )}
              </div>

              {cargandoInicial ? (
                <>
                  <Skeleton className="h-3 w-full" redondeo="rounded-full" />
                  <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[0, 1, 2].map((i) => (
                      <Skeleton key={i} className="h-10 w-full" redondeo="rounded-lg" />
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <div
                    className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100"
                    role="img"
                    aria-label={`Reparto de ${resumen.total_productos} productos: ${grupos
                      .map((g) => `${g.valor} ${g.etiqueta.toLowerCase()}`)
                      .join(", ")}`}
                  >
                    {grupos.map((grupo) => (
                      <div
                        key={grupo.clave}
                        className={grupo.color}
                        style={{
                          width:
                            baseReparto > 0
                              ? `${(grupo.valor / baseReparto) * 100}%`
                              : "0%",
                        }}
                        aria-hidden="true"
                      />
                    ))}
                  </div>

                  <ul className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {grupos.map((grupo) => (
                      <li key={grupo.clave} className="flex items-start gap-2">
                        <span
                          className={`w-3 h-3 rounded-full mt-1 shrink-0 ${grupo.color}`}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-800">
                            {grupo.valor} · {grupo.etiqueta}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {grupo.detalle}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>

                  <p className="mt-4 text-xs text-slate-500">
                    Estos tres grupos no se pisan entre sí: suman los{" "}
                    {resumen.total_productos} productos del catálogo. En cambio «Con
                    stock» ({resumen.productos_en_stock}) es «Con margen» más «Bajo el
                    mínimo», por eso las tarjetas de arriba se solapan y no hay que
                    sumarlas.
                  </p>
                </>
              )}
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Productos agotados */}
              <Tarjeta titulo="Productos agotados" Icono={XCircle} colorIcono="text-red-600">
                {cargandoInicial ? (
                  <FilasCargando filas={3} alto="h-14" />
                ) : datos.productos_agotados.length === 0 ? (
                  <EstadoVacio
                    icono={CheckCircle}
                    titulo="No hay productos agotados"
                    descripcion="Todo el catálogo tiene al menos una unidad disponible."
                    tamaño="sm"
                    className="py-6"
                  />
                ) : (
                  <ul className="space-y-2">
                    {datos.productos_agotados.map((producto) => (
                      <li
                        key={producto.id}
                        className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800 truncate">
                            {producto.nombre_producto}
                          </p>
                          <p className="text-sm text-slate-600 capitalize">
                            {producto.categoria}
                          </p>
                        </div>
                        <span className="px-2 py-1 bg-red-100 text-red-700 rounded-full text-xs font-medium shrink-0">
                          Agotado
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Tarjeta>

              {/* Productos bajo el mínimo */}
              <Tarjeta
                titulo="Bajo el mínimo (alerta)"
                Icono={AlertTriangle}
                colorIcono="text-yellow-600"
              >
                {cargandoInicial ? (
                  <FilasCargando filas={3} alto="h-14" />
                ) : datos.productos_bajo_minimo.length === 0 ? (
                  // La descripción no está de más: la lista vacía se leía como
                  // "no falta nada", cuando puede ser que nadie cargó mínimos.
                  <EstadoVacio
                    icono={CheckCircle}
                    titulo="No hay productos bajo el mínimo"
                    descripcion="Solo aparecen acá los productos que tienen una cantidad mínima configurada."
                    tamaño="sm"
                    className="py-6"
                  />
                ) : (
                  <ul className="space-y-2">
                    {datos.productos_bajo_minimo.map((producto) => (
                      <li
                        key={producto.id}
                        className="p-3 bg-yellow-50 border border-yellow-200 rounded-lg"
                      >
                        <div className="flex items-start justify-between gap-3 mb-1">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 truncate">
                              {producto.nombre_producto}
                            </p>
                            <p className="text-sm text-slate-600 capitalize">
                              {producto.categoria}
                            </p>
                          </div>
                          <span className="px-2 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs font-medium shrink-0">
                            Stock bajo
                          </span>
                        </div>
                        <div className="flex items-center gap-4 text-sm text-slate-600">
                          <span>
                            Actual: <strong className="font-semibold">{producto.cantidad}</strong>
                          </span>
                          <span>
                            Mínimo:{" "}
                            <strong className="font-semibold">
                              {producto.cantidad_minima}
                            </strong>
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Tarjeta>
            </div>

            {/* Ranking de ventas */}
            <Tarjeta
              titulo="Productos más vendidos (últimos 30 días)"
              Icono={TrendingUp}
              colorIcono="text-green-600"
            >
              {cargandoInicial ? (
                <FilasCargando filas={5} />
              ) : datos.productos_mas_vendidos.length === 0 ? (
                <EstadoVacio
                  icono={ShoppingCart}
                  titulo="No hay ventas registradas"
                  descripcion="En los últimos 30 días no salió stock por ningún pedido."
                  tamaño="sm"
                  className="py-6"
                />
              ) : (
                <ol className="space-y-3">
                  {datos.productos_mas_vendidos.map((producto, indice) => (
                    <li
                      key={producto.nombre_producto}
                      className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between gap-4"
                    >
                      <div className="flex items-center gap-4 min-w-0">
                        <span
                          className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 font-bold shrink-0"
                          aria-hidden="true"
                        >
                          #{indice + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800 truncate">
                            {producto.nombre_producto}
                          </p>
                          <p className="text-sm text-slate-600">
                            Stock actual: {producto.stock_actual}{" "}
                            {producto.stock_actual === 1 ? "unidad" : "unidades"}
                            {producto.stock_actual <= 0 && (
                              <span className="ml-2 px-2 py-0.5 bg-red-100 text-red-700 rounded-full text-xs font-medium">
                                Agotado
                              </span>
                            )}
                          </p>
                          {/* Barra proporcional al primero del ranking: hace
                              visible la distancia entre el 1° y el 5°. */}
                          <span
                            className="mt-2 block h-1.5 w-32 max-w-full bg-slate-200 rounded-full overflow-hidden"
                            aria-hidden="true"
                          >
                            <span
                              className="block h-full bg-green-500"
                              style={{
                                width: `${(producto.cantidad_vendida / maxVendidas) * 100}%`,
                              }}
                            />
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-lg font-bold text-green-600">
                          {producto.cantidad_vendida}
                        </p>
                        <p className="text-xs text-slate-500">
                          {producto.cantidad_vendida === 1
                            ? "unidad vendida"
                            : "unidades vendidas"}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </Tarjeta>

            {/* Desglose por categoría */}
            <Tarjeta
              titulo="Estadísticas por categoría"
              Icono={PieChart}
              colorIcono="text-purple-600"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {categoriasVisibles(datos.por_categoria).map((categoria) => {
                  const valores = datos.por_categoria[categoria.clave] ?? {
                    total: 0,
                    en_stock: 0,
                    agotados: 0,
                  };

                  return (
                    <div
                      key={categoria.clave}
                      className={`p-4 border rounded-lg ${categoria.caja}`}
                    >
                      <h4 className={`font-semibold mb-3 ${categoria.titulo}`}>
                        {categoria.etiqueta}
                      </h4>
                      {cargandoInicial ? (
                        <FilasCargando filas={3} alto="h-5" />
                      ) : (
                        <dl className="space-y-2">
                          <div className="flex justify-between">
                            <dt className="text-slate-600">Total:</dt>
                            <dd className="font-medium">{valores.total}</dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-slate-600">Con stock:</dt>
                            <dd className="font-medium text-green-600">
                              {valores.en_stock}
                            </dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-slate-600">Agotados:</dt>
                            <dd className="font-medium text-red-600">
                              {valores.agotados}
                            </dd>
                          </div>
                        </dl>
                      )}
                    </div>
                  );
                })}
              </div>
            </Tarjeta>
          </>
        )}
      </div>
    </>
  );
}

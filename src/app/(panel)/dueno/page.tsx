"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AccionesTopbar } from "@/components/CabeceraPanel";
import { Skeleton } from "@/components/Skeleton";
import { useSesion } from "@/hooks/useSesion";
import { EnlaceReservas } from "@/components/EnlaceReservas";
import { api, mensajeDeError } from "@/lib/cliente-api";
import { formatearMoneda } from "@/lib/moneda";
import { hoyEn } from "@/lib/fechas";

/*
 * Home del dueño. Port de src/DuenoPanel.jsx.
 *
 * Dos correcciones respecto del original:
 *   - La fecha por defecto salía de new Date().toLocaleDateString('fr-CA'), o
 *     sea la zona horaria del dispositivo. Acá sale de la zona del hotel: un
 *     dueño mirando el cierre del día desde otro huso veía el día equivocado.
 *   - El original nunca volvía a poner `cargando` en true, así que del segundo
 *     pedido en adelante mostraba los números del día anterior mientras cargaba
 *     el nuevo, sin ninguna señal. Acá cada cambio de fecha vuelve al esqueleto.
 *
 * Y el error deja de ser un toast genérico: si /api/resumen-dia falla se muestra
 * el mensaje que devolvió la API, con un botón para reintentar.
 */

type ResumenDia = {
  /** Ojo: son IMPORTES, no cantidades. Suma de total_estadia de los check-in. */
  total_reservas: number;
  total_pedidos: number;
  total_gastos: number;
  balance: number;
};

const RESUMEN_VACIO: ResumenDia = {
  total_reservas: 0,
  total_pedidos: 0,
  total_gastos: 0,
  balance: 0,
};

type Modulo = { titulo: string; descripcion: string; icono: string; ruta: string };

const MODULOS: readonly Modulo[] = [
  {
    titulo: "Ver Analytics",
    descripcion: "Reportes y gráficos de rendimiento",
    icono: "bar_chart",
    ruta: "/analytics",
  },
  {
    titulo: "Configurar Precios",
    descripcion: "Gestionar tarifas de habitaciones",
    icono: "sell",
    ruta: "/configuracion-precios",
  },
  {
    titulo: "Ver Reservas",
    descripcion: "Gestionar reservas del hotel",
    icono: "event_note",
    ruta: "/ver-reservas",
  },
  {
    titulo: "Ver Pedidos",
    descripcion: "Pedidos del restobar y room service",
    icono: "local_cafe",
    ruta: "/ver-pedidos",
  },
  {
    titulo: "Registrar Gasto",
    descripcion: "Controlar gastos operativos",
    icono: "payments",
    ruta: "/registrar-gasto",
  },
  {
    titulo: "Actividades",
    descripcion: "Gestionar tareas del hotel",
    icono: "local_activity",
    ruta: "/actividades",
  },
  {
    titulo: "Control de Stock",
    descripcion: "Inventario de bebidas y productos",
    icono: "inventory_2",
    ruta: "/stock",
  },
  {
    titulo: "Dashboard de Stock",
    descripcion: "Estadísticas del inventario",
    icono: "bar_chart",
    ruta: "/dashboard-stock",
  },
  {
    titulo: "Habitaciones",
    descripcion: "Gestionar habitaciones del hotel",
    icono: "bed",
    ruta: "/agregar-habitacion",
  },
  {
    titulo: "Clientes",
    descripcion: "Base de datos de clientes",
    icono: "people",
    ruta: "/registrar-cliente",
  },
];

export default function PanelDueño() {
  const { hotel } = useSesion();
  const [fecha, setFecha] = useState<string | null>(null);
  const [resumen, setResumen] = useState<ResumenDia | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // La fecha depende de la zona del hotel, que llega con la sesión. Arrancar en
  // null (y no con la fecha del dispositivo) evita además que el HTML del
  // servidor y el del navegador difieran en el input.
  useEffect(() => {
    if (hotel && fecha === null) setFecha(hoyEn(hotel.zonaHoraria));
  }, [hotel, fecha]);

  const cargar = useCallback(async (dia: string) => {
    setCargando(true);
    setError(null);
    try {
      setResumen(await api.get<ResumenDia>("/api/resumen-dia", { fecha: dia }));
    } catch (e) {
      setResumen(null);
      setError(mensajeDeError(e, "No se pudo cargar el resumen del día"));
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (fecha) void cargar(fecha);
  }, [fecha, cargar]);

  const datos = resumen ?? RESUMEN_VACIO;
  const balancePositivo = datos.balance >= 0;
  const moneda = hotel?.moneda ?? "ARS";

  const tarjetas = [
    {
      titulo: "Ingresos Reservas",
      valor: datos.total_reservas,
      icono: "bed",
      color: "text-blue-600",
      fondo: "bg-blue-50",
    },
    {
      titulo: "Ingresos Restobar",
      valor: datos.total_pedidos,
      icono: "local_cafe",
      color: "text-violet-600",
      fondo: "bg-violet-50",
    },
    {
      titulo: "Gastos Operativos",
      valor: datos.total_gastos,
      icono: "payments",
      color: "text-red-600",
      fondo: "bg-red-50",
    },
    {
      titulo: "Balance del Día",
      valor: datos.balance,
      icono: balancePositivo ? "trending_up" : "trending_down",
      color: balancePositivo ? "text-emerald-600" : "text-red-600",
      fondo: balancePositivo ? "bg-emerald-50" : "bg-red-50",
    },
  ];

  const esperando = cargando || fecha === null;
  const sinMovimientos =
    !esperando &&
    !error &&
    resumen !== null &&
    resumen.total_reservas === 0 &&
    resumen.total_pedidos === 0 &&
    resumen.total_gastos === 0;

  return (
    <>
      <AccionesTopbar>
        <label
          htmlFor="fecha-resumen"
          className="text-xs font-semibold text-on-surface-variant uppercase tracking-wide"
        >
          Fecha:
        </label>
        <input
          id="fecha-resumen"
          type="date"
          value={fecha ?? ""}
          disabled={fecha === null}
          // Vaciar el campo se ignora: /api/resumen-dia exige fecha y sin ella
          // la pantalla no tiene nada que mostrar.
          onChange={(e) => {
            if (e.target.value) setFecha(e.target.value);
          }}
          className="px-3 py-1.5 border border-outline-variant rounded-xl text-sm bg-surface-container-low focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-50"
        />
      </AccionesTopbar>

      <div className="space-y-8 max-w-7xl mx-auto">
        {error && (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center gap-3 bg-error-container border border-error/20 text-on-error-container rounded-xl px-4 py-3"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              error
            </span>
            <span className="text-sm font-medium flex-1">{error}</span>
            <button
              type="button"
              onClick={() => {
                if (fecha) void cargar(fecha);
              }}
              className="self-start sm:self-auto bg-white/60 hover:bg-white text-on-error-container font-semibold text-xs px-3 py-1.5 rounded-lg transition-colors"
            >
              Reintentar
            </button>
          </div>
        )}

        {/*
          Arriba de los números, no abajo: es lo primero que ve el dueño
          después de registrarse, y en ese momento lo único que tiene para
          hacer es compartir esta dirección. Cuando el hotel ya está andando
          pasa a ser una tarjeta más, que es el costo aceptable de que el
          primer día esté donde tiene que estar.
        */}
        {hotel && <EnlaceReservas url={hotel.urlReservas} />}

        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {tarjetas.map((tarjeta) => (
            <div
              key={tarjeta.titulo}
              className="bg-surface-container-lowest border border-outline-variant rounded-xl p-6 flex flex-col gap-4"
            >
              <div className="flex justify-between items-start">
                <div className={`p-3 ${tarjeta.fondo} rounded-xl`}>
                  <span
                    className={`material-symbols-outlined text-[24px] ${tarjeta.color}`}
                    aria-hidden="true"
                  >
                    {tarjeta.icono}
                  </span>
                </div>
              </div>
              <div>
                <p className="text-on-surface-variant text-sm font-medium">{tarjeta.titulo}</p>
                {esperando ? (
                  <Skeleton className="h-8 w-28 mt-1" redondeo="rounded-lg" />
                ) : (
                  <h4
                    className={`text-2xl font-extrabold tracking-tighter ${tarjeta.color} mt-1`}
                  >
                    {formatearMoneda(tarjeta.valor, moneda)}
                  </h4>
                )}
              </div>
            </div>
          ))}
        </section>

        {sinMovimientos && (
          <p className="flex items-center gap-2 text-sm text-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              info
            </span>
            Todavía no hay reservas, pedidos cobrados ni gastos cargados para este día.
          </p>
        )}

        <section>
          <h3 className="text-base font-bold tracking-tight text-on-surface mb-5">
            Módulos del Sistema
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {MODULOS.map((modulo) => (
              <Link
                key={modulo.ruta}
                href={modulo.ruta}
                className="group bg-surface-container-lowest border border-outline-variant p-6 rounded-xl hover:shadow-lg hover:shadow-blue-900/5 transition-all duration-300 flex flex-col gap-4 text-left"
              >
                <div className="flex justify-between items-start">
                  <div className="w-12 h-12 bg-primary-container rounded-xl flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                    <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                      {modulo.icono}
                    </span>
                  </div>
                  <span
                    className="material-symbols-outlined text-outline group-hover:text-primary transition-colors text-[20px]"
                    aria-hidden="true"
                  >
                    chevron_right
                  </span>
                </div>
                <div>
                  <h4 className="font-bold text-on-surface text-sm">{modulo.titulo}</h4>
                  <p className="text-xs text-on-surface-variant mt-1 leading-relaxed">
                    {modulo.descripcion}
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

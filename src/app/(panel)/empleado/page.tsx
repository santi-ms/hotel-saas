"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSesion } from "@/hooks/useSesion";
import { partesEn } from "@/lib/fechas";

/*
 * Home del empleado. Port de src/EmpleadoPanel.jsx.
 *
 * No pega a ningún endpoint: es puramente navegacional. Lo único vivo es el
 * reloj que refresca el saludo cada minuto.
 *
 * El saludo y la fecha se calculan en la zona horaria del hotel, no en la del
 * dispositivo. La recepción puede tener una tablet con el huso mal puesto y no
 * hay razón para que eso cambie lo que dice la pantalla.
 *
 * `ahora` arranca en null y se completa después del montaje: si se inicializara
 * con new Date() el servidor y el navegador renderizarían horas distintas y
 * React tiraría un error de hidratación.
 */

type Acceso = { titulo: string; descripcion: string; icono: string; ruta: string };

const MODULOS: readonly Acceso[] = [
  {
    titulo: "Reservas del Día",
    descripcion: "Consulta y gestiona las llegadas de hoy.",
    icono: "calendar_today",
    ruta: "/reservas-dia",
  },
  {
    titulo: "Registrar Pedido",
    descripcion: "Carga consumos de bar y restaurante.",
    icono: "receipt_long",
    ruta: "/registrar-pedido",
  },
  {
    titulo: "Lista de Precios",
    descripcion: "Consulta tarifas de habitaciones.",
    icono: "sell",
    ruta: "/configuracion-precios",
  },
  {
    titulo: "Registrar Gasto",
    descripcion: "Control de egresos y facturas.",
    icono: "payments",
    ruta: "/registrar-gasto",
  },
  {
    titulo: "Ver Reservas",
    descripcion: "Calendario general de ocupación.",
    icono: "event_note",
    ruta: "/ver-reservas",
  },
  {
    titulo: "Actividades",
    descripcion: "Gestiona tareas y actividades del hotel.",
    icono: "local_activity",
    ruta: "/actividades",
  },
  {
    titulo: "Control de Stock",
    descripcion: "Inventario de insumos y limpieza.",
    icono: "inventory_2",
    ruta: "/stock",
  },
];

const ACCIONES_RAPIDAS: readonly { etiqueta: string; icono: string; ruta: string }[] = [
  { etiqueta: "Nueva Reserva", icono: "add", ruta: "/reservas-dia" },
  { etiqueta: "Nuevo Pedido", icono: "receipt_long", ruta: "/registrar-pedido" },
  { etiqueta: "Registrar Gasto", icono: "payments", ruta: "/registrar-gasto" },
  { etiqueta: "Ver Stock", icono: "inventory_2", ruta: "/stock" },
];

function saludoPara(hora: number): string {
  if (hora < 12) return "Buenos días";
  if (hora < 19) return "Buenas tardes";
  return "Buenas noches";
}

export default function PanelEmpleado() {
  const { hotel } = useSesion();
  const [ahora, setAhora] = useState<Date | null>(null);

  useEffect(() => {
    setAhora(new Date());
    const reloj = setInterval(() => setAhora(new Date()), 60_000);
    return () => clearInterval(reloj);
  }, []);

  const zona = hotel?.zonaHoraria ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  const saludo = ahora ? saludoPara(partesEn(ahora, zona).hora) : null;
  const fechaLarga = ahora
    ? new Intl.DateTimeFormat("es-AR", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
        timeZone: zona,
      }).format(ahora)
    : null;

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <section className="bg-primary-container rounded-xl p-8 relative overflow-hidden shadow-xl shadow-blue-900/10">
        <div className="relative z-10">
          {saludo ? (
            <h3 className="text-white text-2xl font-extrabold tracking-tight mb-1">
              {saludo}, bienvenido al sistema
            </h3>
          ) : (
            <div className="h-8 w-80 max-w-full bg-white/20 rounded-lg animate-pulse mb-1" />
          )}
          {fechaLarga ? (
            <p className="text-blue-100 text-sm capitalize">{fechaLarga}</p>
          ) : (
            <div className="h-4 w-56 max-w-full bg-white/15 rounded-lg animate-pulse mt-2" />
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/reservas-dia"
              className="bg-white text-primary-container px-5 py-2 rounded-xl font-bold text-sm hover:bg-blue-50 transition-colors"
            >
              Ver Reservas de Hoy
            </Link>
            <Link
              href="/registrar-pedido"
              className="bg-blue-500/20 text-white border border-white/20 px-5 py-2 rounded-xl font-bold text-sm hover:bg-blue-500/30 transition-colors"
            >
              Nuevo Pedido
            </Link>
          </div>
        </div>
        <div className="absolute right-[-10%] top-[-50%] w-96 h-96 bg-white/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute right-[10%] bottom-[-30%] w-64 h-64 bg-blue-400/20 rounded-full blur-2xl pointer-events-none" />
      </section>

      <section>
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-base font-bold tracking-tight text-on-surface">Accesos Rápidos</h3>
        </div>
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

      <section>
        <h3 className="text-base font-bold tracking-tight text-on-surface mb-4">
          Acciones Rápidas
        </h3>
        <div className="flex flex-wrap gap-3">
          {ACCIONES_RAPIDAS.map((accion) => (
            <Link
              key={accion.etiqueta}
              href={accion.ruta}
              className="flex items-center gap-2 bg-surface-container-low hover:bg-surface-container-high text-on-surface font-semibold px-4 py-2.5 rounded-full transition-all border border-transparent hover:border-outline-variant text-sm"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {accion.icono}
              </span>
              <span>{accion.etiqueta}</span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

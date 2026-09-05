"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Sidebar from "@/components/Sidebar";
import AvisoSuscripcion from "@/components/AvisoSuscripcion";
import { ContextoPanel, ID_ACCIONES_TOPBAR } from "@/components/CabeceraPanel";
import { useSesion } from "@/hooks/useSesion";

/*
 * Shell del panel. Port de components/Layout/AppLayout.jsx.
 *
 * El título de la barra sale de la ruta (mapa TITULOS) en vez de llegar por
 * prop como en el original: así se resuelve en el mismo render que el resto del
 * shell y no hay un parpadeo con el título vacío. Una pantalla con título
 * dinámico lo pisa con useTituloPanel(); los controles de la barra los inyecta
 * con <AccionesTopbar> (los dos en @/components/CabeceraPanel).
 *
 * El rol ya no se decodifica del JWT en el navegador: viene de
 * GET /api/auth/sesion vía useSesion(). Y no hay ningún gate de permisos acá:
 * eso lo hace src/proxy.ts en el edge, antes de que esto se renderice.
 */

const TITULOS: Record<string, string> = {
  "/dueno": "Panel Ejecutivo",
  "/empleado": "Dashboard",
  "/reservas-dia": "Reservas del Día",
  "/ver-reservas": "Ver Reservas",
  "/registrar-pedido": "Registrar Pedido",
  "/ver-pedidos": "Ver Pedidos",
  "/configuracion-precios": "Lista de Precios",
  "/stock": "Control de Stock",
  "/dashboard-stock": "Dashboard de Stock",
  "/registrar-gasto": "Registrar Gasto",
  "/registrar-cliente": "Clientes",
  "/actividades": "Actividades",
  "/agregar-habitacion": "Habitaciones",
  "/analytics": "Analytics",
  "/usuarios": "Usuarios",
  "/chatbot": "Chatbot de WhatsApp",
  "/configuracion": "Configuración del Hotel",
  "/suscripcion": "Suscripción",
};

export default function LayoutPanel({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { cargando, usuario, hotel, cerrarSesion } = useSesion();

  const [abierto, setAbierto] = useState(false);
  const [tituloPisado, setTituloPisado] = useState<string | null>(null);

  const cerrarCajon = useCallback(() => setAbierto(false), []);

  // El click en un item ya cierra el cajón, pero también se navega con el botón
  // "atrás" del navegador, y ahí no pasa por ningún onClick.
  useEffect(() => {
    setAbierto(false);
  }, [pathname]);

  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [abierto]);

  const valorContexto = useMemo(() => ({ fijarTitulo: setTituloPisado }), []);

  const titulo = tituloPisado ?? TITULOS[pathname] ?? "";

  /*
   * Sin sesión y sin estar cargando: o venció la cookie (y cliente-api ya mandó
   * el navegador a /login) o el pedido de sesión falló por red. En los dos casos
   * mostrar el shell vacío confunde más que un cartel.
   */
  if (!cargando && !usuario) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface p-6">
        <div className="max-w-sm text-center">
          <span
            className="material-symbols-outlined text-[40px] text-outline"
            aria-hidden="true"
          >
            lock
          </span>
          <h2 className="mt-3 text-lg font-bold tracking-tight text-on-surface">
            No pudimos verificar tu sesión
          </h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Puede que haya vencido o que se haya cortado la conexión.
          </p>
          <Link
            href="/login"
            className="mt-6 inline-flex items-center gap-2 bg-primary-container hover:bg-primary text-white font-bold text-sm px-5 py-2.5 rounded-xl transition-colors"
          >
            Volver a iniciar sesión
          </Link>
        </div>
      </div>
    );
  }

  return (
    <ContextoPanel.Provider value={valorContexto}>
      <div className="flex min-h-screen bg-surface">
        {/* Fondo oscurecido del cajón (solo mobile) */}
        {abierto && (
          <div
            className="fixed inset-0 z-30 bg-black/50 md:hidden"
            onClick={cerrarCajon}
            aria-hidden="true"
          />
        )}

        <Sidebar
          rol={usuario?.rol ?? "empleado"}
          abierto={abierto}
          alCerrar={cerrarCajon}
          alCerrarSesion={cerrarSesion}
          nombreHotel={hotel?.nombre}
          cargando={cargando}
        />

        <div className="md:ml-64 flex-1 flex flex-col min-h-screen">
          <header className="w-full h-16 sticky top-0 z-10 bg-surface-container-lowest border-b border-outline-variant/30 flex justify-between items-center px-4 md:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                className="md:hidden p-2 rounded-lg hover:bg-surface-container-high transition-colors"
                onClick={() => setAbierto(true)}
                aria-label="Abrir menú"
                aria-controls="menu-lateral"
                aria-expanded={abierto}
              >
                <span
                  className="material-symbols-outlined text-on-surface text-[22px]"
                  aria-hidden="true"
                >
                  menu
                </span>
              </button>
              <h2 className="text-lg md:text-xl font-bold tracking-tight text-on-surface truncate">
                {titulo}
              </h2>
            </div>
            {/* Hueco donde <AccionesTopbar> deposita los controles de la página */}
            <div id={ID_ACCIONES_TOPBAR} className="flex items-center gap-2 md:gap-3" />
          </header>

          {/*
           * Va acá, entre la barra de arriba y el contenido, y en el layout y
           * no en cada pantalla por dos motivos: es el único lugar que está
           * montado siempre —así el aviso de solo lectura aparece en las 15
           * pantallas sin tener que acordarse— y es el puente por el que el
           * 402 de cliente-api llega a un toast, que no puede vivir en un
           * módulo sin componente. Sin esto el hotel suspendido no ve NINGUNA
           * explicación en pantalla de por qué no puede guardar.
           */}
          <AvisoSuscripcion />

          <main className="flex-1 p-4 md:p-8">{children}</main>

          <footer className="px-4 md:px-8 py-4 text-on-surface-variant text-xs flex flex-col md:flex-row justify-between items-center gap-1 bg-surface-container-lowest border-t border-outline-variant/10">
            <span className="font-semibold text-on-surface">{hotel?.nombre ?? ""}</span>
            <span>© {new Date().getFullYear()} · Sistema de gestión hotelera</span>
          </footer>
        </div>
      </div>
    </ContextoPanel.Provider>
  );
}

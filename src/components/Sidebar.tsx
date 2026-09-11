"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

/*
 * Navegación lateral. Port de components/Layout/Sidebar.jsx.
 *
 * Dos diferencias con el original, ninguna cosmética:
 *   - Los items eran <button onClick={navigate(path)}>. Acá son <Link>, así se
 *     conservan el prefetch, el click derecho, "abrir en pestaña nueva" y el
 *     estado de foco del navegador.
 *   - El rol ya no sale de decodificar el JWT en el navegador: lo baja el
 *     layout desde useSesion() y llega por prop.
 *
 * Los iconos son ligaduras de Material Symbols Outlined, no de lucide-react.
 * La fuente se carga en el layout raíz. Cambiar a lucide cambiaría el aspecto
 * de toda la navegación, así que no se toca.
 *
 * Las listas de items y las clases viven en ./navegacion-panel.ts, que es un
 * módulo sin "use client": la réplica del panel de la landing las importa
 * desde un server component. Ver el comentario de ese archivo.
 */

import {
  CLASES_ACTIVO,
  CLASES_INACTIVO,
  CLASES_ITEM,
  ITEMS_DUEÑO,
  ITEMS_EMPLEADO,
  type RolUsuario,
} from "./navegacion-panel";

export type { RolUsuario } from "./navegacion-panel";

function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return "H";
  return palabras
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

export type PropsSidebar = {
  /** Menú a mostrar. Cualquier valor distinto de "dueño" cae en el de empleado. */
  rol: RolUsuario;
  /** Cajón abierto en mobile. En md+ el sidebar está siempre visible. */
  abierto: boolean;
  /** Se llama al tocar la X, el fondo oscurecido o cualquier item del menú. */
  alCerrar: () => void;
  /** POST /api/auth/logout y después a /login. */
  alCerrarSesion: () => void | Promise<void>;
  /** Nombre del hotel para la marca. Si falta se muestra un placeholder. */
  nombreHotel?: string;
  /** Mientras la sesión no llegó no se sabe qué menú corresponde. */
  cargando?: boolean;
};

export default function Sidebar({
  rol,
  abierto,
  alCerrar,
  alCerrarSesion,
  nombreHotel,
  cargando = false,
}: PropsSidebar) {
  const pathname = usePathname();
  const [cerrandoSesion, setCerrandoSesion] = useState(false);

  const items = rol === "dueño" ? ITEMS_DUEÑO : ITEMS_EMPLEADO;

  const cerrarSesion = async () => {
    setCerrandoSesion(true);
    try {
      await alCerrarSesion();
    } finally {
      setCerrandoSesion(false);
    }
  };

  return (
    <aside
      id="menu-lateral"
      className={`h-screen w-64 fixed left-0 top-0 flex flex-col bg-sidebar text-sm font-medium z-40 transition-transform duration-300 ease-in-out md:translate-x-0 ${
        abierto ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      <div className="flex flex-col h-full py-4 px-4">
        {/* Marca + cierre del cajón en mobile */}
        <div className="flex items-center justify-between px-2 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 bg-primary-container flex items-center justify-center rounded-xl shadow-lg flex-shrink-0">
              <span className="text-white font-extrabold text-base tracking-tighter">
                {nombreHotel ? iniciales(nombreHotel) : "··"}
              </span>
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight text-white leading-tight truncate">
                {nombreHotel ?? " "}
              </h1>
            </div>
          </div>
          <button
            type="button"
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            onClick={alCerrar}
            aria-label="Cerrar menú"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/*
         * La barra de desplazamiento es fina y del color del fondo, no está
         * oculta. Con las 17 entradas del menú del dueño entra entera en una
         * pantalla de 768 y no se ve ninguna barra; en pantallas más bajas
         * aparece una barra fina y oscura.
         *
         * Ocultarla del todo era peor: los últimos ítems quedaban invisibles
         * sin ninguna señal de que hubiera más abajo.
         *
         * Las reglas ::-webkit-scrollbar son para navegadores sin
         * scrollbar-width. Donde las dos existen (Chrome actual) manda
         * scrollbar-width y la barra sale de ~10px, no de los 4 del w-1.
         */}
        <nav className="flex-1 space-y-0.5 overflow-y-auto
            [scrollbar-width:thin] [scrollbar-color:rgb(51_65_85)_transparent]
            [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-track]:bg-transparent
            [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-700"
          aria-label="Secciones del sistema">
          {cargando
            ? /* El menú de dueño y el de empleado son distintos: mostrar uno y
                 cambiarlo cuando llega la sesión haría saltar la navegación. */
              Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 px-4 h-[34px]">
                  <div className="w-5 h-5 rounded bg-slate-800 animate-pulse" />
                  <div className="h-3 w-24 rounded bg-slate-800 animate-pulse" />
                </div>
              ))
            : items.map((item, i) => {
                // Igualdad exacta, igual que el original: no hay subrutas.
                const activo = pathname === item.ruta;
                const abreGrupo =
                  item.grupo === "cuenta" && items[i - 1]?.grupo !== "cuenta";
                // El bloque de cuenta va más apretado y con el icono más
                // chico: son pantallas que el dueño toca una vez al empezar
                // y casi nunca más, y con 17 entradas el menú deja de
                // entrar en una pantalla de portátil.
                const deCuenta = item.grupo === "cuenta";
                return (
                  <Link
                    key={item.ruta}
                    href={item.ruta}
                    onClick={alCerrar}
                    aria-current={activo ? "page" : undefined}
                    className={
                      `${CLASES_ITEM} ${activo ? CLASES_ACTIVO : CLASES_INACTIVO}` +
                      (deCuenta ? " text-[13px]" : "") +
                      (abreGrupo ? " mt-2 border-t border-slate-800/50 pt-3" : "")
                    }
                  >
                    <span
                      className={`material-symbols-outlined leading-none ${deCuenta ? "text-[18px]" : "text-[20px]"}`}
                      aria-hidden="true"
                    >
                      {item.icono}
                    </span>
                    <span>{item.etiqueta}</span>
                  </Link>
                );
              })}
        </nav>

        <div className="mt-auto pt-4 border-t border-slate-800/50">
          <button
            type="button"
            onClick={cerrarSesion}
            disabled={cerrandoSesion}
            className={`${CLASES_ITEM} ${CLASES_INACTIVO} disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              logout
            </span>
            <span>{cerrandoSesion ? "Cerrando sesión…" : "Cerrar Sesión"}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}

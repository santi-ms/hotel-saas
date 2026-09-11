"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { DIAS_PRUEBA } from "@/lib/plan";
import { MARCA } from "@/lib/marca";

/*
 * Barra superior, sobre la noche.
 *
 * No es sticky a propósito. La página entera es una ficha técnica: entra en
 * pocas pantallas y el precio está arriba de todo, así que una barra que
 * persigue al lector todo el scroll le roba altura sin darle nada. Si algún día
 * la página se alarga, esa decisión se revisa.
 *
 * El "— gestión hotelera" al lado de la marca no es decorativo: alguien que
 * cae de una búsqueda tiene que saber qué es esto antes de leer el titular.
 */

const SECCIONES = [
  { texto: "Funciones", href: "#funciones" },
  { texto: "Precio", href: "#precio" },
  { texto: "Preguntas", href: "#preguntas" },
];

export function EncabezadoLanding() {
  const [abierto, setAbierto] = useState(false);

  return (
    <header
      className="entra"
      style={{
        background: "var(--noche)",
        borderBottom: "1px solid var(--borde-noche-suave)",
      }}
    >
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 h-[60px] flex items-center justify-between gap-6">
        <Link href="/" className="shrink-0">
          <span
            className="text-base font-bold tracking-[-0.02em]"
            style={{ color: "var(--sobre-noche)" }}
          >
            {MARCA}{" "}
            <span
              className="font-normal"
              style={{ color: "var(--sobre-noche-tenue)" }}
            >
              — gestión hotelera
            </span>
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium">
          {SECCIONES.map((s) => (
            <a
              key={s.href}
              href={s.href}
              style={{ color: "var(--nav-noche)" }}
              className="hover:text-white"
            >
              {s.texto}
            </a>
          ))}
          <Link
            href="/login"
            style={{ color: "var(--nav-noche)" }}
            className="hover:text-white"
          >
            Ingresar
          </Link>
          <Link
            href="/registro"
            className="font-bold"
            style={{ color: "var(--turquesa)" }}
          >
            Probar {DIAS_PRUEBA} días →
          </Link>
        </nav>

        <button
          type="button"
          className="md:hidden p-1.5 rounded-lg"
          style={{ color: "var(--nav-noche)" }}
          onClick={() => setAbierto((v) => !v)}
          aria-expanded={abierto}
          aria-controls="menu-landing"
          aria-label={abierto ? "Cerrar menú" : "Abrir menú"}
        >
          {abierto ? (
            <X className="w-5 h-5" aria-hidden="true" />
          ) : (
            <Menu className="w-5 h-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {abierto ? (
        <nav
          id="menu-landing"
          className="md:hidden px-6 pb-5 flex flex-col gap-1 text-[15px]"
          style={{ borderTop: "1px solid var(--borde-noche-suave)" }}
        >
          {SECCIONES.map((s) => (
            <a
              key={s.href}
              href={s.href}
              className="py-2.5"
              style={{ color: "var(--nav-noche)" }}
              onClick={() => setAbierto(false)}
            >
              {s.texto}
            </a>
          ))}
          <Link
            href="/login"
            className="py-2.5"
            style={{ color: "var(--nav-noche)" }}
            onClick={() => setAbierto(false)}
          >
            Ingresar
          </Link>
          <Link
            href="/registro"
            className="py-2.5 font-bold"
            style={{ color: "var(--turquesa)" }}
            onClick={() => setAbierto(false)}
          >
            Probar {DIAS_PRUEBA} días →
          </Link>
        </nav>
      ) : null}
    </header>
  );
}

export default EncabezadoLanding;

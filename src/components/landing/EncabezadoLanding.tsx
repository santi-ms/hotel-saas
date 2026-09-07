"use client";

import { useState } from "react";
import Link from "next/link";
import { DIAS_PRUEBA } from "@/lib/plan";
import { Hotel, Menu, X } from "lucide-react";
import { MARCA } from "@/lib/marca";
/*
 * Cabecera de la landing. Es la única pieza de esta pantalla con estado: el
 * menú de mobile se abre y se cierra a mano, así que no puede ser parte del
 * server component de la página.
 *
 * Los links de sección (#funciones, #precio, #preguntas) son anclas simples:
 * no hace falta scroll-spy ni nada más fino para una sola pantalla de venta.
 */

const ENLACES = [
  { href: "#funciones", etiqueta: "Funciones" },
  { href: "#precio", etiqueta: "Precio" },
  { href: "#preguntas", etiqueta: "Preguntas frecuentes" },
] as const;

export function EncabezadoLanding() {
  const [abierto, setAbierto] = useState(false);

  return (
    <header className="sticky top-0 z-50 bg-surface-container-lowest/90 backdrop-blur border-b border-outline-variant">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 bg-primary-container rounded-xl flex items-center justify-center">
            <Hotel className="w-5 h-5 text-white" aria-hidden="true" />
          </div>
          <span className="font-extrabold text-on-surface tracking-tight">
            {MARCA}
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-8">
          {ENLACES.map((e) => (
            <a
              key={e.href}
              href={e.href}
              className="text-sm font-medium text-on-surface-variant hover:text-on-surface transition-colors"
            >
              {e.etiqueta}
            </a>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          <Link
            href="/login"
            className="text-sm font-semibold text-on-surface-variant hover:text-on-surface transition-colors px-3 py-2"
          >
            Ingresar
          </Link>
          <Link
            href="/registro"
            className="text-sm font-bold text-white bg-primary-container hover:bg-primary rounded-xl px-4 py-2.5 transition-colors shadow-sm"
          >
            Probar {DIAS_PRUEBA} días gratis
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setAbierto((v) => !v)}
          aria-label={abierto ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={abierto}
          className="md:hidden p-2 -mr-2 text-on-surface-variant"
        >
          {abierto ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {abierto && (
        <nav className="md:hidden border-t border-outline-variant bg-surface-container-lowest px-4 sm:px-6 py-4 flex flex-col gap-1">
          {ENLACES.map((e) => (
            <a
              key={e.href}
              href={e.href}
              onClick={() => setAbierto(false)}
              className="py-2.5 text-sm font-medium text-on-surface-variant"
            >
              {e.etiqueta}
            </a>
          ))}
          <div className="flex flex-col gap-2 pt-3 mt-2 border-t border-outline-variant">
            <Link
              href="/login"
              className="text-center text-sm font-semibold text-on-surface-variant py-2.5 rounded-xl border border-outline-variant"
            >
              Ingresar
            </Link>
            <Link
              href="/registro"
              className="text-center text-sm font-bold text-white bg-primary-container rounded-xl py-2.5"
            >
              Probar {DIAS_PRUEBA} días gratis
            </Link>
          </div>
        </nav>
      )}
    </header>
  );
}

export default EncabezadoLanding;

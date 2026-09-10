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
    <header className="sticky top-0 z-50 bg-[var(--sistema)]/90 backdrop-blur border-b border-[var(--linea)]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 bg-[var(--noche)] rounded-xl flex items-center justify-center">
            <Hotel className="w-5 h-5 text-white" aria-hidden="true" />
          </div>
          <span className="font-extrabold text-[var(--tinta)] tracking-tight">
            {MARCA}
          </span>
        </Link>

        <nav className="hidden md:flex items-center gap-8">
          {ENLACES.map((e) => (
            <a
              key={e.href}
              href={e.href}
              className="text-sm font-medium text-[var(--tinta-media)] hover:text-[var(--tinta)] transition-colors"
            >
              {e.etiqueta}
            </a>
          ))}
        </nav>

        <div className="hidden md:flex items-center gap-3">
          <Link
            href="/login"
            className="text-sm font-semibold text-[var(--tinta-media)] hover:text-[var(--tinta)] transition-colors px-3 py-2"
          >
            Ingresar
          </Link>
          <Link
            href="/registro"
            className="text-sm font-bold text-white bg-[var(--noche)] hover:opacity-90 rounded-xl px-4 py-2.5 transition-colors shadow-sm"
          >
            Probar {DIAS_PRUEBA} días gratis
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setAbierto((v) => !v)}
          aria-label={abierto ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={abierto}
          className="md:hidden p-2 -mr-2 text-[var(--tinta-media)]"
        >
          {abierto ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
        </button>
      </div>

      {abierto && (
        <nav className="md:hidden border-t border-[var(--linea)] bg-[var(--sistema)] px-4 sm:px-6 py-4 flex flex-col gap-1">
          {ENLACES.map((e) => (
            <a
              key={e.href}
              href={e.href}
              onClick={() => setAbierto(false)}
              className="py-2.5 text-sm font-medium text-[var(--tinta-media)]"
            >
              {e.etiqueta}
            </a>
          ))}
          <div className="flex flex-col gap-2 pt-3 mt-2 border-t border-[var(--linea)]">
            <Link
              href="/login"
              className="text-center text-sm font-semibold text-[var(--tinta-media)] py-2.5 rounded-xl border border-[var(--linea)]"
            >
              Ingresar
            </Link>
            <Link
              href="/registro"
              className="text-center text-sm font-bold text-white bg-[var(--noche)] rounded-xl py-2.5"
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

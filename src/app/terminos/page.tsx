import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Hotel } from "lucide-react";

/*
 * Placeholder honesto. NO hay cláusulas legales inventadas acá: hasta que el
 * texto definitivo esté redactado (y revisado por quien corresponda), esta
 * pantalla se limita a decir eso mismo y a dejar un contacto real.
 *
 * La ruta está en PUBLICAS_INFORMATIVAS de src/proxy.ts: se ve sin sesión (que
 * es todo el punto — la lee quien todavía está evaluando contratar) y tampoco
 * rebota al panel a quien sí tiene sesión.
 */

export const metadata: Metadata = {
  title: "Términos y condiciones — Gestión Hotelera",
};

export default function Terminos() {
  return (
    <div className="min-h-screen bg-surface flex flex-col">
      <header className="border-b border-outline-variant">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-primary-container rounded-lg flex items-center justify-center">
              <Hotel className="w-4 h-4 text-white" aria-hidden="true" />
            </div>
            <span className="font-extrabold text-on-surface tracking-tight">
              Gestión Hotelera
            </span>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-1.5 text-sm font-medium text-on-surface-variant hover:text-on-surface transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Volver al inicio
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-3xl mx-auto px-4 sm:px-6 py-16 w-full">
        <h1 className="text-3xl font-extrabold text-on-surface tracking-tight mb-6">
          Términos y condiciones
        </h1>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 sm:p-8">
          <p className="text-on-surface leading-relaxed mb-4">
            Estamos preparando el texto definitivo de estos términos. Todavía
            no hay una versión final publicada acá.
          </p>
          <p className="text-on-surface-variant leading-relaxed">
            Si estás evaluando contratar el servicio y necesitás precisiones
            sobre las condiciones de uso antes de que esta página esté
            completa, escribinos directamente:
          </p>
          <a
            href="mailto:santinomartins539@gmail.com"
            className="inline-block mt-4 font-semibold text-primary-container hover:text-primary transition-colors"
          >
            santinomartins539@gmail.com
          </a>
        </div>
      </main>
    </div>
  );
}

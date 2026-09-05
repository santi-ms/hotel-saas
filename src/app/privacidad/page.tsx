import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Hotel } from "lucide-react";

/*
 * Mismo criterio que /terminos: placeholder honesto, sin cláusulas de
 * privacidad inventadas. Lo único verificable que se puede afirmar hoy sin
 * mentir es que cada hotel tiene sus datos aislados (RLS + withTenant, ver
 * src/db/index.ts) — el resto de la política todavía no está redactado.
 *
 * La ruta está en PUBLICAS_INFORMATIVAS de src/proxy.ts, igual que /terminos:
 * visible sin sesión y sin rebotar al panel a quien la tiene.
 */

export const metadata: Metadata = {
  title: "Privacidad — Gestión Hotelera",
};

export default function Privacidad() {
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
          Política de privacidad
        </h1>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 sm:p-8">
          <p className="text-on-surface leading-relaxed mb-4">
            Estamos preparando el texto definitivo de esta política. Todavía
            no hay una versión final publicada acá.
          </p>
          <p className="text-on-surface-variant leading-relaxed">
            Si necesitás detalles sobre cómo se guardan o se tratan los datos
            de tu hotel antes de que esta página esté completa, escribinos
            directamente:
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

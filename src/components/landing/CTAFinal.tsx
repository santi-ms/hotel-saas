import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { DIAS_PRUEBA } from "@/lib/plan";

/** Cierre de la venta, antes del pie. Un solo camino: /registro. */
export function CTAFinal() {
  return (
    <section className="bg-sidebar py-16 lg:py-20">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
        <h2 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight mb-4">
          Dejá de llevar el hotel a mano
        </h2>
        <p className="text-slate-300 text-lg mb-8">
          Creá tu cuenta ahora: {DIAS_PRUEBA} días gratis y sin tarjeta. En un rato
          ya tenés tus habitaciones cargadas.
        </p>
        <Link
          href="/registro"
          className="inline-flex items-center justify-center gap-2 bg-primary-container hover:bg-primary text-white font-bold py-3.5 px-8 rounded-xl transition-colors shadow-lg shadow-blue-900/30 text-sm"
        >
          Empezar prueba de {DIAS_PRUEBA} días
          <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

export default CTAFinal;

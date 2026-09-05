import Link from "next/link";
import { Check } from "lucide-react";

/*
 * Un solo plan, un solo precio. No hay niveles ni "consultar por volumen": eso
 * sería inventar algo que hoy no existe. Lo que sí se puede prometer sin
 * mentir es lo que ya está construido, así que la lista de abajo es la misma
 * de Funcionalidades.tsx, resumida.
 */

/*
 * Misma lista que Funcionalidades.tsx, resumida — y con la misma advertencia:
 * WhatsApp y las reservas desde el sitio del hotel necesitan una conexión
 * inicial (ver el comentario largo de Funcionalidades.tsx). Listarlos a secas
 * acá, debajo de "todo incluido", los hacía sonar como algo que ya viene
 * andando el día del alta.
 *
 * "Usuarios de recepción sin límite" sí es literal: POST /api/usuarios no tiene
 * ningún tope por hotel, y `hoteles.plan` (trial/basico/pro) no gatea nada hoy
 * — solo se lee en GET /api/auth/sesion para mostrarlo.
 */
const INCLUIDO = [
  "Reservas, calendario y señas",
  "Restobar con ticket térmico",
  "Stock, gastos y analítica",
  "Precios dinámicos por ocupación",
  "Chatbot de WhatsApp (requiere conexión)",
  "Reservas desde tu sitio web (requiere conexión)",
  "Usuarios de recepción sin límite",
];

export function PreciosLanding() {
  return (
    <section id="precio" className="bg-surface py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
        <h2 className="text-3xl sm:text-4xl font-extrabold text-on-surface tracking-tight mb-4">
          Un precio, todo incluido
        </h2>
        <p className="text-on-surface-variant text-lg leading-relaxed mb-12">
          Sin planes escalonados ni funciones que se destraban pagando más.
        </p>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-3xl p-8 sm:p-10 text-left shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6 mb-8 pb-8 border-b border-outline-variant">
            <div>
              <p className="text-sm font-semibold text-primary-container mb-1">
                Plan único, por hotel
              </p>
              <div className="flex items-baseline gap-2">
                <span className="text-5xl font-extrabold text-on-surface tracking-tight">
                  USD 30
                </span>
                <span className="text-on-surface-variant font-medium">/ mes</span>
              </div>
            </div>

            <Link
              href="/registro"
              className="inline-flex items-center justify-center bg-primary-container hover:bg-primary text-white font-bold py-3.5 px-7 rounded-xl transition-colors shadow-lg shadow-blue-900/10 text-sm whitespace-nowrap"
            >
              Empezar prueba gratis
            </Link>
          </div>

          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-3 mb-6">
            {INCLUIDO.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm text-on-surface">
                <Check className="w-4 h-4 text-primary-container mt-0.5 shrink-0" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>

          <p className="text-xs text-outline">
            Probás gratis sin cargar tarjeta. Si seguís, se cobra por
            suscripción mensual, por hotel. Sin permanencia mínima: si no te
            sirve, nos escribís y damos de baja tu cuenta.
          </p>
        </div>
      </div>
    </section>
  );
}

export default PreciosLanding;

import Link from "next/link";
import { Marcado } from "./Trazo";
import { Check } from "lucide-react";
import { formatearMoneda } from "@/lib/moneda";
import { DIAS_PRUEBA } from "@/lib/plan";
import { precioDeLista } from "@/lib/precio";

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
 * ningún tope por hotel. La columna `hoteles.plan` (trial/basico/pro) sigue en
 * el esquema pero ya no la lee ni la muestra nadie: no gateaba nada y nunca se
 * escribía, así que decía "trial" para siempre. Queda para borrar en una
 * migración; mientras tanto, que nadie construya encima.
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

/*
 * Server component: el precio se lee del servidor, no está escrito acá.
 *
 * Tenía "USD 30" a mano mientras el servidor cobraba 25.000 pesos. Nadie mintió
 * a propósito: son dos archivos distintos y nada obligaba a que coincidieran.
 * Leyéndolo de src/lib/precio.ts no pueden volver a separarse.
 *
 * MP_PRECIO_MENSUAL se lee al construir, no en cada visita, así que cambiarla
 * en Vercel exige un redeploy para que la landing muestre el número nuevo. Es
 * el mismo comportamiento que el resto de las variables del proyecto.
 */
export function PreciosLanding() {
  const precio = precioDeLista();

  return (
    <section id="precio" className="bg-[var(--sistema)] py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
        <h2 className="mano-titular mb-5">
          Un precio, <Marcado variante={3}>todo incluido</Marcado>
        </h2>
        <p className="text-[var(--tinta-media)] text-lg leading-relaxed mb-12">
          Sin planes escalonados ni funciones que se destraban pagando más.
        </p>

        <div className="bg-[var(--sistema)] border border-[var(--linea)] rounded-3xl p-8 sm:p-10 text-left shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6 mb-8 pb-8 border-b border-[var(--linea)]">
            <div>
              <p className="text-sm font-semibold text-[var(--tinta-ambar)] mb-1">
                Plan único, por hotel
              </p>
              {/*
               * Si MP_PRECIO_MENSUAL quedó mal cargada, precioDeLista()
               * devuelve null y acá NO se muestra ningún número. Un precio
               * inventado en la página pública es peor que no publicar
               * precio: alguien se anota esperando pagar X y se le debita Y.
               * Y tampoco se rompe la home por una variable mal puesta, que
               * es lo que pasaría si esto tirara una excepción.
               */}
              {precio ? (
                <div className="flex items-baseline gap-2">
                  <span className="text-5xl font-extrabold text-[var(--tinta)] tracking-tight">
                    {formatearMoneda(precio.monto, precio.moneda)}
                  </span>
                  <span className="text-[var(--tinta-media)] font-medium">
                    {precio.moneda} / mes
                  </span>
                </div>
              ) : (
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-extrabold text-[var(--tinta)] tracking-tight">
                    Consultanos
                  </span>
                </div>
              )}
            </div>

            <Link
              href="/registro"
              className="inline-flex items-center justify-center bg-[var(--noche)] hover:opacity-90 text-white font-bold py-3.5 px-7 rounded-xl transition-colors shadow-lg shadow-blue-900/10 text-sm whitespace-nowrap"
            >
              Empezar prueba de {DIAS_PRUEBA} días
            </Link>
          </div>

          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-3 mb-6">
            {INCLUIDO.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm text-[var(--tinta)]">
                <Check className="w-4 h-4 text-[var(--tinta-ambar)] mt-0.5 shrink-0" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>

          <p className="text-xs text-[var(--tinta-media)]">
            Probás {DIAS_PRUEBA} días gratis, sin cargar tarjeta. Si seguís, se cobra por
            suscripción mensual, por hotel. Sin permanencia mínima: si no te
            sirve, nos escribís y damos de baja tu cuenta.
          </p>
        </div>
      </div>
    </section>
  );
}

export default PreciosLanding;

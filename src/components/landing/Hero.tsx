import Link from "next/link";
import { DIAS_PRUEBA } from "@/lib/plan";
import { ArrowRight, BedDouble, CalendarCheck, ShieldCheck } from "lucide-react";

/*
 * El bloque de arriba de todo. Reusa el panel oscuro del login (bg-sidebar,
 * mismos círculos difuminados) para que la marca se sienta igual, pero acá el
 * mensaje es de venta: a quién sirve, qué resuelve y un solo camino, /registro.
 *
 * La tarjeta de la derecha es una maqueta ilustrativa del calendario del día
 * (hab./huésped/seña son de ejemplo), no una captura real ni datos de un
 * cliente. Se aclara en el propio texto de al lado para que no se confunda.
 */
export function Hero() {
  return (
    <section className="relative overflow-hidden bg-sidebar">
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-primary-container opacity-10 rounded-full blur-3xl -translate-y-1/2" />
      <div className="absolute bottom-0 right-0 w-96 h-96 bg-blue-500 opacity-5 rounded-full blur-3xl translate-x-1/3 translate-y-1/3" />

      <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-16 pb-20 lg:pt-24 lg:pb-28 grid lg:grid-cols-2 gap-14 items-center">
        <div>
          <div className="inline-flex items-center gap-2 bg-white/10 rounded-full px-3.5 py-1.5 text-xs font-semibold text-blue-200 mb-6">
            <BedDouble className="w-3.5 h-3.5" aria-hidden="true" />
            Para alojamientos de 10 a 30 habitaciones
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight leading-[1.1] mb-5">
            Gestioná tu hotel sin depender de nadie
          </h1>

          <p className="text-lg text-slate-300 leading-relaxed mb-8 max-w-lg">
            Reservas, restobar, stock, gastos y precios en un solo sistema. Te
            registrás vos mismo, cargás tu hotel y empezás a usarlo hoy — sin
            llamarnos por teléfono para que te lo instalemos.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 mb-6">
            <Link
              href="/registro"
              className="inline-flex items-center justify-center gap-2 bg-primary-container hover:bg-primary text-white font-bold py-3.5 px-7 rounded-xl transition-colors shadow-lg shadow-blue-900/30 text-sm"
            >
              Empezar prueba de {DIAS_PRUEBA} días
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 text-white font-semibold py-3.5 px-7 rounded-xl border border-white/15 transition-colors text-sm"
            >
              Ya tengo una cuenta
            </Link>
          </div>

          <div className="flex items-center gap-2 text-sm text-slate-400">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
            Gratis y sin tarjeta de crédito. Los datos de tu hotel están separados
            de los de cualquier otro.
          </div>
        </div>

        {/* Maqueta ilustrativa del calendario del día — no son datos reales */}
        <div className="hidden lg:block">
          <div className="relative bg-surface-container-lowest rounded-2xl shadow-2xl p-5 max-w-md ml-auto">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-primary-container" aria-hidden="true" />
                <span className="text-sm font-bold text-on-surface">Hoy en tu hotel</span>
              </div>
              <span className="text-[11px] font-semibold text-on-surface-variant bg-surface-container px-2 py-1 rounded-lg">
                8 / 12 ocupadas
              </span>
            </div>

            <div className="h-1.5 w-full bg-surface-container rounded-full overflow-hidden mb-4">
              <div className="h-full bg-primary-container rounded-full" style={{ width: "67%" }} />
            </div>

            <ul className="space-y-2.5">
              <FilaMaqueta
                etiqueta="Check-in"
                detalle="Hab. 4 · María G."
                nota="15:00"
                color="text-emerald-600 bg-emerald-50"
              />
              <FilaMaqueta
                etiqueta="Check-out"
                detalle="Hab. 9 · Carlos R."
                nota="10:00"
                color="text-on-surface-variant bg-surface-container"
              />
              <FilaMaqueta
                etiqueta="Seña pendiente"
                detalle="Hab. 12 · $15.000"
                nota="cobrar"
                color="text-amber-700 bg-amber-50"
              />
              <FilaMaqueta
                etiqueta="Restobar"
                detalle="Hab. 4 · 2 items"
                nota="$8.400"
                color="text-primary bg-blue-50"
              />
            </ul>

            <p className="text-[11px] text-outline mt-4 text-center">
              Ejemplo ilustrativo del calendario del día
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function FilaMaqueta({
  etiqueta,
  detalle,
  nota,
  color,
}: {
  etiqueta: string;
  detalle: string;
  nota: string;
  color: string;
}) {
  return (
    <li className="flex items-center justify-between gap-3 py-1">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-on-surface-variant">{etiqueta}</p>
        <p className="text-sm font-medium text-on-surface truncate">{detalle}</p>
      </div>
      <span className={`text-xs font-bold px-2 py-1 rounded-lg shrink-0 ${color}`}>
        {nota}
      </span>
    </li>
  );
}

export default Hero;

import { KeyRound, Rocket, Settings2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/*
 * Los tres pasos reales del alta: son literalmente los campos que pide
 * POST /api/auth/registro (hotel, nombre, email, contraseña) y nada más — no
 * hay un cuarto paso escondido de "te llamamos para coordinar".
 */

type Paso = { icono: LucideIcon; titulo: string; descripcion: string };

const PASOS: Paso[] = [
  {
    icono: KeyRound,
    titulo: "Creá tu cuenta",
    descripcion:
      "Nombre del hotel, tu nombre, tu email y una contraseña. Nada de tarjetas ni de llamados: quedás adentro en el momento.",
  },
  {
    icono: Settings2,
    titulo: "Cargá tu hotel",
    descripcion:
      "Vos definís las habitaciones, la tarifa base y hasta dónde puede subir sola cuando el hotel se llena.",
  },
  {
    icono: Rocket,
    titulo: "Empezá a recibir reservas",
    descripcion:
      "Por mostrador desde el primer día, y —una vez conectados— también desde tu página web y por WhatsApp. Todo entra al mismo calendario, sin planillas paralelas.",
  },
];

export function ComoFunciona() {
  return (
    <section className="bg-surface-container-low py-20 lg:py-28">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="max-w-2xl mb-14">
          <h2 className="text-3xl sm:text-4xl font-extrabold text-on-surface tracking-tight mb-4">
            De cero a funcionando, sin nadie del otro lado
          </h2>
          <p className="text-on-surface-variant text-lg leading-relaxed">
            El alta la hacés vos, cuando quieras, en la computadora de recepción.
          </p>
        </div>

        <div className="grid md:grid-cols-3 gap-8 md:gap-6">
          {PASOS.map((paso, i) => (
            <div key={paso.titulo} className="relative">
              {i < PASOS.length - 1 && (
                <div className="hidden md:block absolute top-6 left-[calc(50%+1.75rem)] w-[calc(100%-3.5rem)] h-px bg-outline-variant" />
              )}
              <div className="flex md:flex-col items-start md:items-center gap-4 md:text-center">
                <div className="relative shrink-0 w-12 h-12 bg-primary-container rounded-full flex items-center justify-center shadow-sm">
                  <paso.icono className="w-5 h-5 text-white" aria-hidden="true" />
                  <span className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-sidebar text-white text-[11px] font-bold rounded-full flex items-center justify-center">
                    {i + 1}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-on-surface mb-1.5">{paso.titulo}</h3>
                  <p className="text-sm text-on-surface-variant leading-relaxed">
                    {paso.descripcion}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default ComoFunciona;

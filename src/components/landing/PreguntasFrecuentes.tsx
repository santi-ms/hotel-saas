"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { DIAS_PRUEBA } from "@/lib/plan";

/*
 * Acordeón simple, sin librería: es la única interacción de esta sección y no
 * justifica sumar una dependencia. Las respuestas contestan las dudas reales
 * de alguien que nunca usó un sistema de gestión, no objeciones de venta
 * inventadas.
 */

const PREGUNTAS = [
  {
    pregunta: "¿Necesito instalar algo?",
    respuesta:
      "No. Es un sistema web: entrás desde el navegador de la computadora de recepción o desde el celular, con tu email y tu contraseña.",
  },
  {
    pregunta: "¿Hace falta tarjeta de crédito para probarlo?",
    respuesta:
      `No. La prueba dura ${DIAS_PRUEBA} días y no se pide tarjeta para empezarla: te registrás con el nombre de tu hotel, tu nombre, tu email y una contraseña, y ya podés cargar habitaciones y reservas.`,
  },
  {
    pregunta: "¿Mis datos se mezclan con los de otro hotel?",
    respuesta:
      "No. Cada hotel tiene sus reservas, clientes, pedidos y movimientos completamente separados a nivel de base de datos, no solo a nivel de pantalla.",
  },
  {
    pregunta: "¿Puedo darle acceso a la recepción sin que vea la parte financiera?",
    respuesta:
      "Sí. Vos, como dueño, creás los usuarios de tu recepción. Ellos ven lo que necesitan para atender: reservas, pedidos y stock. Los números del negocio los ves solo vos.",
  },
  {
    pregunta: "¿Sirve para un hotel de mi tamaño?",
    respuesta:
      "Está pensado para alojamientos de 10 a 30 habitaciones: hostels, hoteles boutique, cabañas y complejos de turismo chicos. No es un sistema armado para cadenas.",
  },
  {
    pregunta: "¿Qué pasa si quiero dar de baja la cuenta?",
    respuesta:
      "No hay permanencia mínima. Nos escribís y damos de baja tu suscripción.",
  },
] as const;

export function PreguntasFrecuentes() {
  const [abierta, setAbierta] = useState<number | null>(0);

  return (
    <section id="preguntas" className="bg-surface-container-low py-20 lg:py-28 scroll-mt-16">
      <div className="max-w-3xl mx-auto px-4 sm:px-6">
        <h2 className="text-3xl sm:text-4xl font-extrabold text-on-surface tracking-tight mb-10 text-center">
          Preguntas frecuentes
        </h2>

        <div className="space-y-3">
          {PREGUNTAS.map((p, i) => {
            const estaAbierta = abierta === i;
            return (
              <div
                key={p.pregunta}
                className="bg-surface-container-lowest border border-outline-variant rounded-2xl overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setAbierta(estaAbierta ? null : i)}
                  aria-expanded={estaAbierta}
                  className="w-full flex items-center justify-between gap-4 text-left px-5 py-4"
                >
                  <span className="font-semibold text-on-surface text-sm sm:text-base">
                    {p.pregunta}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-outline shrink-0 transition-transform ${
                      estaAbierta ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {estaAbierta && (
                  <p className="px-5 pb-4 text-sm text-on-surface-variant leading-relaxed">
                    {p.respuesta}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export default PreguntasFrecuentes;

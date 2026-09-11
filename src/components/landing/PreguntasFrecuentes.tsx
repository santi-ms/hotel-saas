import { DIAS_PRUEBA } from "@/lib/plan";

/*
 * Preguntas frecuentes, sin acordeón.
 *
 * El acordeón que había antes escondía las respuestas detrás de un click cada
 * una. Acá están todas abiertas, en dos columnas: alguien que está evaluando
 * comprar quiere barrer las seis en diez segundos, no abrirlas de a una. Y de
 * paso desaparece un componente de cliente que no hacía falta.
 *
 * Las respuestas contestan dudas reales de alguien que nunca usó un sistema de
 * gestión, no objeciones de venta inventadas. Cada una es verificable contra el
 * código: el aislamiento por hotel es RLS en la base (ver
 * drizzle/siempre/aislamiento.sql), los roles son dos y los impone
 * POST /api/usuarios, y la baja no tiene permanencia mínima.
 */

const PREGUNTAS: { p: string; r: string }[] = [
  {
    p: "¿Necesito instalar algo?",
    r: "No. Entrás desde el navegador de la computadora de recepción o desde el celular, con tu email y tu contraseña.",
  },
  {
    p: "¿Hace falta tarjeta para probarlo?",
    r: `No. La prueba dura ${DIAS_PRUEBA} días y no se pide tarjeta: te registrás y ya podés cargar habitaciones y reservas.`,
  },
  {
    p: "¿Mis datos se mezclan con los de otro hotel?",
    r: "No. Cada hotel tiene sus reservas, clientes, pedidos y movimientos separados a nivel de base de datos, no solo de pantalla.",
  },
  {
    p: "¿Puedo darle acceso a recepción sin que vea la plata?",
    r: "Sí. Vos creás los usuarios de tu recepción: ven reservas, pedidos y stock. Los números del negocio los ves solo vos.",
  },
  {
    p: "¿Sirve para un hotel de mi tamaño?",
    r: "Está pensado para 10 a 30 habitaciones: hostels, hoteles boutique, cabañas y complejos chicos. No es un sistema para cadenas.",
  },
  {
    p: "¿Y si quiero dar de baja la cuenta?",
    r: "No hay permanencia mínima. Nos escribís y damos de baja la suscripción.",
  },
];

export function PreguntasFrecuentes() {
  return (
    <section
      id="preguntas"
      className="scroll-mt-4"
      style={{ background: "var(--sistema)" }}
    >
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 py-14">
        <div className="grid lg:grid-cols-[240px_1fr] gap-8 lg:gap-12">
          <h2 className="text-[26px] leading-[1.15] font-bold tracking-[-0.03em]">
            Preguntas frecuentes
          </h2>

          <dl>
            {PREGUNTAS.map((q) => (
              <div
                key={q.p}
                className="grid md:grid-cols-[300px_1fr] gap-2 md:gap-8 py-4"
                style={{ borderTop: "1px solid var(--linea)" }}
              >
                <dt
                  className="text-[15px] font-semibold"
                  style={{ color: "var(--tinta)" }}
                >
                  {q.p}
                </dt>
                <dd
                  className="text-sm leading-[1.6]"
                  style={{ color: "var(--tinta-media)" }}
                >
                  {q.r}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

export default PreguntasFrecuentes;

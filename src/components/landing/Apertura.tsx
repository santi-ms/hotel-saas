import Link from "next/link";
import { DIAS_PRUEBA } from "@/lib/plan";
import { PanelDemo } from "./PanelDemo";
import { Marcado } from "./Trazo";

/*
 * Lo primero que se ve.
 *
 * El fondo es la noche —el nombre sale de ahí, y de que el día del hotel se
 * cierra cuando ya se durmieron todos— y encima, iluminado, está el sistema
 * funcionando. No es una captura ni una maqueta dibujada: es el panel del día
 * de verdad, y se toca. Ver el comentario de PanelDemo.tsx.
 *
 * OJO CON LOS BOTONES SOBRE ESTE FONDO. El principal es ámbar con tinta
 * oscura: el navy que llevaba cuando el hero era claro desaparecía acá, porque
 * era oscuro sobre oscuro. Sobre la noche, el ámbar es lo único que pelea.
 *
 * POR QUÉ EL DEMO VA ACÁ ARRIBA Y NO ESCONDIDO ABAJO
 *
 * La objeción real de un dueño de posada no es el precio, es "¿esto sirve o es
 * humo?". Un botón que responde contesta eso en dos segundos y sin pedirle el
 * mail. Cualquier otra cosa que pongamos en este lugar es una promesa; esto es
 * una demostración.
 *
 * Y va visible en el teléfono también. Esconder la prueba del producto en
 * mobile es esconder el argumento.
 */

export function Apertura() {
  return (
    <section className="noche">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-14 pb-16 lg:pt-20 lg:pb-24">
        <div className="grid lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-6">
            <h1 className="mano-titular mb-6">
              Tu hotel entero,
              <br />
              fuera de{" "}
              <Marcado variante={1}>tu cabeza</Marcado>
            </h1>

            <p
              className="text-xl leading-relaxed mb-8 max-w-lg"
              style={{ color: "var(--sobre-noche-media)" }}
            >
              Reservas, señas, restobar, stock y gastos en un solo lugar.
              Pensado para alojamientos de 10 a 30 habitaciones, no para una
              cadena. Te registrás vos y lo empezás a usar hoy.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 mb-5">
              <Link
                href="/registro"
                className="alzar inline-flex items-center justify-center font-bold py-4 px-8 rounded-xl text-base motion-safe:transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                style={{
                  background: "var(--ambar)",
                  color: "oklch(0.25 0.04 60)",
                  boxShadow: "0 12px 30px -10px oklch(0.79 0.15 68 / 0.45)",
                }}
              >
                Empezar prueba de {DIAS_PRUEBA} días
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center font-semibold py-4 px-8 rounded-xl text-base motion-safe:transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                style={{
                  color: "var(--sobre-noche)",
                  border: "1.5px solid oklch(0.45 0.03 250)",
                }}
              >
                Ya tengo una cuenta
              </Link>
            </div>

            <p className="text-[15px]" style={{ color: "var(--sobre-noche-media)" }}>
              Gratis y sin tarjeta. Los datos de tu hotel están separados de los
              de cualquier otro.
            </p>
          </div>

          {/* El sistema, apoyado sobre la hoja. */}
          <div className="lg:col-span-6">
            <PanelDemo />
          </div>
        </div>
      </div>
    </section>
  );
}

export default Apertura;

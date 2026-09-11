import Link from "next/link";
import { DIAS_PRUEBA } from "@/lib/plan";
import { precioDeLista } from "@/lib/precio";
import { formatearMoneda } from "@/lib/moneda";

/*
 * El hero: ficha técnica.
 *
 * POR QUÉ LAS CUATRO COLUMNAS Y NO UNA ILUSTRACIÓN
 *
 * Un dueño de hotel que llega a esta página tiene cuatro preguntas y las tiene
 * en este orden: cuánto sale, si lo puede probar, si le alcanza para su
 * recepción, y si queda atado. La tira de abajo las contesta las cuatro sin
 * pedirle que baje ni que deje el mail. Cualquier otra cosa en ese lugar sería
 * hacerlo trabajar para saber lo que ya podría estar leyendo.
 *
 * EL TITULAR DICE PARA QUIÉN ES, NO QUÉ SE SIENTE. "Software de hotel para diez
 * a treinta habitaciones" descarta al que no es y confirma al que sí en una
 * línea. El remate manuscrito —"hecho acá"— es lo único que se permite ser
 * tono y no dato: es lo que lo separa de un producto importado.
 *
 * EL PRECIO SALE DE src/lib/precio.ts, la misma fuente que usa el cobro. Si
 * queda mal configurado, la tira muestra la columna sin número en vez de
 * inventar uno: publicar un precio distinto del que se debita es cómo se genera
 * un reclamo.
 */

type Dato = {
  rotulo: string;
  valor: string;
  detalle: string;
  /** El importe va en ámbar; el resto en blanco. El ámbar habla de plata. */
  esPlata?: boolean;
};

export function Apertura() {
  const precio = precioDeLista();

  const DATOS: Dato[] = [
    {
      rotulo: "Precio",
      valor: precio ? formatearMoneda(precio.monto, precio.moneda) : "A definir",
      detalle: precio ? `${precio.moneda} por mes, por hotel` : "escribinos y te lo pasamos",
      esPlata: true,
    },
    {
      rotulo: "Prueba",
      valor: `${DIAS_PRUEBA} días`,
      detalle: "sin tarjeta de crédito",
    },
    {
      rotulo: "Usuarios",
      valor: "Sin tope",
      detalle: "recepción con permisos propios",
    },
    {
      rotulo: "Permanencia",
      valor: "Ninguna",
      detalle: "baja cuando quieras",
    },
  ];

  return (
    <section style={{ background: "var(--noche)" }}>
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 pt-14 lg:pt-16">
        <h1
          className="font-bold text-[clamp(2.5rem,7vw,5.125rem)] leading-[0.98] tracking-[-0.04em] mb-7 max-w-[900px]"
          style={{ color: "var(--sobre-noche)" }}
        >
          Software de hotel para diez a treinta habitaciones.{" "}
          <span
            className="mano text-[1.07em]"
            style={{ color: "var(--turquesa)" }}
          >
            hecho acá
          </span>
        </h1>

        <p
          className="text-[19px] leading-[1.55] mb-11 max-w-[620px]"
          style={{ color: "var(--sobre-noche-alta)" }}
        >
          Reservas, señas, restobar, stock y gastos en un solo sistema. Alta por
          tu cuenta, sin implementación ni visita comercial.
        </p>

        {/* Las cuatro preguntas, contestadas antes de pedir nada */}
        <dl
          className="grid grid-cols-2 lg:grid-cols-4"
          style={{ borderTop: "1px solid var(--borde-noche)" }}
        >
          {DATOS.map((d, i) => (
            <div
              key={d.rotulo}
              className="py-6 pb-7 pr-6 lg:pl-6 lg:first:pl-0"
              style={{
                borderRight:
                  i < DATOS.length - 1 ? "1px solid var(--borde-noche)" : undefined,
              }}
            >
              <dt
                className="rotulo mb-1.5"
                style={{ color: "var(--sobre-noche-tenue)" }}
              >
                {d.rotulo}
              </dt>
              <dd
                className="text-[clamp(1.375rem,3vw,1.875rem)] font-bold tracking-[-0.03em] leading-tight"
                style={{
                  color: d.esPlata ? "var(--ambar)" : "var(--sobre-noche)",
                }}
              >
                {d.valor}
              </dd>
              <dd
                className="text-[13px] mt-0.5"
                style={{ color: "var(--sobre-noche-baja)" }}
              >
                {d.detalle}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-col sm:flex-row gap-3 pb-14">
          <Link
            href="/registro"
            className="inline-flex items-center justify-center font-bold text-[15px] px-[26px] py-[15px] rounded-lg"
            style={{ background: "var(--turquesa)", color: "var(--noche)" }}
          >
            Crear cuenta y empezar
          </Link>
          <a
            href="#funciones"
            className="inline-flex items-center justify-center font-semibold text-[15px] px-6 py-[15px] rounded-lg hover:bg-white/10"
            style={{
              color: "var(--sobre-noche)",
              border: "1px solid var(--borde-noche-boton)",
            }}
          >
            Ver las funciones
          </a>
        </div>
      </div>
    </section>
  );
}

export default Apertura;

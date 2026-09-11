import type { CSSProperties } from "react";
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

/*
 * LAS LÍNEAS DE LA FICHA DEPENDEN DE CUÁNTAS COLUMNAS HAY, Y SON DOS LAYOUTS
 * DISTINTOS: 2×2 en celular y 1×4 de lg para arriba.
 *
 * Esto estaba escrito como "borde derecho en todas menos la última", que es
 * correcto para una sola fila de cuatro y está mal para dos filas de dos: en
 * celular le pintaba un divisor al borde derecho de la pantalla (el segundo
 * dato es último de SU fila, pero no del array). Por eso se calcula por índice
 * en vez de por "es el último".
 *
 * Mismo motivo para el padding: la columna derecha necesita aire contra el
 * divisor de la izquierda, y en celular esa columna son los índices 1 y 3, no
 * "todos menos el primero".
 */

/** Divisor vertical: nunca en la última columna de su fila. */
function bordeDerecho(i: number): string {
  if (i % 2 === 0) return "border-r"; // izquierda en 2×2, y 1ª/3ª en 1×4
  return i < 3 ? "lg:border-r" : ""; // el 2º sólo divide cuando hay cuatro
}

/** Aire contra el divisor de la izquierda, cuando hay uno. */
function padIzquierdo(i: number): string {
  if (i === 0) return ""; // pegado al margen en los dos layouts
  return i % 2 === 1 ? "pl-6" : "lg:pl-6";
}

/*
 * La entrada escalonada (clase .entra en globals.css). El orden de los
 * retrasos es el orden de lectura: primero el titular, después la bajada,
 * después la ficha y al final los botones. Medio segundo entre el primero y el
 * último; más que eso y el lector espera en vez de leer.
 */
function retraso(segundos: number): CSSProperties {
  return { "--retraso": `${segundos}s` } as CSSProperties;
}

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
        {/*
          El pr-3 es por "hecho acá": Caveat es una cursiva que se sale de su
          caja (la tilde y la cola del trazo pisan hacia afuera), y alrededor de
          los 440px de ancho esa palabra cae justo al final del renglón, a 2px
          del margen. Medido: se veía cortada contra el borde de la pantalla.
          Doce píxeles alcanzan para el voladizo. De lg para arriba se saca,
          porque ahí el titular tiene aire de sobra y el max-w define el corte.
        */}
        <h1
          className="entra font-bold text-[clamp(2.5rem,7vw,5.125rem)] leading-[0.98] tracking-[-0.04em] mb-7 max-w-[900px] pr-3 lg:pr-0"
          style={{ color: "var(--sobre-noche)", ...retraso(0.05) }}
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
          className="entra text-[19px] leading-[1.55] mb-11 max-w-[620px]"
          style={{ color: "var(--sobre-noche-alta)", ...retraso(0.2) }}
        >
          Reservas, señas, restobar, stock y gastos en un solo sistema. Alta por
          tu cuenta, sin implementación ni visita comercial.
        </p>

        {/* Las cuatro preguntas, contestadas antes de pedir nada */}
        <dl
          className="entra grid grid-cols-2 lg:grid-cols-4 mb-10 border-t border-[var(--borde-noche)]"
          style={retraso(0.35)}
        >
          {DATOS.map((d, i) => (
            <div
              key={d.rotulo}
              className={[
                "py-6 pb-7 pr-6 border-[var(--borde-noche)]",
                bordeDerecho(i),
                padIzquierdo(i),
                // En 2×2 la segunda fila arranca sola, sin nada que la separe
                // de la primera: se le pone su propia línea arriba. En 1×4 no
                // hay segunda fila, así que sobra.
                i >= 2 ? "border-t lg:border-t-0" : "",
              ]
                .filter(Boolean)
                .join(" ")}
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

        <div
          className="entra flex flex-col sm:flex-row gap-3 pb-14"
          style={retraso(0.5)}
        >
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

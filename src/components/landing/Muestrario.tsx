"use client";

import { useEffect, useRef, type RefObject } from "react";
import { formatearMoneda } from "@/lib/moneda";
import { recorridoEnViewport } from "@/lib/landing-scroll";

/*
 * Muestrario: dos filas de fragmentos del sistema que se deslizan con el
 * scroll, una hacia cada lado.
 *
 * NO SON CAPTURAS. Son piezas chicas de HTML con el vocabulario y los datos de
 * ejemplo que ya usa el resto de la página (María G. en la 4, el ticket de
 * 18.400, el agua que quedó en 4). Una captura de pantalla acá se vería
 * borrosa en celular, pesaría veinte veces más y habría que rehacerla en cada
 * cambio del panel; esto se ve nítido en cualquier densidad y no pesa nada.
 * Cada fragmento dice UNA cosa que el sistema hace de verdad, y cada una de
 * esas cosas está en el índice de abajo con estado "Listo".
 *
 * EL MOVIMIENTO ESTÁ ATADO AL SCROLL, NO AL RELOJ. Una marquesina automática
 * es lo que hace que una página parezca un aviso; esto sólo se mueve cuando
 * el lector se mueve, y en cuanto para, para. Con "reducir movimiento"
 * activado queda quieto del todo.
 *
 * Las filas se triplican para que el desplazamiento nunca deje un hueco en
 * las puntas: arrancan mostrando la copia del medio (el -33.333% está en
 * globals.css, en .muestrario-fila) y el recorrido máximo no llega a un
 * tercio del ancho. Las copias extra van con aria-hidden: para un lector de
 * pantalla son diez fragmentos, no treinta.
 *
 * Sin JavaScript —o antes de que cargue— las filas se ven quietas en su
 * posición inicial, que es una vista perfectamente válida.
 */

type Estado = { texto: string; tono: "turquesa" | "ambar" | "alerta" };

type Fragmento =
  | {
      rotulo: string;
      titulo: string;
      detalle: string;
      estado?: Estado;
      ticket?: undefined;
    }
  | {
      rotulo: string;
      /** El ticket va en monoespaciada porque sale de una impresora térmica. */
      ticket: { renglon: string; importe: string }[];
      titulo?: undefined;
      detalle?: undefined;
      estado?: undefined;
    };

const $ = (n: number) => formatearMoneda(n);

const FILA_A: Fragmento[] = [
  {
    rotulo: "Reserva · Hab. 4",
    titulo: "María G. · del 12 al 15",
    detalle: `3 noches · total ${$(186000)}`,
    estado: { texto: `Seña ${$(60000)} · falta ${$(126000)}`, tono: "ambar" },
  },
  {
    rotulo: "Ticket · térmica 80 mm",
    ticket: [
      { renglon: "2 Milanesa", importe: "16.000" },
      { renglon: "1 Agua 500", importe: "2.400" },
      { renglon: "Hab. 4", importe: "18.400" },
    ],
  },
  {
    rotulo: "Stock",
    titulo: "Agua 500",
    detalle: "4 unidades · mínimo 12",
    estado: { texto: "Reponer", tono: "alerta" },
  },
  {
    rotulo: "Gasto · hoy",
    titulo: "Lavandería",
    detalle: `${$(38000)} · efectivo · lo cargó Lucía`,
  },
  {
    // 60.000 + (90.000 − 60.000) × 0,8 = 84.000: la fórmula de
    // src/lib/precios.ts con el hotel al 80 %.
    rotulo: "Precio dinámico · doble",
    titulo: `${$(84000)} la noche`,
    detalle: `Rango ${$(60000)} – ${$(90000)} · hotel al 80 %`,
  },
];

const FILA_B: Fragmento[] = [
  {
    rotulo: "Checkout · Hab. 7",
    titulo: "Ana Pérez · 2 noches",
    detalle: `Estadía + restobar · ${$(172000)}`,
    estado: { texto: "Pagado", tono: "turquesa" },
  },
  {
    rotulo: "WhatsApp · 22:14",
    titulo: "«¿Tienen lugar el 20 y el 21?»",
    detalle: `El bot: sí, doble a ${$(84000)} la noche. ¿La reservo?`,
  },
  {
    rotulo: "Reserva desde la web",
    titulo: "Hab. 9 · 2 noches",
    detalle: "Entró sola al calendario del día",
    estado: { texto: "Seña pendiente", tono: "ambar" },
  },
  {
    rotulo: "Usuario · recepción",
    titulo: "Lucía",
    detalle: "Ve reservas, pedidos y stock. No ve la caja.",
  },
  {
    rotulo: "Ocupación · este mes",
    titulo: "71 %",
    detalle: `14 de 20 habitaciones hoy · ingresos ${$(3240000)}`,
  },
];

const TONO: Record<Estado["tono"], string> = {
  turquesa: "var(--tinta-turquesa)",
  ambar: "var(--tinta-ambar)",
  alerta: "var(--alerta)",
};

/** Cuánto se desplaza la fila por cada píxel de scroll. */
const VELOCIDAD = 0.3;

function Tarjeta({ f }: { f: Fragmento }) {
  return (
    <article
      className="w-[250px] shrink-0 rounded-xl p-3.5 flex flex-col"
      style={{
        background: "var(--sistema)",
        border: "1px solid var(--linea-fuerte)",
      }}
    >
      <p className="rotulo mb-2" style={{ color: "var(--tinta-suave)" }}>
        {f.rotulo}
      </p>

      {f.ticket ? (
        <div
          className="font-mono text-[12px] leading-[1.7]"
          style={{ color: "var(--tinta-fuerte)" }}
        >
          {f.ticket.map((r, i, todos) => (
            <div
              key={r.renglon}
              className={
                i === todos.length - 1 ? "flex justify-between mt-1 pt-1 font-bold" : "flex justify-between"
              }
              style={
                i === todos.length - 1
                  ? { borderTop: "1px dashed var(--tinta-suave)" }
                  : undefined
              }
            >
              <span>{r.renglon}</span>
              <span>{r.importe}</span>
            </div>
          ))}
        </div>
      ) : (
        <>
          <p
            className="text-[15px] font-semibold leading-snug"
            style={{ color: "var(--tinta)" }}
          >
            {f.titulo}
          </p>
          <p
            className="text-[13px] leading-[1.45] mt-1"
            style={{ color: "var(--tinta-media)" }}
          >
            {f.detalle}
          </p>
          {f.estado ? (
            <p
              className="text-[12px] font-semibold mt-auto pt-2.5"
              style={{ color: TONO[f.estado.tono] }}
            >
              {f.estado.texto}
            </p>
          ) : null}
        </>
      )}
    </article>
  );
}

function Fila({
  fragmentos,
  refFila,
}: {
  fragmentos: Fragmento[];
  refFila: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div ref={refFila} className="muestrario-fila flex gap-3 w-max">
      {[0, 1, 2].map((copia) => (
        <div
          key={copia}
          className="flex gap-3"
          aria-hidden={copia !== 1 ? true : undefined}
        >
          {fragmentos.map((f) => (
            <Tarjeta key={f.rotulo} f={f} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Muestrario() {
  const seccion = useRef<HTMLElement | null>(null);
  const filaA = useRef<HTMLDivElement | null>(null);
  const filaB = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const s = seccion.current;
    const a = filaA.current;
    const b = filaB.current;
    if (!s || !a || !b) return;

    // Se consulta en cada cuadro, no una vez al montar: si el lector activa
    // "reducir movimiento" con la página abierta, el movimiento se frena ahí.
    const reducir = window.matchMedia("(prefers-reduced-motion: reduce)");
    let pedido = 0;

    const pintar = () => {
      pedido = 0;
      if (reducir.matches) {
        a.style.removeProperty("--dx");
        b.style.removeProperty("--dx");
        return;
      }
      const r = s.getBoundingClientRect();
      const recorrido = recorridoEnViewport(r.top, r.height, window.innerHeight);
      const dx = Math.round(recorrido * VELOCIDAD);
      a.style.setProperty("--dx", `${dx}px`);
      b.style.setProperty("--dx", `${-dx}px`);
    };

    // Un cuadro pendiente como mucho: el scroll dispara más seguido de lo que
    // la pantalla puede pintar. Se cancela y se vuelve a pedir en vez de
    // "si ya hay uno, no pidas": un cuadro pedido con la pestaña oculta queda
    // colgado hasta que vuelve a verse, y con la otra forma ese cuadro viejo
    // bloqueaba todos los nuevos.
    const pedir = () => {
      cancelAnimationFrame(pedido);
      pedido = requestAnimationFrame(pintar);
    };

    pintar();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", pedir, { passive: true });
    return () => {
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", pedir);
      cancelAnimationFrame(pedido);
    };
  }, []);

  return (
    <section
      ref={seccion}
      className="pb-16"
      style={{ background: "var(--noche)", overflowX: "clip" }}
    >
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 mb-5">
        <p className="rotulo" style={{ color: "var(--sobre-noche-tenue)" }}>
          Adentro del sistema · datos de ejemplo
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <Fila fragmentos={FILA_A} refFila={filaA} />
        <Fila fragmentos={FILA_B} refFila={filaB} />
      </div>
    </section>
  );
}

export default Muestrario;

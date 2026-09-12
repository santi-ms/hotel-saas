"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { recorridoEnViewport } from "@/lib/landing-scroll";
import { PiezaPanel } from "./replicas/PiezaPanel";
import { TarjetaHabitacion, habitacionEjemplo } from "./replicas/ReservasDia";
import { TotalDelPedido } from "./replicas/Restobar";
import { PiezaPrecio } from "./replicas/Precios";
import { PiezaStockBajo } from "./replicas/piezas/StockBajo";
import { PiezaGasto } from "./replicas/piezas/Gasto";
import { PiezaOcupacion } from "./replicas/piezas/Ocupacion";
import { PiezaUsuario } from "./replicas/piezas/Usuario";
import { PiezaChatbot } from "./replicas/piezas/Chatbot";
import { PiezaReservaWeb } from "./replicas/piezas/ReservaWeb";

/*
 * Muestrario: dos filas de piezas del sistema que se deslizan con el scroll,
 * una hacia cada lado.
 *
 * SON WIDGETS REALES DEL PANEL, no fragmentos escritos a mano. La tarjeta de
 * la habitación 4 es la tarjeta de Reservas del Día; la alerta de stock es la
 * lista "Bajo el mínimo" del dashboard de stock; el indicador de ocupación es
 * el de Analytics; la tarjeta de la doble a $84.000 es la de la página
 * pública de reservas que ve el huésped. Cada una viene de replicas/, con las
 * clases y los iconos de su pantalla, y muestra la misma historia que las tres
 * pantallas apiladas de abajo: María G. en la 4 con seña, el pedido de 18.400,
 * el agua que quedó en 4, la doble de 60.000 a 90.000.
 *
 * Antes eran diez tarjetitas de HTML con el vocabulario del sistema pero sin
 * su diseño. El dueño pidió cambiarlas por piezas del sistema, y tenía razón
 * por el mismo motivo que con las pantallas: mostrar el producto es mostrar
 * el producto, no describirlo con otro estilo.
 *
 * EL MOVIMIENTO ESTÁ ATADO AL SCROLL, NO AL RELOJ. Una marquesina automática
 * es lo que hace que una página parezca un aviso; esto sólo se mueve cuando
 * el lector se mueve, y en cuanto para, para. Con "reducir movimiento"
 * activado queda quieto del todo.
 *
 * Las filas se triplican para que el desplazamiento nunca deje un hueco en
 * las puntas: arrancan mostrando la copia del medio (el -33.333% está en
 * globals.css, en .muestrario-fila) y el recorrido máximo no llega a un
 * tercio del ancho. Las filas enteras van con inert y aria-hidden: son
 * treinta ventanas con botones que no hacen nada, y lo que dicen ya lo dice
 * el resto de la página.
 *
 * Sin JavaScript —o antes de que cargue— las filas se ven quietas en su
 * posición inicial, que es una vista perfectamente válida.
 */

type Pieza = { pantalla: string; nodo: ReactNode; ancho?: number };

const FILA_A: Pieza[] = [
  { pantalla: "Reservas del día", nodo: <TarjetaHabitacion hab={habitacionEjemplo(4)} /> },
  { pantalla: "Registrar pedido", nodo: <TotalDelPedido /> },
  { pantalla: "Stock", nodo: <PiezaStockBajo /> },
  { pantalla: "Gastos", nodo: <PiezaGasto /> },
  { pantalla: "Lista de precios", nodo: <PiezaPrecio /> },
];

const FILA_B: Pieza[] = [
  { pantalla: "Reservas del día", nodo: <TarjetaHabitacion hab={habitacionEjemplo(5)} /> },
  { pantalla: "Chatbot de WhatsApp", nodo: <PiezaChatbot /> },
  { pantalla: "Reserva desde la web", nodo: <PiezaReservaWeb /> },
  { pantalla: "Usuarios", nodo: <PiezaUsuario />, ancho: 460 },
  { pantalla: "Analytics", nodo: <PiezaOcupacion /> },
];

/** Cuánto se desplaza la fila por cada píxel de scroll. */
const VELOCIDAD = 0.3;

function Fila({
  piezas,
  refFila,
}: {
  piezas: Pieza[];
  refFila: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div ref={refFila} className="muestrario-fila flex items-start gap-4 w-max">
      {[0, 1, 2].map((copia) => (
        <div key={copia} className="flex items-start gap-4">
          {piezas.map((p, i) => (
            <PiezaPanel key={i} pantalla={p.pantalla} ancho={p.ancho}>
              {p.nodo}
            </PiezaPanel>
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

      <div className="flex flex-col gap-5" inert aria-hidden="true">
        <Fila piezas={FILA_A} refFila={filaA} />
        <Fila piezas={FILA_B} refFila={filaB} />
      </div>
    </section>
  );
}

export default Muestrario;

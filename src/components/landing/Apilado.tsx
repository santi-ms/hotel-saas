"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { escalasDePila } from "@/lib/landing-scroll";

/*
 * Tarjetas apiladas: cada una se pega arriba del viewport y la siguiente le
 * pasa por encima, achicando un poco a las que quedan atrás.
 *
 * EL APILADO ES CSS: `position: sticky` con un `top` un poco más grande en
 * cada tarjeta, todas hermanas dentro del mismo contenedor. Como el contenedor
 * es el bloque de contención de todas, la primera se queda pegada mientras
 * llegan la segunda y la tercera, y recién se va cuando se va el contenedor
 * entero. Eso funciona sin JavaScript y sin este componente.
 *
 * LO ÚNICO QUE HACE EL JAVASCRIPT ES LA ESCALA: cuando una tarjeta se acerca
 * a su lugar, las de atrás se encogen apenas (4 % por cada tarjeta que tienen
 * encima), con el origen arriba y al centro, para que sus bordes superiores
 * queden asomando cada vez más angostos: eso es lo que hace que se lea como
 * una pila y no como una tapa. Con "reducir movimiento" la escala no se toca y
 * el apilado queda igual: apilar no es mover.
 *
 * Recibe las tarjetas ya renderizadas (pueden venir de un server component):
 * este archivo no sabe qué hay adentro de cada una, sólo dónde ponerlas.
 */

/** A cuántos píxeles del borde superior se pega la primera tarjeta. */
const TOPE = 24;
/** Cuánto asoma cada tarjeta por encima de la que le sigue. */
const ASOMA = 14;
/** Cuánto se encoge una tarjeta por cada una que tiene encima. */
const ENCOGE = 0.04;
/**
 * Sobre qué distancia se completa la escala: la tarjeta que llega empieza a
 * encoger a las de atrás cuando está a esta fracción del viewport de su tope,
 * y termina cuando se pega. Fijo en viewport y no en alto de tarjeta para que
 * el ritmo sea el mismo en celular y en escritorio.
 */
const TRAMO = 0.6;
/**
 * Cuánto scroll quedan las tarjetas pegadas y quietas, ya apiladas, antes de
 * retirarse. En viewport y no en píxeles porque es ritmo de lectura, no
 * geometría de tarjeta: la misma fracción de pantalla en celular y escritorio.
 */
const DESCANSO = "18vh";
/** Cuánto puede asomar una tarjeta por debajo del viewport sin perder el apilado. */
const TOLERANCIA = 60;

export function Apilado({ tarjetas }: { tarjetas: ReactNode[] }) {
  const refs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const nodos = refs.current.filter((n): n is HTMLDivElement => n !== null);
    if (nodos.length < 2) return;

    const reducir = window.matchMedia("(prefers-reduced-motion: reduce)");
    let pedido = 0;

    /*
     * Todas las envolturas miden lo mismo: el alto de la tarjeta más alta.
     *
     * Una tarjeta pegada se suelta cuando su borde inferior toca el final del
     * contenedor, así que con alturas distintas se sueltan en distinto
     * momento, y si una de atrás es más alta que la de adelante, se va ANTES:
     * su borde asoma por arriba de la que la tapa mientras sube. Con alturas
     * iguales los bordes inferiores quedan escalonados igual que los topes
     * (24, 38, 52), y se van en orden: primero la de adelante, que va tapando
     * a las otras al subir. Se ve como una sola pila que se retira.
     */
    const nivelar = () => {
      for (const n of nodos) n.style.removeProperty("min-height");
      const alto = Math.max(...nodos.map((n) => n.offsetHeight));
      for (const n of nodos) n.style.minHeight = `${alto}px`;

      // Si la pila no entra en el viewport (un celular chico apaisado, por
      // ejemplo), pegar las tarjetas dejaría el pie de cada una escondido
      // debajo del borde sin forma de verlo: la siguiente se le viene encima
      // antes. En ese caso no se pega nada y queda una lista común.
      //
      // La TOLERANCIA: que asomen hasta 60px por debajo del borde no rompe
      // nada —es el pie de la ventana del panel, que ya viene recortada, y
      // la tarjeta se ve entera apenas la pila se retira—, y sin ella una
      // notebook de 1366×768 con la barra del navegador (unos 680px útiles)
      // perdía el apilado por veinte píxeles.
      const alcanza = TOPE + (nodos.length - 1) * ASOMA;
      const entra = alto + alcanza <= window.innerHeight + TOLERANCIA;
      for (const n of nodos) n.style.position = entra ? "" : "static";
    };

    const pintar = () => {
      pedido = 0;
      if (reducir.matches) {
        for (const n of nodos) n.style.removeProperty("transform");
        return;
      }
      const tops = nodos.map((n) => n.getBoundingClientRect().top);
      const topes = nodos.map((_, i) => TOPE + i * ASOMA);
      const escalas = escalasDePila(tops, topes, window.innerHeight * TRAMO, ENCOGE);
      nodos.forEach((n, i) => {
        n.style.transform = escalas[i] < 1 ? `scale(${escalas[i].toFixed(4)})` : "";
      });
    };

    // Cancelar y volver a pedir, no "si ya hay uno, no pidas": ver Muestrario.
    const pedir = () => {
      cancelAnimationFrame(pedido);
      pedido = requestAnimationFrame(pintar);
    };

    const alCambiarTamano = () => {
      nivelar();
      pedir();
    };

    nivelar();
    pintar();
    window.addEventListener("scroll", pedir, { passive: true });
    window.addEventListener("resize", alCambiarTamano, { passive: true });
    return () => {
      window.removeEventListener("scroll", pedir);
      window.removeEventListener("resize", alCambiarTamano);
      cancelAnimationFrame(pedido);
    };
  }, [tarjetas.length]);

  /*
   * El div vacío del final es el "descanso" de la pila: mientras el lector lo
   * recorre, las tres tarjetas quedan pegadas y quietas antes de retirarse.
   * Sin él, la última empieza a irse en el mismo píxel en que llega.
   *
   * TIENE QUE SER CONTENIDO, NO PADDING. Lo que sostiene a una tarjeta pegada
   * es la caja de contenido de su bloque contenedor: un padding-bottom acá no
   * la sostiene ni un píxel más. Medido: con pb-[18vh] la tercera tarjeta
   * se soltaba en el mismo scroll en que se pegaba.
   *
   * Sin will-change: son tres tarjetas del ancho de la página y reservarles
   * una capa de composición fija a cada una es memoria que en un celular se
   * nota. El navegador las promueve solo mientras tienen transform, que es
   * cuando hace falta.
   */
  return (
    <div className="relative">
      {tarjetas.map((t, i) => (
        <div
          key={i}
          ref={(n) => {
            refs.current[i] = n;
          }}
          className="sticky origin-top"
          style={{ top: TOPE + i * ASOMA }}
        >
          {t}
        </div>
      ))}
      <div aria-hidden style={{ height: DESCANSO }} />
    </div>
  );
}

export default Apilado;

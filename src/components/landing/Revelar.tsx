"use client";

import { useEffect, useRef, useState } from "react";

/*
 * Le agrega la clase `visto` a sus hijos cuando entran en pantalla, para que
 * ahí recién corra la animación.
 *
 * LA REGLA QUE NO SE NEGOCIA
 *
 * El contenido está VISIBLE por defecto. Esta clase sólo enciende una
 * animación que lo mejora; no lo hace aparecer. Si el JavaScript no corre
 * —pestaña en segundo plano, un render sin cabeza, un error más arriba en el
 * árbol— la sección se ve igual, nada más que quieta.
 *
 * Es la diferencia entre una página con motion y una página que se publica en
 * blanco. El patrón de `opacity: 0` en el CSS y `opacity: 1` cuando entra una
 * clase de JS es exactamente cómo pasa lo segundo.
 *
 * `once` está por defecto: una vez que algo se reveló, se queda. Repetir la
 * animación cada vez que el elemento vuelve a cruzar la pantalla marea a
 * cualquiera que scrollee para arriba y para abajo buscando algo.
 */

type Props = {
  children: React.ReactNode;
  /** Clase de animación. Tiene que existir en globals.css bajo `.landing`. */
  como?: "revelar" | "revelar-lateral";
  /** Retraso, para escalonar una lista. */
  demora?: number;
  /** De qué lado entra, para `revelar-lateral`. */
  desde?: string;
  className?: string;
};

export function Revelar({
  children,
  como = "revelar",
  demora = 0,
  desde,
  className,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [visto, setVisto] = useState(false);

  useEffect(() => {
    const nodo = ref.current;
    if (!nodo) return;

    // Sin soporte, se muestra y listo. No es un caso de error.
    if (typeof IntersectionObserver === "undefined") {
      setVisto(true);
      return;
    }

    const observador = new IntersectionObserver(
      (entradas) => {
        for (const entrada of entradas) {
          if (entrada.isIntersecting) {
            setVisto(true);
            observador.disconnect();
          }
        }
      },
      // Un poco antes de que toque el borde: cuando el ojo llega, ya arrancó.
      { rootMargin: "0px 0px -12% 0px", threshold: 0.15 },
    );

    observador.observe(nodo);
    return () => observador.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`${como} ${visto ? "visto" : ""} ${className ?? ""}`}
      style={{
        animationDelay: demora ? `${demora}ms` : undefined,
        ["--desde" as string]: desde,
      }}
    >
      {children}
    </div>
  );
}

export default Revelar;

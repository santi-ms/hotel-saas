"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/*
 * Pieza del shell: cómo una pantalla le habla a la barra superior.
 *
 * En el original cada pantalla renderizaba <AppLayout pageTitle="…"
 * topbarActions={…}> y le pasaba el título y los controles por props. En App
 * Router el layout envuelve a la página, así que esa dirección está invertida.
 * Acá la reemplazan dos cosas:
 *
 *   - <AccionesTopbar>…</AccionesTopbar>, que teletransporta controles (date
 *     pickers, botones "Nuevo pedido") al hueco de la barra.
 *   - useTituloPanel("…"), solo para títulos que dependen de datos. El título
 *     fijo de cada ruta ya está en el mapa del layout.
 *
 * Vive fuera de layout.tsx porque Next.js valida los exports de los archivos de
 * ruta: cualquier export que no sea el componente o su config declarada rompe
 * el build con "is not a valid Layout export field".
 */

export const ID_ACCIONES_TOPBAR = "acciones-topbar";

type ValorContextoPanel = {
  /** null vuelve al título que corresponde a la ruta. */
  fijarTitulo: (titulo: string | null) => void;
};

/** Lo provee el layout del grupo (panel). Las pantallas usan los helpers. */
export const ContextoPanel = createContext<ValorContextoPanel | null>(null);

/**
 * Pisa el título de la topbar mientras el componente está montado.
 *
 * Solo hace falta cuando el título depende de datos ("Reserva #128"); para un
 * título fijo alcanza con que la ruta esté en el mapa TITULOS del layout.
 */
export function useTituloPanel(titulo: string): void {
  const contexto = useContext(ContextoPanel);
  const fijar = contexto?.fijarTitulo;

  useEffect(() => {
    if (!fijar) return;
    fijar(titulo);
    return () => fijar(null);
  }, [fijar, titulo]);
}

/**
 * Coloca controles en la barra superior desde cualquier pantalla del panel.
 * No renderiza nada en el lugar donde se escribe:
 *
 *   <AccionesTopbar>
 *     <button …>Nuevo pedido</button>
 *   </AccionesTopbar>
 */
export function AccionesTopbar({ children }: { children: ReactNode }) {
  const [hueco, setHueco] = useState<Element | null>(null);

  // El hueco lo pinta el layout, que es el padre: para cuando corre este efecto
  // ya está en el DOM. Por eso el portal aparece recién en el segundo render.
  useEffect(() => {
    setHueco(document.getElementById(ID_ACCIONES_TOPBAR));
  }, []);

  if (!hueco) return null;
  return createPortal(children, hueco);
}

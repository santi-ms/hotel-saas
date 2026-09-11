/*
 * La aritmética de los dos efectos de scroll de la landing, sin DOM.
 *
 * Está separada de los componentes por un motivo práctico: es lo único que
 * vale la pena testear, y adentro de un useEffect no se puede. Los componentes
 * (Muestrario y Apilado) miden el DOM y llaman a esto; acá no hay window, no
 * hay refs y no hay requestAnimationFrame.
 */

/**
 * Cuánto recorrió una sección dentro del viewport, en píxeles.
 *
 * Cero mientras la sección está entera por debajo del borde inferior; crece
 * a medida que sube; se clava en `altoViewport + altoSeccion` cuando ya salió
 * por arriba. Es la única variable de la que dependen las filas del
 * muestrario, así que si el lector no se mueve, nada se mueve.
 */
export function recorridoEnViewport(
  topSeccion: number,
  altoSeccion: number,
  altoViewport: number,
): number {
  return Math.max(
    0,
    Math.min(altoViewport + altoSeccion, altoViewport - topSeccion),
  );
}

/**
 * Escala de cada tarjeta de una pila.
 *
 * `tops` es dónde está hoy el borde superior de cada tarjeta y `topes` dónde
 * se pega cada una. Una tarjeta "llegó" en la medida en que su top se acercó
 * a su tope a lo largo de `tramo` píxeles (0 = lejos por abajo, 1 = pegada).
 * Cada tarjeta se encoge `encoge` por cada tarjeta posterior, pesado por
 * cuánto llegó esa posterior: la primera de tres termina en 1 − 2·encoge, la
 * segunda en 1 − encoge, la última nunca se encoge.
 */
export function escalasDePila(
  tops: number[],
  topes: number[],
  tramo: number,
  encoge: number,
): number[] {
  const llegada = tops.map((top, i) =>
    Math.max(0, Math.min(1, 1 - (top - topes[i]) / tramo)),
  );
  return tops.map((_, i) => {
    let encima = 0;
    for (let j = i + 1; j < tops.length; j++) encima += llegada[j];
    return 1 - encoge * encima;
  });
}

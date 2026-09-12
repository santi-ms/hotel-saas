import type { ReactNode } from "react";

/*
 * Una ventana chica al panel, para el muestrario de la landing: adentro va un
 * widget real del sistema (una tarjeta de habitación, la alerta de stock, un
 * indicador del tablero) a su tamaño natural, sobre el fondo del panel.
 *
 * Es el hermano chico de MarcoPanel y comparte con él la clase .marco-panel,
 * que en globals.css es lo que hace que adentro manden las reglas del panel
 * (Inter, color base, títulos con el color de su clase). No tiene barra
 * lateral ni barra superior: en 300px no entran y la pieza se explica sola.
 *
 * CADA PIEZA A SU ALTURA, con un tope. La primera versión tenía ventanas
 * de 250px fijos para que las filas quedaran parejas, y el dueño las vio:
 * "varias se cortan por la mitad y no se llega a ver bien el sistema". Ahora
 * la ventana mide lo que mide la pieza, y sólo las dos que pasan los 440px
 * (la tarjeta de habitación con sus cinco botones, el estado del chatbot)
 * se desvanecen al pie en vez de cortarse. Las filas quedan desparejas por
 * abajo; se prefiere eso a no ver el widget.
 *
 * Es un @container por lo mismo que MarcoPanel: los widgets copiados traen
 * prefijos de contenedor (@3xl: en vez de md:), y a 268px todos caen en su
 * variante angosta, que es la que corresponde a una pieza chica.
 */

export function PiezaPanel({
  pantalla,
  ancho = 300,
  children,
}: {
  /** De qué pantalla del panel sale la pieza. Va arriba, chiquito. */
  pantalla: string;
  /**
   * Ancho de la ventana. 300 alcanza para casi todo; la tabla de usuarios
   * mide 420 de ancho natural y con menos se desplaza de costado (con barra
   * de scroll en Windows) y la insignia de rol, que es lo que importa, queda
   * fuera de la vista. Antes que tocarle las clases a la tabla, ventana más
   * ancha.
   */
  ancho?: number;
  children: ReactNode;
}) {
  return (
    <div className="shrink-0" style={{ width: ancho }}>
      <p className="rotulo mb-2" style={{ color: "var(--sobre-noche-tenue)" }}>
        {pantalla}
      </p>
      <div
        className="marco-panel @container relative max-h-[440px] overflow-hidden rounded-xl bg-surface text-on-surface p-4"
        style={{ border: "1px solid var(--linea-fuerte)" }}
      >
        {children}
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-surface to-transparent"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}

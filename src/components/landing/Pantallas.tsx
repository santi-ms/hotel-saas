import type { ReactNode } from "react";
import { TITULOS } from "@/components/navegacion-panel";
import { Apilado } from "./Apilado";
import { MarcoPanel } from "./replicas/MarcoPanel";
import { AccionesReservasDia, ReplicaReservasDia } from "./replicas/ReservasDia";
import { AccionesRestobar, ReplicaRestobar } from "./replicas/Restobar";
import { ReplicaPrecios } from "./replicas/Precios";

/*
 * Las tres pantallas que se muestran, en vez de describirse. Van apiladas:
 * cada una se pega arriba y la siguiente le pasa por encima (ver Apilado.tsx).
 *
 * LO QUE SE VE ES EL PANEL, NO UN DIBUJO DEL PANEL. Cada tarjeta embebe una
 * réplica estática de la pantalla real (replicas/), armada copiando el JSX de
 * la página del panel con sus mismas clases, sus mismos iconos y su mismo
 * vocabulario, adentro del mismo shell (barra lateral con el menú real del
 * dueño, barra superior con el título real). Se reemplazó el estado por datos
 * de ejemplo y se sacó la lógica; nada más. Un dueño que ya usa el sistema
 * tiene que reconocer su pantalla, no "algo parecido".
 *
 * Antes eran piezas de HTML escritas a mano —una tabla, un ticket— con el
 * vocabulario del sistema pero sin su diseño. El dueño lo dijo con todas las
 * letras: "les falta la parte del diseño, justamente". Tenía razón: mostrar
 * el producto era el principio 1 de PRODUCT.md y esto no lo cumplía.
 *
 * POR QUÉ RÉPLICAS Y NO CAPTURAS. Una captura hay que sacarla con un hotel
 * cargado y una sesión abierta, se ve borrosa en celular salvo que se saquen
 * dos por pantalla, y envejece con cada cambio del panel sin que nadie se
 * entere. La réplica es código: se ve nítida en cualquier densidad, en
 * celular muestra el panel como se ve en celular, y cuando cambia el menú o
 * el título del panel cambia acá sola (importan las mismas constantes).
 *
 * LOS DATOS SON LOS MISMOS EN LAS TRES Y EN EL MUESTRARIO: María G. en la 4
 * con seña, Carlos R. en la 9 pagado, Familia Sosa en la 12, el pedido de
 * 18.400 de la 4, la doble de 60.000 a 90.000 que al 80 % de ocupación cobra
 * 84.000 (la fórmula de src/lib/precios.ts). Es un hotel inventado pero
 * consistente: el lector que cruza dos pantallas encuentra la misma historia.
 */

type Pantalla = {
  /** La ruta de la pantalla en el panel: de acá salen el título y el item activo. */
  ruta: keyof typeof TITULOS & string;
  numero: string;
  titulo: string;
  texto: string;
  acciones?: ReactNode;
  /** Ver MarcoPanel: desde qué altura de la pantalla arranca la ventana. */
  desplazamiento?: number;
  pantalla: ReactNode;
};

const PANTALLAS: Pantalla[] = [
  {
    ruta: "/reservas-dia",
    numero: "01",
    titulo: "El estado del hotel en una sola vista",
    texto:
      "Cada habitación con su huésped, sus fechas, su total y su seña. Desde la misma tarjeta se cobra, se imprime el comprobante y se hace el checkout.",
    acciones: <AccionesReservasDia />,
    pantalla: <ReplicaReservasDia />,
  },
  {
    ruta: "/registrar-pedido",
    numero: "02",
    titulo: "El consumo entra a la cuenta, no a un papel",
    texto:
      "Pedido, ticket en la térmica de 80 mm y descuento de stock, en un solo movimiento. Al hacer el checkout ya está sumado a la estadía.",
    acciones: <AccionesRestobar />,
    // Lo justo para que el "Total del Pedido: $ 18.400" entre en la ventana
    // debajo de las dos líneas; sin esto se cortaba 24px antes.
    desplazamiento: 40,
    pantalla: <ReplicaRestobar />,
  },
  {
    ruta: "/configuracion-precios",
    numero: "03",
    titulo: "La tarifa sube sola cuando el hotel se llena",
    texto:
      "Cargás un mínimo y un máximo por habitación. Con el hotel vacío cobra el mínimo; cuanto más lleno está, más se acerca al máximo. Vale para el mostrador, para la web y para el bot.",
    // La pantalla real tiene arriba el selector de fechas y recién después la
    // tabla; lo que importa acá es la tabla con el precio calculado, así que
    // la ventana arranca donde empieza "Habitaciones (20)".
    desplazamiento: 280,
    pantalla: <ReplicaPrecios />,
  },
];

export function Pantallas() {
  const tarjetas = PANTALLAS.map((p) => (
    <article
      key={p.ruta}
      className="rounded-2xl p-5 sm:p-7 lg:p-8"
      style={{
        background: "var(--sistema)",
        border: "1px solid var(--linea-fuerte)",
        // Tinte de la noche, no negro: una sombra neutra sobre el gris se ve
        // sucia. Chica, porque el borde ya separa; sólo despega la pila.
        boxShadow: "0 14px 34px -18px oklch(0.21 0.03 262 / 0.28)",
      }}
    >
      {/*
        El texto va ARRIBA del panel y no al costado: la réplica necesita el
        ancho entero de la tarjeta para mostrar el panel de escritorio (barra
        lateral incluida), que arranca a los 768px de contenedor. Partida en
        dos columnas nunca llegaría.
      */}
      <div className="mb-5 lg:mb-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:gap-10 lg:items-end">
        <div>
          <p className="rotulo mb-2" style={{ color: "var(--tinta-turquesa)" }}>
            Pantalla {p.numero} — {TITULOS[p.ruta]}
          </p>
          <h2 className="text-[26px] lg:text-[28px] leading-[1.15] font-bold tracking-[-0.03em]">
            {p.titulo}
          </h2>
        </div>
        <p
          className="text-[15px] leading-[1.6] mt-3 lg:mt-0"
          style={{ color: "var(--tinta-media)" }}
        >
          {p.texto}
        </p>
      </div>

      <MarcoPanel
        titulo={TITULOS[p.ruta]}
        ruta={p.ruta}
        acciones={p.acciones}
        desplazamiento={p.desplazamiento}
      >
        {p.pantalla}
      </MarcoPanel>
    </article>
  ));

  return (
    <section
      style={{
        background: "var(--gris)",
        borderBottom: "1px solid var(--linea-fuerte)",
      }}
    >
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 pt-14 pb-14">
        <Apilado tarjetas={tarjetas} />
      </div>
    </section>
  );
}

export default Pantallas;

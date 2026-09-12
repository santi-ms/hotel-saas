import type { CSSProperties, ReactNode } from "react";
import {
  CLASES_ACTIVO,
  CLASES_INACTIVO,
  CLASES_ITEM,
  ITEMS_DUEÑO,
} from "@/components/navegacion-panel";

/*
 * El marco del panel —barra lateral, barra superior y el área de contenido—
 * tal como lo ve el dueño, pero quieto, para mostrar una pantalla del sistema
 * en la landing.
 *
 * ES UNA RÉPLICA DEL SHELL REAL, NO UN DIBUJO DE ÉL. Las clases están copiadas
 * de src/app/(panel)/layout.tsx y de src/components/Sidebar.tsx, y la lista
 * de pantallas del menú es la misma constante que usa el Sidebar de verdad
 * (ver navegacion-panel.ts). Si el panel cambia, esto cambia con él; si esto
 * se ve distinto del panel, es un bug de acá.
 *
 * TRES DIFERENCIAS CON EL SHELL REAL, las tres porque esto va embebido en
 * una página y no ocupa la ventana:
 *
 *   1. La barra lateral va en el flujo, no `fixed`. En el panel es fija al
 *      viewport; acá el viewport es la tarjeta.
 *   2. Los prefijos responsive son de contenedor (@3xl: en vez de md:). El
 *      panel decide "escritorio o celular" por el ancho de la ventana; la
 *      réplica lo decide por el ancho de la tarjeta donde está, que es lo
 *      que hace que en un teléfono se vea el panel como se ve en un teléfono
 *      (menú hamburguesa, sin barra lateral) y en escritorio como en
 *      escritorio. 48rem son los mismos 768px de md.
 *   3. Es inerte: `inert` y aria-hidden. Tiene botones, enlaces y campos que
 *      no hacen nada, y para un lector de pantalla o para el tabulador serían
 *      veinte controles falsos. Lo que la tarjeta dice está en el texto de al
 *      lado, que sí es accesible.
 *
 * La tipografía es Inter, la del panel, y no Onest, la de la landing: la
 * réplica es "así se ve", y así se ve en Inter. El color base y los títulos se
 * resetean en globals.css (.landing .marco-panel) porque la landing les pisa
 * el color a todos los h1/h2/h3.
 */

const HOTEL = "Hotel Los Álamos";

/** Mismo cálculo que iniciales() en Sidebar.tsx, para el mismo cuadradito. */
const INICIALES = "HL";

export function MarcoPanel({
  titulo,
  ruta,
  acciones,
  desplazamiento = 0,
  children,
}: {
  /** Lo que la barra superior muestra para esta pantalla (mapa TITULOS del layout). */
  titulo: string;
  /** La ruta de la pantalla, para marcar el item activo del menú. */
  ruta: string;
  /** Los controles que la pantalla inyecta en la barra superior, si tiene. */
  acciones?: ReactNode;
  /**
   * Cuántos píxeles "scrolleada" se muestra la pantalla, SOLO en el marco de
   * escritorio (48rem para arriba). La ventana es chica y algunas pantallas
   * tienen lo importante más abajo (la tabla de precios viene después del
   * selector de fechas): con esto la ventana arranca más abajo, como una
   * captura tomada después de bajar un poco. En celular la pantalla se apila
   * en una columna y el mismo número caería en cualquier lado, así que ahí
   * se muestra desde arriba. Cero muestra la pantalla desde arriba siempre.
   */
  desplazamiento?: number;
  children: ReactNode;
}) {
  return (
    <div
      className="marco-panel @container rounded-xl overflow-hidden"
      style={{ border: "1px solid var(--linea-fuerte)" }}
      inert
      aria-hidden="true"
    >
      {/*
        Alto fijo y recorte, como una ventana: se ve un tramo de la pantalla
        y el resto se desvanece abajo, igual que en una captura larga. Los
        680 de escritorio son lo que mide una tarjeta de habitación entera
        (552) más el padding del área: el dueño miró la versión de 480 y
        dijo que las tarjetas se cortaban por la mitad y no se llegaba a ver
        el sistema. Tenía razón. El costo es que la tarjeta apilada pasa los
        830px y en una notebook de 768 la pila cae a lista (Apilado.tsx lo
        resuelve solo); se prefirió ver el sistema entero a apilar en todas
        las pantallas. En celular, 520: la tarjeta apilada queda en 800 y
        entra con la pila puesta en un viewport de 812; en un teléfono con
        las barras del navegador a la vista (unos 660 útiles) la pila cae a
        lista igual, y ahí se prefiere lo mismo: ver la tarjeta de la
        habitación con sus botones antes que apilar.
      */}
      <div className="flex bg-surface text-on-surface h-[520px] @3xl:h-[680px] overflow-hidden">
        {/* ── Barra lateral (Sidebar.tsx) ── */}
        <aside className="hidden @3xl:flex w-64 shrink-0 flex-col bg-sidebar text-sm font-medium">
          <div className="flex flex-col h-full py-4 px-4">
            <div className="flex items-center justify-between px-2 mb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 bg-primary-container flex items-center justify-center rounded-xl shadow-lg flex-shrink-0">
                  <span className="text-white font-extrabold text-base tracking-tighter">
                    {INICIALES}
                  </span>
                </div>
                <div className="min-w-0">
                  <h1 className="text-base font-bold tracking-tight text-white leading-tight truncate">
                    {HOTEL}
                  </h1>
                </div>
              </div>
            </div>

            <nav className="flex-1 space-y-0.5">
              {ITEMS_DUEÑO.map((item, i) => {
                const activo = item.ruta === ruta;
                const abreGrupo =
                  item.grupo === "cuenta" && ITEMS_DUEÑO[i - 1]?.grupo !== "cuenta";
                const deCuenta = item.grupo === "cuenta";
                return (
                  <a
                    key={item.ruta}
                    className={
                      `${CLASES_ITEM} ${activo ? CLASES_ACTIVO : CLASES_INACTIVO}` +
                      (deCuenta ? " text-[13px]" : "") +
                      (abreGrupo ? " mt-2 border-t border-slate-800/50 pt-3" : "")
                    }
                  >
                    <span
                      className={`material-symbols-outlined leading-none ${deCuenta ? "text-[18px]" : "text-[20px]"}`}
                    >
                      {item.icono}
                    </span>
                    <span>{item.etiqueta}</span>
                  </a>
                );
              })}
            </nav>

            <div className="mt-auto pt-4 border-t border-slate-800/50">
              <div className={`${CLASES_ITEM} ${CLASES_INACTIVO}`}>
                <span className="material-symbols-outlined text-[20px]">logout</span>
                <span>Cerrar Sesión</span>
              </div>
            </div>
          </div>
        </aside>

        {/* ── Barra superior y contenido (layout.tsx) ── */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="w-full h-16 bg-surface-container-lowest border-b border-outline-variant/30 flex justify-between items-center px-4 @3xl:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <div className="@3xl:hidden p-2 rounded-lg">
                <span className="material-symbols-outlined text-on-surface text-[22px]">
                  menu
                </span>
              </div>
              <h2 className="text-lg @3xl:text-xl font-bold tracking-tight text-on-surface truncate">
                {titulo}
              </h2>
            </div>
            {/*
              Los controles que la pantalla inyecta en la barra (el selector de
              fecha y "Nueva Reserva", por ejemplo) sólo de 672px de marco
              para arriba: en una tarjeta de celular el marco mide menos de
              300px, y ahí los controles se comían el título y el botón salía
              cortado por el borde. La barra queda como en el panel en celular
              —hamburguesa y título—, que es lo que un teléfono muestra.
            */}
            <div className="hidden @2xl:flex items-center gap-2 @3xl:gap-3">{acciones}</div>
          </header>

          {/*
            El overflow-hidden acá y no sólo en el marco: el desplazamiento
            corre el contenido hacia arriba, y sin recorte propio se metería
            debajo de la barra superior, que está antes en el DOM y quedaría
            tapada.
          */}
          <main className="relative flex-1 min-h-0 overflow-hidden p-4 @3xl:p-8">
            <div
              className="@3xl:mt-[calc(var(--desplazamiento)*-1)]"
              style={{ "--desplazamiento": `${desplazamiento}px` } as CSSProperties}
            >
              {children}
            </div>
            {/*
              El desvanecido del pie: lo que sigue por debajo de la ventana se
              va a transparente en los últimos 56px, en vez de terminar en un
              tajo. Un corte seco se lee como un error de maquetación; un
              desvanecido se lee como "la pantalla sigue".
            */}
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-surface to-transparent"
              aria-hidden="true"
            />
          </main>
        </div>
      </div>
    </div>
  );
}

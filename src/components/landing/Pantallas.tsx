import type { ReactNode } from "react";
import { formatearMoneda } from "@/lib/moneda";
import { Apilado } from "./Apilado";

/*
 * Las tres pantallas que se muestran, en vez de describirse. Van apiladas:
 * cada una se pega arriba y la siguiente le pasa por encima (ver Apilado.tsx).
 *
 * Son reconstrucciones de las pantallas reales con datos de ejemplo: la misma
 * información, las mismas columnas y el mismo vocabulario que usa el sistema.
 * No son capturas retocadas ni ilustraciones.
 *
 * EL TICKET VA EN MONOESPACIADA porque ES un ticket. Ese es el único lugar de
 * la página donde la monoespaciada significa algo: sale de una impresora
 * térmica de 80 mm y así se ve. Usarla en otro lado sería disfraz.
 *
 * EL STOCK BAJA SOLO: la segunda tarjeta muestra el efecto de la venta del
 * ticket sobre el inventario. Es la parte que un dueño no espera y la que más
 * le ahorra: vender y descontar es un solo movimiento.
 *
 * LA TERCERA ES LA FÓRMULA DE VERDAD. La tabla de precio por ocupación sale
 * de src/lib/precios.ts: mínimo + (máximo − mínimo) × (1 − disponibilidad).
 * Con rango 60.000–90.000: vacío 60.000, mitad 75.000, al 80 % 84.000, lleno
 * 90.000. Si la fórmula cambia, esta tabla miente; por eso está anotado.
 */

type Fila = {
  hab: string;
  huesped: string;
  total: number | null;
  estado: "Seña" | "Pagado" | "Libre";
};

const RESERVAS: Fila[] = [
  { hab: "4", huesped: "María G.", total: 186000, estado: "Seña" },
  { hab: "9", huesped: "Carlos R.", total: 174000, estado: "Pagado" },
  { hab: "12", huesped: "Familia Sosa", total: 248000, estado: "Seña" },
  { hab: "5", huesped: "—", total: null, estado: "Libre" },
];

/* Seña = falta plata (ámbar). Pagado y Libre = nada que hacer (turquesa). */
const COLOR_ESTADO: Record<Fila["estado"], string> = {
  Seña: "var(--tinta-ambar)",
  Pagado: "var(--tinta-turquesa)",
  Libre: "var(--tinta-turquesa)",
};

const PRECIO_MINIMO = 60000;
const PRECIO_MAXIMO = 90000;

/** La misma cuenta que hace calcularPrecioDinamico(), con los mismos nombres. */
function precioSegunOcupacion(ocupacion: number): number {
  const disponibilidad = 1 - ocupacion;
  return Math.round(
    PRECIO_MINIMO + (PRECIO_MAXIMO - PRECIO_MINIMO) * (1 - disponibilidad),
  );
}

const ESCALERA: { cuando: string; ocupacion: number }[] = [
  { cuando: "Hotel vacío", ocupacion: 0 },
  { cuando: "Mitad ocupado", ocupacion: 0.5 },
  { cuando: "Al 80 %", ocupacion: 0.8 },
  { cuando: "Lleno", ocupacion: 1 },
];

const CELDA_CABECERA =
  "text-left py-2.5 px-3 text-[11px] font-semibold tracking-[0.06em] uppercase";

const MARCO = {
  border: "1px solid var(--linea-fuerte)",
} as const;

function TablaReservas() {
  return (
    <div className="rounded-lg overflow-hidden" style={MARCO}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr
            style={{
              background: "var(--gris)",
              borderBottom: "1px solid var(--linea-fuerte)",
              color: "var(--tinta-suave)",
            }}
          >
            <th className={CELDA_CABECERA}>Hab.</th>
            <th className={CELDA_CABECERA}>Huésped</th>
            <th className={`${CELDA_CABECERA} text-right`}>Total</th>
            <th className={`${CELDA_CABECERA} text-right`}>Estado</th>
          </tr>
        </thead>
        <tbody style={{ color: "var(--tinta-fuerte)" }}>
          {RESERVAS.map((r, i) => (
            <tr
              key={r.hab}
              style={{
                borderBottom:
                  i < RESERVAS.length - 1 ? "1px solid var(--linea-tenue)" : undefined,
              }}
            >
              <td className="py-2.5 px-3 font-bold">{r.hab}</td>
              <td
                className="py-2.5 px-3"
                style={{ color: r.total === null ? "var(--tinta-suave)" : undefined }}
              >
                {r.huesped}
              </td>
              <td
                className="py-2.5 px-3 text-right tabular-nums"
                style={{ color: r.total === null ? "var(--tinta-suave)" : undefined }}
              >
                {r.total === null ? "—" : formatearMoneda(r.total)}
              </td>
              <td
                className="py-2.5 px-3 text-right font-semibold"
                style={{ color: COLOR_ESTADO[r.estado] }}
              >
                {r.estado}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TicketYStock() {
  return (
    <div className="flex flex-col sm:flex-row gap-3.5">
      {/* El ticket, tal como sale de la impresora */}
      <div
        className="flex-1 p-3.5 font-mono text-[12px] leading-[1.75] rounded"
        style={{ ...MARCO, color: "var(--tinta-fuerte)" }}
      >
        <div
          className="text-center font-bold pb-1.5 mb-1.5"
          style={{ borderBottom: "1px dashed var(--tinta-suave)" }}
        >
          HOTEL LOS ÁLAMOS
        </div>
        <div className="flex justify-between">
          <span>2 Milanesa</span>
          <span>16.000</span>
        </div>
        <div className="flex justify-between">
          <span>1 Agua 500</span>
          <span>2.400</span>
        </div>
        <div
          className="flex justify-between mt-1.5 pt-1.5 font-bold"
          style={{ borderTop: "1px dashed var(--tinta-suave)" }}
        >
          <span>Hab. 4</span>
          <span>18.400</span>
        </div>
      </div>

      {/* Y lo que le pasó al stock */}
      <div className="flex-1 p-3.5 rounded-lg" style={MARCO}>
        <p
          className="text-[11px] font-semibold tracking-[0.08em] uppercase mb-2.5"
          style={{ color: "var(--tinta-suave)" }}
        >
          Stock tras la venta
        </p>
        {[
          { que: "Milanesa", cuanto: "18 u.", bajo: false },
          { que: "Agua 500", cuanto: "4 u. · mínimo", bajo: true },
          { que: "Café molido", cuanto: "1 kg · mínimo", bajo: true },
        ].map((s, i, todos) => (
          <div
            key={s.que}
            className="flex justify-between text-[13px] py-1.5"
            style={{
              color: "var(--tinta-fuerte)",
              borderBottom:
                i < todos.length - 1 ? "1px solid var(--linea-tenue)" : undefined,
            }}
          >
            <span>{s.que}</span>
            <span
              className="font-semibold"
              style={{ color: s.bajo ? "var(--alerta)" : undefined }}
            >
              {s.cuanto}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function EscaleraDePrecio() {
  return (
    <div className="rounded-lg overflow-hidden" style={MARCO}>
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr
            style={{
              background: "var(--gris)",
              borderBottom: "1px solid var(--linea-fuerte)",
              color: "var(--tinta-suave)",
            }}
          >
            <th className={CELDA_CABECERA}>Ocupación del hotel</th>
            <th className={`${CELDA_CABECERA} text-right`}>Tarifa de la doble</th>
          </tr>
        </thead>
        <tbody style={{ color: "var(--tinta-fuerte)" }}>
          {ESCALERA.map((e, i) => (
            <tr
              key={e.cuando}
              style={{
                borderBottom:
                  i < ESCALERA.length - 1 ? "1px solid var(--linea-tenue)" : undefined,
              }}
            >
              <td className="py-2.5 px-3">{e.cuando}</td>
              <td className="py-2.5 px-3 text-right tabular-nums font-semibold">
                {formatearMoneda(precioSegunOcupacion(e.ocupacion))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p
        className="text-[12px] px-3 py-2"
        style={{
          color: "var(--tinta-suave)",
          borderTop: "1px solid var(--linea-fuerte)",
          background: "var(--gris)",
        }}
      >
        Rango cargado por vos: {formatearMoneda(PRECIO_MINIMO)} a{" "}
        {formatearMoneda(PRECIO_MAXIMO)}. El resto lo calcula el sistema.
      </p>
    </div>
  );
}

type Pantalla = {
  rotulo: string;
  titulo: string;
  texto: string;
  visual: ReactNode;
};

const PANTALLAS: Pantalla[] = [
  {
    rotulo: "Pantalla 01 — Reservas del día",
    titulo: "El estado del hotel en una sola vista",
    texto:
      "Cada habitación con su huésped, sus fechas, su total y su saldo. Desde la misma tarjeta se cobra, se imprime el comprobante y se hace el checkout.",
    visual: <TablaReservas />,
  },
  {
    rotulo: "Pantalla 02 — Restobar",
    titulo: "El consumo entra a la cuenta, no a un papel",
    texto:
      "Pedido, ticket en la térmica de 80 mm y descuento de stock, en un solo movimiento. Al hacer el checkout ya está sumado a la estadía.",
    visual: <TicketYStock />,
  },
  {
    rotulo: "Pantalla 03 — Precios dinámicos",
    titulo: "La tarifa sube sola cuando el hotel se llena",
    texto:
      "Cargás un mínimo y un máximo por habitación. Con el hotel vacío cobra el mínimo; cuanto más lleno está, más se acerca al máximo. Vale para el mostrador, para la web y para el bot.",
    visual: <EscaleraDePrecio />,
  },
];

export function Pantallas() {
  const tarjetas = PANTALLAS.map((p) => (
    <article
      key={p.rotulo}
      className="rounded-2xl p-6 sm:p-8 lg:p-10 grid lg:grid-cols-2 gap-6 lg:gap-12 lg:items-center"
      style={{
        background: "var(--sistema)",
        border: "1px solid var(--linea-fuerte)",
        // Tinte de la noche, no negro: una sombra neutra sobre el gris se ve
        // sucia. Chica, porque el borde ya separa; sólo despega la pila.
        boxShadow: "0 14px 34px -18px oklch(0.21 0.03 262 / 0.28)",
      }}
    >
      <div>
        <p className="rotulo mb-2.5" style={{ color: "var(--tinta-turquesa)" }}>
          {p.rotulo}
        </p>
        <h2 className="text-[30px] leading-[1.15] font-bold tracking-[-0.03em] mb-3">
          {p.titulo}
        </h2>
        <p
          className="text-[15px] leading-[1.6] max-w-[420px]"
          style={{ color: "var(--tinta-media)" }}
        >
          {p.texto}
        </p>
      </div>
      <div>{p.visual}</div>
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

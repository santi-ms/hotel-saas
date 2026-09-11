import { formatearMoneda } from "@/lib/moneda";

/*
 * Las dos pantallas que se muestran, en vez de describirse.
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

const CELDA_CABECERA =
  "text-left py-2.5 px-3 text-[11px] font-semibold tracking-[0.06em] uppercase";

export function Pantallas() {
  return (
    <section style={{ background: "var(--sistema)" }}>
      <div
        className="max-w-[1180px] mx-auto grid lg:grid-cols-2"
        style={{ borderBottom: "1px solid var(--linea-fuerte)" }}
      >
        {/* ── Reservas del día ── */}
        <div
          className="px-6 sm:px-10 py-14"
          style={{ borderRight: "1px solid var(--linea-fuerte)" }}
        >
          <p className="rotulo mb-2.5" style={{ color: "var(--tinta-turquesa)" }}>
            Pantalla 01 — Reservas del día
          </p>
          <h2 className="text-[30px] leading-[1.15] font-bold tracking-[-0.03em] mb-3">
            El estado del hotel en una sola vista
          </h2>
          <p
            className="text-[15px] leading-[1.6] mb-6 max-w-[420px]"
            style={{ color: "var(--tinta-media)" }}
          >
            Cada habitación con su huésped, sus fechas, su total y su saldo.
            Desde la misma tarjeta se cobra, se imprime el comprobante y se hace
            el checkout.
          </p>

          <div
            className="rounded-lg overflow-hidden"
            style={{ border: "1px solid var(--linea-fuerte)" }}
          >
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
                        i < RESERVAS.length - 1
                          ? "1px solid var(--linea-tenue)"
                          : undefined,
                    }}
                  >
                    <td className="py-2.5 px-3 font-bold">{r.hab}</td>
                    <td
                      className="py-2.5 px-3"
                      style={{
                        color: r.total === null ? "var(--tinta-suave)" : undefined,
                      }}
                    >
                      {r.huesped}
                    </td>
                    <td
                      className="py-2.5 px-3 text-right tabular-nums"
                      style={{
                        color: r.total === null ? "var(--tinta-suave)" : undefined,
                      }}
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
        </div>

        {/* ── Restobar ── */}
        <div className="px-6 sm:px-10 py-14">
          <p className="rotulo mb-2.5" style={{ color: "var(--tinta-turquesa)" }}>
            Pantalla 02 — Restobar
          </p>
          <h2 className="text-[30px] leading-[1.15] font-bold tracking-[-0.03em] mb-3">
            El consumo entra a la cuenta, no a un papel
          </h2>
          <p
            className="text-[15px] leading-[1.6] mb-6 max-w-[420px]"
            style={{ color: "var(--tinta-media)" }}
          >
            Pedido, ticket en la térmica de 80 mm y descuento de stock, en un
            solo movimiento. Al hacer el checkout ya está sumado a la estadía.
          </p>

          <div className="flex flex-col sm:flex-row gap-3.5">
            {/* El ticket, tal como sale de la impresora */}
            <div
              className="flex-1 p-3.5 font-mono text-[12px] leading-[1.75] rounded"
              style={{
                border: "1px solid var(--linea-fuerte)",
                color: "var(--tinta-fuerte)",
              }}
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
            <div
              className="flex-1 p-3.5 rounded-lg"
              style={{ border: "1px solid var(--linea-fuerte)" }}
            >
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
                      i < todos.length - 1
                        ? "1px solid var(--linea-tenue)"
                        : undefined,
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
        </div>
      </div>
    </section>
  );
}

export default Pantallas;

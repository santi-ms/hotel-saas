import Link from "next/link";
import { DIAS_PRUEBA } from "@/lib/plan";
import { precioDeLista } from "@/lib/precio";
import { formatearMoneda } from "@/lib/moneda";

/*
 * El precio, y qué entra por ese precio.
 *
 * LA COLUMNA DE LA DERECHA NO ES UNA LISTA DE CHECKS. Las aclaraciones
 * alineadas a la derecha —"80 mm", "requiere conexión", "sin límite"— son la
 * parte que importa: dicen el límite de cada cosa en el mismo renglón donde se
 * la promete. Una lista de tildes verdes no informa nada; ésta sí.
 *
 * EL NÚMERO SALE DE src/lib/precio.ts, la misma fuente que usa el cobro y que
 * usa el hero. Si MP_PRECIO_MENSUAL queda mal cargada, precioDeLista() devuelve
 * null y acá NO se muestra ningún número: un precio inventado en la página
 * pública es peor que no publicar precio, porque alguien se anota esperando
 * pagar X y se le debita Y.
 */

const INCLUIDO: { que: string; nota?: string }[] = [
  { que: "Reservas, calendario del día y señas" },
  { que: "Restobar con ticket térmico", nota: "80 mm" },
  { que: "Stock, gastos y analítica" },
  { que: "Precios dinámicos por ocupación" },
  { que: "Chatbot de WhatsApp", nota: "requiere conexión" },
  { que: "Reservas desde la web", nota: "página incluida" },
  { que: "Usuarios de recepción", nota: "sin límite" },
];

export function PreciosLanding() {
  const precio = precioDeLista();

  return (
    <section
      id="precio"
      className="scroll-mt-4"
      style={{ background: "var(--crema)" }}
    >
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 py-16 lg:py-20 grid lg:grid-cols-2 gap-10 lg:gap-14 items-start">
        <div>
          <h2 className="text-[clamp(2rem,4vw,2.5rem)] leading-[1.1] font-bold tracking-[-0.03em] mb-3.5">
            Un precio, todo adentro
          </h2>
          <p
            className="text-base leading-[1.6] mb-7 max-w-[400px]"
            style={{ color: "var(--tinta-media)" }}
          >
            Sin planes escalonados, sin funciones que se destraban pagando más,
            sin permanencia mínima.
          </p>

          {precio ? (
            <div className="flex items-baseline gap-2.5 mb-2">
              <span
                className="text-[clamp(2.75rem,7vw,4rem)] font-bold tracking-[-0.04em]"
                style={{ color: "var(--tinta)" }}
              >
                {formatearMoneda(precio.monto, precio.moneda)}
              </span>
              <span
                className="text-[17px] font-medium"
                style={{ color: "var(--tinta-media)" }}
              >
                {precio.moneda} / mes
              </span>
            </div>
          ) : (
            <p className="text-2xl font-bold mb-2" style={{ color: "var(--tinta)" }}>
              Escribinos y te pasamos el precio
            </p>
          )}

          <p className="text-sm mb-6" style={{ color: "var(--tinta-suave)" }}>
            Por hotel, no por usuario. Los {DIAS_PRUEBA} días de prueba no piden
            tarjeta.
          </p>

          <Link
            href="/registro"
            className="inline-flex items-center justify-center font-bold text-[15px] px-[26px] py-[15px] rounded-lg"
            style={{ background: "var(--ambar)", color: "var(--noche)" }}
          >
            Empezar prueba de {DIAS_PRUEBA} días
          </Link>
        </div>

        <ul
          className="list-none m-0 p-0"
          style={{ borderTop: "1px solid var(--linea-fuerte)" }}
        >
          {INCLUIDO.map((i) => (
            <li
              key={i.que}
              className="flex justify-between gap-4 py-3.5 text-[15px]"
              style={{
                borderBottom: "1px solid var(--linea)",
                color: "var(--tinta-fuerte)",
              }}
            >
              <span>{i.que}</span>
              {i.nota ? (
                <span
                  className="text-[13px] text-right shrink-0"
                  style={{ color: "var(--tinta-suave)" }}
                >
                  {i.nota}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export default PreciosLanding;

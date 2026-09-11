import Link from "next/link";
import { DIAS_PRUEBA } from "@/lib/plan";
import { precioDeLista } from "@/lib/precio";
import { formatearMoneda } from "@/lib/moneda";

/*
 * El cierre. Un solo camino: /registro.
 *
 * Repite el precio y la condición de la prueba en vez de decir "empezá ahora" a
 * secas. Quien llegó hasta acá scrolleando ya vio el número arriba, pero es el
 * momento en que decide, y hacerlo subir de nuevo para confirmarlo es la forma
 * más tonta de perder una alta.
 */

export function CTAFinal() {
  const precio = precioDeLista();

  return (
    <section style={{ background: "var(--noche)" }}>
      <div className="max-w-[1180px] mx-auto px-6 sm:px-10 py-14 flex flex-col md:flex-row md:items-center md:justify-between gap-8">
        <div>
          <h2
            className="text-[clamp(1.6rem,4vw,2rem)] font-bold tracking-[-0.03em] mb-2"
            style={{ color: "var(--sobre-noche)" }}
          >
            Creá la cuenta y cargá tu hotel hoy
          </h2>
          <p className="text-[15px]" style={{ color: "var(--sobre-noche-media)" }}>
            {DIAS_PRUEBA} días gratis sin tarjeta.
            {precio
              ? ` Después ${formatearMoneda(precio.monto, precio.moneda)} ${precio.moneda} por mes, por hotel.`
              : ""}
          </p>
        </div>

        <Link
          href="/registro"
          className="inline-flex items-center justify-center font-bold text-[15px] px-7 py-4 rounded-lg shrink-0"
          style={{ background: "var(--turquesa)", color: "var(--noche)" }}
        >
          Crear cuenta
        </Link>
      </div>
    </section>
  );
}

export default CTAFinal;

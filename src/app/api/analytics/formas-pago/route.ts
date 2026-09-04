import { and, gte, lt, ne } from "drizzle-orm";
import { pedidos, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { partesEn } from "@/lib/fechas";
import { PEDIDO_COBRADO, formaDePago, ventanaMes } from "../_comun";

/*
 * GET /api/analytics/formas-pago — reparto del mes en curso por forma de pago.
 *
 * ARRAY plano ordenado por monto descendente, como lo consume el frontend.
 *
 * DOS ADVERTENCIAS QUE HAY QUE LEER ANTES DE USAR ESTE NÚMERO, y que no se
 * "arreglan" acá porque arreglarlas es cambiar la definición del reporte:
 *
 *   - `monto` NO ES PLATA QUE ENTRÓ A LA CAJA. Por cada reserva suma
 *     total_estadia COMPLETO, aunque solo se haya cobrado la seña. Es el
 *     criterio del original y de todo el dominio (ver analytics/_comun.ts).
 *   - VALORES QUE NO SON FORMAS DE PAGO ENTRAN IGUAL. Las reservas del bot de
 *     WhatsApp nacen con forma_pago = "PENDIENTE_SEÑA" y POST /reservas usa el
 *     default "pendiente", así que el dueño ve "Pendiente_seña" como si fuera
 *     un medio de cobro con plata asociada. Se arregla acotando forma_pago a un
 *     conjunto cerrado en el alta, no en el reporte.
 *
 * SÍ se corrige la clave sin normalizar: "Efectivo", "efectivo" y " EFECTIVO "
 * eran tres filas distintas del mismo gráfico. Ver formaDePago().
 *
 * Y se agrega el desglose reservas/pedidos: `cantidad` mezcla reservas con
 * pedidos en el mismo bucket y desde la respuesta del original no había forma
 * de separarlos. El campo mezclado se mantiene porque el frontend lo usa.
 */

type Bucket = {
  forma_pago: string;
  cantidad: number;
  monto: number;
  reservas_cantidad: number;
  reservas_monto: number;
  pedidos_cantidad: number;
  pedidos_monto: number;
};

export const GET = rutaProtegida(
  async ({ sesion, tx }) => {
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    // Exactamente la misma ventana que el dashboard, por el mismo helper: si
    // los dos gráficos del mismo mes no cubren el mismo período, no cierran.
    const hoy = partesEn(new Date(), zonaHoraria);
    const { desde, hasta } = ventanaMes(zonaHoraria, hoy.año, hoy.mes);

    const filasReservas = await tx
      .select({ formaPago: reservas.formaPago, monto: reservas.totalEstadia })
      .from(reservas)
      .where(
        and(
          gte(reservas.fechaCheckin, desde),
          lt(reservas.fechaCheckin, hasta),
          ne(reservas.estado, "cancelada"),
        ),
      );

    const filasPedidos = await tx
      .select({ formaPago: pedidos.formaPago, monto: pedidos.monto })
      .from(pedidos)
      .where(and(gte(pedidos.fecha, desde), lt(pedidos.fecha, hasta), PEDIDO_COBRADO));

    const bolsa = new Map<string, Bucket>();

    const bucket = (formaPago: string | null): Bucket => {
      const { clave, etiqueta } = formaDePago(formaPago);
      let b = bolsa.get(clave);
      if (!b) {
        b = {
          forma_pago: etiqueta,
          cantidad: 0,
          monto: 0,
          reservas_cantidad: 0,
          reservas_monto: 0,
          pedidos_cantidad: 0,
          pedidos_monto: 0,
        };
        bolsa.set(clave, b);
      }
      return b;
    };

    for (const r of filasReservas) {
      const b = bucket(r.formaPago);
      b.cantidad += 1;
      b.monto += r.monto;
      b.reservas_cantidad += 1;
      b.reservas_monto += r.monto;
    }

    for (const p of filasPedidos) {
      const b = bucket(p.formaPago);
      b.cantidad += 1;
      b.monto += p.monto;
      b.pedidos_cantidad += 1;
      b.pedidos_monto += p.monto;
    }

    // Desempate por nombre: el original dejaba el orden librado al de inserción
    // del diccionario y las filas de igual monto bailaban entre requests.
    return [...bolsa.values()].sort(
      (a, b) => b.monto - a.monto || a.forma_pago.localeCompare(b.forma_pago),
    );
  },
  { soloDueño: true },
);

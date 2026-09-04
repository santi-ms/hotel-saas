import { and, gte, lt, ne, sql } from "drizzle-orm";
import { gastos, pedidos, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { rangoDelDia } from "@/lib/fechas";
import { PEDIDO_COBRADO, leerFechaYMD } from "../analytics/_comun";

/*
 * GET /api/resumen-dia?fecha=YYYY-MM-DD — la caja de un día.
 *
 * OJO CON LA RUTA: es /resumen-dia de primer nivel, NO /analytics/resumen-dia.
 * En el original colgaba de la raíz y el frontend le pega ahí.
 *
 * OJO CON EL NOMBRE DEL CAMPO: `total_reservas` acá es PLATA (suma de
 * total_estadia). En GET /api/analytics/detalle-diario el campo
 * `resumen.total_reservas` es una CANTIDAD. Misma palabra, dos significados, y
 * el frontend depende de los dos. Renombrar es una tanda coordinada.
 *
 * QUÉ SUMA CADA COSA:
 *   - total_reservas: la estadía COMPLETA de las reservas que hacen check-in
 *     ese día, no la seña, sin prorratear entre noches y sin mirar si se cobró.
 *     Así lo hacía el original y así se mantiene: cambiarlo movería todos los
 *     números históricos del dueño de un día para el otro.
 *   - total_pedidos: solo los pedidos PAGADO. CAMBIO RESPECTO DEL ORIGINAL, que
 *     sumaba también los PENDIENTE y los CANCELADO como si fueran plata
 *     cobrada. Este número va a dar más bajo que en el sistema viejo.
 *   - total_gastos: todos los gastos del día; la tabla no tiene estado.
 *
 * Los pedidos se filtran por `pedidos.fecha` (cuándo se cargó el pedido), no
 * por `pagado_en`: un pedido cargado el lunes y cobrado el martes cuenta el
 * lunes. Es el criterio del original y el que espera el cierre de turno.
 */
export const GET = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const url = new URL(req.url);
    const fecha = leerFechaYMD(url, "fecha");

    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
    const { desde, hasta } = rangoDelDia(zonaHoraria, fecha);

    const [{ totalReservas }] = await tx
      .select({
        totalReservas: sql<number>`coalesce(sum(${reservas.totalEstadia}), 0)::double precision`,
      })
      .from(reservas)
      .where(
        and(
          gte(reservas.fechaCheckin, desde),
          lt(reservas.fechaCheckin, hasta),
          ne(reservas.estado, "cancelada"),
        ),
      );

    const [{ totalPedidos }] = await tx
      .select({
        totalPedidos: sql<number>`coalesce(sum(${pedidos.monto}), 0)::double precision`,
      })
      .from(pedidos)
      .where(and(gte(pedidos.fecha, desde), lt(pedidos.fecha, hasta), PEDIDO_COBRADO));

    const [{ totalGastos }] = await tx
      .select({
        totalGastos: sql<number>`coalesce(sum(${gastos.monto}), 0)::double precision`,
      })
      .from(gastos)
      .where(and(gte(gastos.fecha, desde), lt(gastos.fecha, hasta)));

    return {
      total_reservas: totalReservas,
      total_pedidos: totalPedidos,
      total_gastos: totalGastos,
      balance: totalReservas + totalPedidos - totalGastos,
    };
  },
  { soloDueño: true },
);

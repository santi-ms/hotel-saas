import { and, asc, gte, lt } from "drizzle-orm";
import { pedidos } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { rangoDelDia } from "@/lib/fechas";
import { conItems } from "../_lib";

/*
 * GET /pedidos/hoy — pedidos del día calendario de hoy, según la zona
 * horaria del hotel.
 *
 * El original traía la tabla ENTERA y filtraba en Python comparando
 * .date() después de normalizar a hora argentina (bug de -3hs incluido, ver
 * spec). Acá es un WHERE sobre el rango [desde, hasta) que calcula
 * rangoDelDia(), que aprovecha el índice pedidos_hotel_fecha_idx.
 */
export const GET = rutaProtegida(async ({ sesion, tx }) => {
  const hotel = await configHotel(tx, sesion.hotelId);
  const { desde, hasta } = rangoDelDia(hotel.zonaHoraria);

  const filas = await tx
    .select()
    .from(pedidos)
    .where(and(gte(pedidos.fecha, desde), lt(pedidos.fecha, hasta)))
    .orderBy(asc(pedidos.fecha));

  return conItems(tx, filas);
});

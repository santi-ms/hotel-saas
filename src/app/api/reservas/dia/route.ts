import { and, asc, gt, lt, ne } from "drizzle-orm";
import { reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { formatearYMD, rangoDelDia } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import { consultaListado, serializarReserva } from "../_lib/comun";

/*
 * Reservas que ocupan un día: las que ya entraron y todavía no salieron.
 * Alimenta el tablero diario.
 *
 * CAMBIO DELIBERADO RESPECTO DEL ORIGINAL
 * El original comparaba contra la MEDIANOCHE EXACTA del día pedido
 * (fecha_checkin <= X and fecha_checkout > X). Eso funciona mientras todas las
 * reservas se guarden a las 00:00, que es lo que hacen el sistema de gestión y
 * la web; pero una reserva cargada por POST /reservas con hora —"entra hoy a
 * las 14:00"— NO aparecía el día en que el huésped llegaba, porque 14:00 no es
 * <= 00:00. El huésped estaba en la habitación y el tablero no lo mostraba.
 *
 * Acá se compara contra el DÍA COMPLETO [00:00, 24:00) de la zona del hotel.
 * Para las reservas a medianoche el resultado es idéntico —incluido que el día
 * de salida NO cuenta como ocupado y el de entrada sí—, y las que tienen hora
 * aparecen donde corresponde.
 */

const FORMATO = /^(\d{4})-(\d{2})-(\d{2})$/;

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const fecha = new URL(req.url).searchParams.get("fecha");

  if (!fecha) throw new ErrorApi("Falta el parámetro fecha", 422);

  const partes = FORMATO.exec(fecha);
  const mes = partes ? Number(partes[2]) : 0;
  const dia = partes ? Number(partes[3]) : 0;

  if (!partes || mes < 1 || mes > 12 || dia < 1 || dia > 31) {
    throw new ErrorApi("Formato de fecha inválido", 400);
  }

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
  const { desde, hasta } = rangoDelDia(zonaHoraria, fecha);

  // instanteLocal() desborda en silencio: un "2025-02-30" terminaría
  // devolviendo las reservas del 2 de marzo. Un 400 es mejor que una respuesta
  // que parece correcta y no lo es.
  if (formatearYMD(desde, zonaHoraria) !== fecha) {
    throw new ErrorApi("Formato de fecha inválido", 400);
  }

  const filas = await consultaListado(tx)
    .where(
      and(
        lt(reservas.fechaCheckin, hasta),
        gt(reservas.fechaCheckout, desde),
        ne(reservas.estado, "cancelada"),
      ),
    )
    .orderBy(asc(reservas.fechaCheckin));

  return filas.map((f) => serializarReserva(f, zonaHoraria));
});

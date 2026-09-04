import { and, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { clientes, habitaciones, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { formatearYMD, rangoUltimosDias } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import { fechaHoraLocal } from "../_lib";

/*
 * GET /api/checkout-automatico/historial?dias=7 — los barridos ya ejecutados.
 *
 * ESTE ENDPOINT SOLO FUNCIONABA GRACIAS AL BUG DEL BARRIDO. El original
 * filtraba por forma_pago = "Checkout Automático" y por fecha_checkout, porque
 * el barrido pisaba las dos columnas: fecha_checkout no significaba "cuándo se
 * fue el huésped" sino "cuándo se corrió el barrido" (por eso la hora siempre
 * daba 10:00 y por eso el formato incluía HH:MM).
 *
 * Acá el barrido no destruye ninguna de las dos, así que el filtro va por las
 * columnas que existen para esto: checkoutAutomatico y checkoutRealizadoEn.
 *
 * OTROS TRES CAMBIOS
 *   - Ventana alineada a medianoche de la zona del hotel. El original arrancaba
 *     en "la misma hora del reloj de hace N días", así que "últimos 7 días"
 *     consultado a las 15:00 se comía los barridos anteriores a las 15:00 del
 *     séptimo día.
 *   - Cota superior. Sin ella, una fecha futura cargada a mano aparecía en el
 *     "historial".
 *   - Orden descendente. El original no ordenaba nada: salía en el orden que
 *     devolviera la base.
 *
 * La clave `fecha_checkout` conserva el significado y el formato que tenía en
 * este endpoint (el instante del barrido, "YYYY-MM-DD HH:MM") para no romper a
 * quien lo esté leyendo, y al lado aparece `fecha_checkout_original`, que es la
 * salida real: el dato que el original destruía.
 */

const Consulta = z.object({
  dias: z.coerce.number().int().min(1).max(365).default(7),
});

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const params = new URL(req.url).searchParams;
  const { dias } = Consulta.parse({ dias: params.get("dias") ?? undefined });

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
  const { desde, hasta } = rangoUltimosDias(zonaHoraria, dias);

  const filas = await tx
    .select({
      id: reservas.id,
      fechaCheckout: reservas.fechaCheckout,
      checkoutRealizadoEn: reservas.checkoutRealizadoEn,
      sena: reservas.sena,
      totalEstadia: reservas.totalEstadia,
      formaPago: reservas.formaPago,
      estado: reservas.estado,
      nombreHuesped: reservas.nombreHuesped,
      habitacionNumero: habitaciones.numero,
      habitacionTipo: habitaciones.tipo,
      clienteNombre: clientes.nombre,
    })
    .from(reservas)
    .leftJoin(habitaciones, eq(habitaciones.id, reservas.habitacionId))
    .leftJoin(clientes, eq(clientes.id, reservas.clienteId))
    .where(
      and(
        eq(reservas.checkoutAutomatico, true),
        gte(reservas.checkoutRealizadoEn, desde),
        lt(reservas.checkoutRealizadoEn, hasta),
      ),
    )
    .orderBy(desc(reservas.checkoutRealizadoEn));

  const historial = filas.map((f) => ({
    reserva_id: f.id,
    // El instante del barrido, que es lo que este campo significaba.
    fecha_checkout: f.checkoutRealizadoEn
      ? fechaHoraLocal(f.checkoutRealizadoEn, zonaHoraria)
      : null,
    // La salida real de la reserva, que el original pisaba con la de hoy.
    fecha_checkout_original: formatearYMD(f.fechaCheckout, zonaHoraria),
    habitacion_numero: f.habitacionNumero ?? "N/A",
    habitacion_tipo: f.habitacionTipo ?? "N/A",
    cliente_nombre: f.clienteNombre ?? f.nombreHuesped,
    precio_total: f.totalEstadia,
    seña: f.sena,
    // Nuevos: el original no los podía devolver porque escribía el marcador del
    // barrido adentro de forma_pago y perdía el medio de pago real.
    forma_pago: f.formaPago,
    estado: f.estado,
  }));

  return {
    success: true,
    total_checkouts_automaticos: historial.length,
    periodo: `Últimos ${dias} días`,
    desde: formatearYMD(desde, zonaHoraria),
    hasta: formatearYMD(new Date(hasta.getTime() - 1), zonaHoraria),
    historial,
  };
});

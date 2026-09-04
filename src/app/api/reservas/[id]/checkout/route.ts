import { eq } from "drizzle-orm";
import { z } from "zod";
import { reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { rangoDelDia } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import { fechaLocalISO, obtenerReserva } from "../../_lib/comun";

/*
 * Salida del huésped: marca la reserva como completada y libera la habitación.
 *
 * POR QUÉ SE TOCA fecha_checkout (no es un capricho, es un acople)
 *
 * Todas las consultas de solapamiento —habitacionEstaLibre(), el cálculo de
 * disponibilidad y la restricción reservas_sin_solapamiento de la base—
 * excluyen únicamente estado = "cancelada". Una reserva "completada" SIGUE
 * ocupando la habitación hasta su fecha de salida. Si solo se cambiara el
 * estado, la pieza quedaría bloqueada hasta el día de checkout original y no se
 * podría volver a vender hoy, que es exactamente lo que este endpoint tiene que
 * habilitar.
 *
 * El original resolvía eso escribiendo fecha_checkout = AYER 00:00, lo que
 * destruía la fecha de salida real (y podía dejar la salida antes que la
 * entrada, o sea estadías negativas).
 *
 * Acá:
 *   - la salida REAL se guarda en `checkout_realizado_en`, columna que el
 *     original no tenía; ningún reporte pierde el dato;
 *   - `fecha_checkout` se adelanta al comienzo de HOY en la zona del hotel, y
 *     solo si estaba más adelante. Con eso una reserva nueva que empiece hoy
 *     (checkin = hoy 00:00) ya no se solapa, que es el efecto que se busca;
 *   - nunca queda antes del checkin: si el huésped entró y salió el mismo día,
 *     el rango queda vacío, que tampoco bloquea.
 */

const Id = z.object({ id: z.string().uuid() });

export const PATCH = rutaProtegida<{ id: string }>(
  async ({ sesion, tx, params }) => {
    const { id } = Id.parse(params);
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    const reserva = await obtenerReserva(tx, id);

    // El original no miraba el estado previo, así que un checkout revivía una
    // reserva cancelada y la devolvía a los reportes de seña.
    if (reserva.estado === "cancelada") {
      throw new ErrorApi(
        "No se puede hacer el checkout de una reserva cancelada",
        409,
      );
    }

    // Idempotente: repetir el checkout no vuelve a mover fechas ni pisa la
    // hora real de salida ya registrada. La marca de "ya se hizo" es
    // checkout_realizado_en y NO el estado: PUT /reservas/{id} ahora acepta
    // estado="completada", y una reserva marcada así por esa vía conserva su
    // fecha_checkout original, o sea que sigue bloqueando la habitación. Si
    // este endpoint cortara solo por el estado, ese caso no se liberaría nunca.
    if (reserva.estado === "completada" && reserva.checkoutRealizadoEn) {
      return {
        mensaje: "Checkout realizado",
        estado: "completada",
        fecha_checkout: fechaLocalISO(reserva.fechaCheckout, zonaHoraria),
        checkout_realizado_en: reserva.checkoutRealizadoEn
          ? fechaLocalISO(reserva.checkoutRealizadoEn, zonaHoraria)
          : null,
      };
    }

    const ahora = new Date();
    const { desde: comienzoDeHoy } = rangoDelDia(zonaHoraria);

    const nuevoCheckout = new Date(
      Math.max(
        reserva.fechaCheckin.getTime(),
        Math.min(reserva.fechaCheckout.getTime(), comienzoDeHoy.getTime()),
      ),
    );

    await tx
      .update(reservas)
      .set({
        estado: "completada",
        fechaCheckout: nuevoCheckout,
        checkoutRealizadoEn: ahora,
        checkoutAutomatico: false,
      })
      .where(eq(reservas.id, reserva.id));

    return {
      mensaje: "Checkout realizado",
      estado: "completada",
      fecha_checkout: fechaLocalISO(nuevoCheckout, zonaHoraria),
      checkout_realizado_en: fechaLocalISO(ahora, zonaHoraria),
    };
  },
);

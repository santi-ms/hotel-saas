import { eq } from "drizzle-orm";
import { z } from "zod";
import { reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { registrarCambioReserva } from "@/lib/auditoria";
import { ESTADOS_SENA, obtenerReserva, type EstadoSena } from "../../_lib/comun";

/*
 * Estado de la seña.
 *
 * El `estado` viaja como QUERY PARAM y no en el body. Es raro para un PATCH,
 * pero es el contrato que usa el frontend hoy:
 *     PATCH /api/reservas/{id}/actualizar-sena?estado=Se%C3%B1a%20Recibida
 *
 * Los cuatro valores son sensibles a mayúsculas y a las tildes/ñ, igual que en
 * el original: los guarda tal cual en `forma_pago` y /estadisticas/senas los
 * clasifica después por subcadena.
 */

const Id = z.object({ id: z.string().uuid() });

export const PATCH = rutaProtegida<{ id: string }>(
  async ({ req, sesion, tx, params }) => {
    const { id } = Id.parse(params);

    const pedido = new URL(req.url).searchParams.get("estado");

    if (!pedido) {
      throw new ErrorApi("Falta el parámetro estado", 422);
    }

    if (!(ESTADOS_SENA as readonly string[]).includes(pedido)) {
      throw new ErrorApi(
        `Estado inválido. Estados permitidos: ${ESTADOS_SENA.join(", ")}`,
        400,
      );
    }

    const estado = pedido as EstadoSena;

    /*
     * BUG DEL ORIGINAL QUE SE CORRIGE: "Cancelado" solo escribía el texto en
     * forma_pago y dejaba reserva.estado en "activa", así que la habitación
     * seguía bloqueada para siempre y la reserva seguía contando en las
     * estadísticas. Acá cancela de verdad.
     *
     * Y como cancelar es una acción de dueño en todo el resto del sistema
     * (DELETE /reservas/{id} lo exige), este valor —y solo este— también la
     * exige. Sin esto, un empleado cancelaría reservas por la puerta de atrás.
     * El chequeo va antes de leer la reserva para no filtrar qué ids existen.
     */
    const cancela = estado === "Cancelado";
    if (cancela && sesion.rol !== "dueño") {
      throw new ErrorApi("Solo el dueño puede cancelar reservas", 403);
    }

    const reserva = await obtenerReserva(tx, id);

    const cambios: { formaPago: string; estado?: "cancelada" } = {
      formaPago: estado,
    };
    if (cancela) cambios.estado = "cancelada";

    await tx.update(reservas).set(cambios).where(eq(reservas.id, reserva.id));

    /*
     * Cuando el estado es "Cancelado" esta ruta CANCELA la reserva de verdad, y
     * en el historial eso tiene que leerse como una cancelación y no como un
     * movimiento de seña. Es la puerta por la que se cancela sin pasar por
     * DELETE: registrarla como "pago" escondería exactamente el evento que
     * motiva el llamado del hotel.
     *
     * `reserva` es la lectura que la ruta ya hacía; no se agrega ninguna consulta.
     */
    await registrarCambioReserva(tx, {
      hotelId: sesion.hotelId,
      reservaId: reserva.id,
      accion: cancela ? "cancelada" : "pago",
      usuarioId: sesion.usuarioId,
      origen: "panel",
      antes: reserva,
      despues: cambios,
    });

    // Ojo con las claves: "seña" con ñ y "total" (no "total_estadia"). Es
    // inconsistente con el resto del dominio, pero es lo que lee el frontend.
    return {
      mensaje: "Estado de seña actualizado correctamente",
      reserva_id: reserva.id,
      estado_anterior: reserva.formaPago,
      estado_nuevo: estado,
      seña: reserva.sena,
      total: reserva.totalEstadia,
      // Agregado: sin esto el frontend no se entera de que la reserva pasó a
      // cancelada y sigue mostrándola como activa.
      estado_reserva: cancela ? "cancelada" : reserva.estado,
    };
  },
);

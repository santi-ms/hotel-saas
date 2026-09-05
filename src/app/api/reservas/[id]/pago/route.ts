import { eq } from "drizzle-orm";
import { z } from "zod";
import { reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { registrarCambioReserva } from "@/lib/auditoria";
import { leerBody, obtenerReserva } from "../../_lib/comun";

/*
 * Cambia la forma de pago.
 *
 * Texto libre a propósito: la columna acumula años de valores ("efectivo",
 * "transferencia", "Seña Pendiente", "Pendiente - Reserva Web", "Pagado
 * Completo"...). Convertirla en enum rompería la migración de los datos viejos.
 *
 * DEUDA CONOCIDA, se porta igual: `forma_pago` guarda a la vez el MEDIO de pago
 * y el ESTADO de la seña, así que este endpoint y PATCH /actualizar-sena
 * escriben en el mismo campo y se pisan — registrar que el huésped pagó en
 * efectivo borra el "Seña Pendiente" y la reserva desaparece de
 * /reservas/senas-pendientes. Separarlo necesita una columna `estado_pago` que
 * el esquema todavía no tiene.
 */

const Id = z.object({ id: z.string().uuid() });
const Pago = z.object({ forma_pago: z.string().trim().min(1).max(60) });

export const PATCH = rutaProtegida<{ id: string }>(
  async ({ req, sesion, tx, params }) => {
    const { id } = Id.parse(params);
    const { forma_pago } = Pago.parse(await leerBody(req));

    /*
     * Se lee antes de escribir, cosa que esta ruta no hacía. Es lo que permite
     * registrar de qué forma de pago se venía: como esta columna hace también de
     * estado de la seña (ver la deuda anotada arriba), pisarla puede sacar una
     * reserva del listado de señas pendientes, y sin el valor anterior no hay
     * cómo saber que eso pasó ni quién lo hizo.
     *
     * obtenerReserva tira el mismo 404 que devolvía el `returning` vacío.
     */
    const reserva = await obtenerReserva(tx, id);

    await tx
      .update(reservas)
      .set({ formaPago: forma_pago })
      .where(eq(reservas.id, reserva.id));

    await registrarCambioReserva(tx, {
      hotelId: sesion.hotelId,
      reservaId: reserva.id,
      accion: "pago",
      usuarioId: sesion.usuarioId,
      origen: "panel",
      antes: reserva,
      despues: { formaPago: forma_pago },
    });

    return { mensaje: "Forma de pago actualizada" };
  },
);

import { eq } from "drizzle-orm";
import { z } from "zod";
import { reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { leerBody } from "../../_lib/comun";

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

export const PATCH = rutaProtegida<{ id: string }>(async ({ req, tx, params }) => {
  const { id } = Id.parse(params);
  const { forma_pago } = Pago.parse(await leerBody(req));

  const [actualizada] = await tx
    .update(reservas)
    .set({ formaPago: forma_pago })
    .where(eq(reservas.id, id))
    .returning({ id: reservas.id });

  if (!actualizada) throw new ErrorApi("Reserva no encontrada", 404);

  return { mensaje: "Forma de pago actualizada" };
});

import { eq } from "drizzle-orm";
import { gastos } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  GastoEdicion,
  exigirDescripcion,
  exigirMonto,
  idDeGasto,
  leerBody,
  resolverHabitacion,
  serializarGasto,
} from "../_comun";

/*
 * PUT /gastos/{id} — reemplazo total de los tres campos editables
 * (habitacion_id, descripcion, monto). No es un patch parcial, igual que el
 * original; la diferencia es que ahora habitacion_id hay que mandarlo explícito
 * (ver GastoEdicion en ../_comun.ts).
 *
 * `fecha` NO se toca y es lo correcto: el gasto queda anclado a su día de
 * origen, así que editarlo no lo mueve de día en el listado diario ni cambia
 * retroactivamente los balances que el dueño ya vio.
 */
export const PUT = rutaProtegida<{ id: string }>(
  async ({ req, sesion, tx, params }) => {
    const id = idDeGasto.parse(params.id);
    const datos = GastoEdicion.parse(await leerBody(req));

    // RLS acota el SELECT al hotel de la sesión, así que el gasto de otro hotel
    // simplemente no aparece y sale 404. Es lo que corresponde: un 403
    // confirmaría que ese id existe en algún lado.
    const [gasto] = await tx
      .select({ id: gastos.id })
      .from(gastos)
      .where(eq(gastos.id, id))
      .limit(1);

    // El 404 va ANTES de validar descripción y monto, igual que el original:
    // un PUT con monto negativo sobre un id inexistente contesta 404, no 400.
    if (!gasto) throw new ErrorApi("Gasto no encontrado", 404);

    const descripcion = exigirDescripcion(datos.descripcion);
    const monto = exigirMonto(datos.monto);
    const habitacion = await resolverHabitacion(tx, datos.habitacion_id);

    const hotel = await configHotel(tx, sesion.hotelId);

    const [actualizado] = await tx
      .update(gastos)
      .set({
        habitacionId: habitacion?.id ?? null,
        descripcion,
        monto,
      })
      .where(eq(gastos.id, id))
      .returning();

    // El SELECT de arriba no toma lock: entre ese SELECT y este UPDATE otra
    // sesión puede haber borrado el gasto (DELETE no exige rol, así que pasa).
    // Sin esta guarda `actualizado` queda undefined y serializarGasto revienta
    // con un TypeError que sale como 500 "Error interno" tapando el 404 real.
    if (!actualizado) throw new ErrorApi("Gasto no encontrado", 404);

    return {
      mensaje: "Gasto actualizado correctamente",
      gasto: serializarGasto(
        { g: actualizado, habitacionNumero: habitacion?.numero ?? null },
        hotel.zonaHoraria,
      ),
    };
  },
);

/*
 * DELETE /gastos/{id} — borrado físico, sin papelera, igual que el original.
 *
 * Y sin exigir rol de dueño, también igual que el original: cualquier empleado
 * puede borrar cualquier gasto. Es el riesgo de control interno más serio del
 * dominio (borrando gastos se maquilla el balance del día y no queda rastro),
 * pero endurecerlo es un cambio de comportamiento visible que hay que acordar
 * con el dueño del producto, no meterlo de contrabando en un port.
 */
export const DELETE = rutaProtegida<{ id: string }>(async ({ tx, params }) => {
  const id = idDeGasto.parse(params.id);

  // Un solo viaje a la base: RLS hace que el DELETE solo alcance filas de este
  // hotel, así que si no volvió nada es que para esta sesión no existe.
  const [borrado] = await tx
    .delete(gastos)
    .where(eq(gastos.id, id))
    .returning({ id: gastos.id });

  if (!borrado) throw new ErrorApi("Gasto no encontrado", 404);

  // Texto exacto del original: "Gasto eliminado", sin el "correctamente" que sí
  // llevan el alta y la edición.
  return { mensaje: "Gasto eliminado" };
});

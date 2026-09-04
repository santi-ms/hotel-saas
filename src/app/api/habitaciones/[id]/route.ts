import { eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { chatSessions, habitaciones, pedidos, reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { HabitacionEditada } from "../esquemas";

/*
 * Edición y borrado de una habitación.
 *
 * Desviación deliberada del original: allá alcanzaba con estar logueado, así
 * que un empleado podía cambiar la tarifa o borrar una habitación. El POST ya
 * portado exige dueño; dejar PUT/DELETE abiertos sería un sistema donde no
 * podés crear pero sí borrar. Los tres van con soloDueño.
 */

// El toLowerCase() no es decorativo: Postgres devuelve los uuid en minúscula,
// así que con un id en mayúsculas en la URL el `f.id === id` de más abajo daría
// falso y contestaríamos 404 sobre una habitación que existe.
const ParamId = z.object({
  id: z.string().toLowerCase().uuid("Identificador de habitación inválido"),
});

export const PUT = rutaProtegida<{ id: string }>(
  async ({ req, params, tx }) => {
    const { id } = ParamId.parse(params);
    const datos = HabitacionEditada.parse(await req.json());

    // Una sola consulta para las dos preguntas: ¿existe la habitación que
    // quiero editar? y ¿el número que le pongo ya lo tiene otra?
    const filas = await tx
      .select({ id: habitaciones.id, numero: habitaciones.numero })
      .from(habitaciones)
      .where(
        or(eq(habitaciones.id, id), eq(habitaciones.numero, datos.numero)),
      );

    if (!filas.some((f) => f.id === id)) {
      throw new ErrorApi("Habitación no encontrada", 404);
    }

    // El original no revalidaba el número y dejaba dos habitaciones con el
    // mismo; el GET tapaba el síntoma descartando la duplicada en memoria, o
    // sea el operador veía "desaparecer" una habitación. Acá hay un unique
    // sobre (hotelId, numero): sin este chequeo saldría un 409 genérico.
    if (filas.some((f) => f.numero === datos.numero && f.id !== id)) {
      throw new ErrorApi(`Ya existe la habitación ${datos.numero}`, 409);
    }

    const [actualizada] = await tx
      .update(habitaciones)
      .set(datos)
      .where(eq(habitaciones.id, id))
      .returning();

    // El original devolvía solo {mensaje} y el frontend tenía que re-hacer el
    // GET completo para ver el resultado. Se mantiene `mensaje` para no romper
    // las pantallas viejas y se agrega la fila ya actualizada.
    return { mensaje: "Habitación actualizada", habitacion: actualizada };
  },
  { soloDueño: true },
);

export const DELETE = rutaProtegida<{ id: string }>(
  async ({ params, tx }) => {
    const { id } = ParamId.parse(params);

    /*
     * El original hacía un hard delete sin mirar nada porque en su base no
     * había foreign keys: las reservas quedaban apuntando a un id inexistente
     * y cualquier pantalla que hiciera lookup por habitación se rompía.
     *
     * Acá reservas.habitacionId, pedidos.habitacionId y
     * chat_sessions.habitacionId referencian habitaciones sin onDelete, así
     * que Postgres rechaza el borrado. Portarlo literal daría un 500 "Error
     * interno" inútil para el operador. Se cuenta antes y se devuelve 409 con
     * el motivo concreto.
     *
     * `gastos` queda afuera del chequeo a propósito: su FK es onDelete
     * "set null", el gasto sobrevive como gasto general y no bloquea nada.
     *
     * OJO con los subselects: la correlación va contra el `id` parseado, NO
     * contra `${habitaciones.id}`. En un select de UNA sola tabla Drizzle
     * escribe las columnas que van adentro de un sql`` SIN prefijo de tabla
     * (buildSelection, isSingleTable), así que `${habitaciones.id}` salía como
     * `"id"` pelado y Postgres lo resolvía contra la tabla del subselect
     * (reservas.id, pedidos.id, chat_sessions.id): la comparación era
     * `habitacion_id = id`, que nunca da true. Los tres contadores devolvían 0
     * siempre y este chequeo no frenaba absolutamente nada.
     */
    const [fila] = await tx
      .select({
        numero: habitaciones.numero,
        reservasAsociadas: sql<number>`(select count(*) from ${reservas} where ${reservas.habitacionId} = ${id})::int`,
        pedidosAsociados: sql<number>`(select count(*) from ${pedidos} where ${pedidos.habitacionId} = ${id})::int`,
        chatsAsociados: sql<number>`(select count(*) from ${chatSessions} where ${chatSessions.habitacionId} = ${id})::int`,
      })
      .from(habitaciones)
      .where(eq(habitaciones.id, id))
      .limit(1);

    if (!fila) throw new ErrorApi("Habitación no encontrada", 404);

    const bloqueos: string[] = [];
    if (fila.reservasAsociadas > 0) {
      bloqueos.push(contar(fila.reservasAsociadas, "reserva", "reservas"));
    }
    if (fila.pedidosAsociados > 0) {
      bloqueos.push(contar(fila.pedidosAsociados, "pedido", "pedidos"));
    }
    if (fila.chatsAsociados > 0) {
      bloqueos.push(
        contar(
          fila.chatsAsociados,
          "conversación de WhatsApp abierta",
          "conversaciones de WhatsApp abiertas",
        ),
      );
    }

    if (bloqueos.length > 0) {
      throw new ErrorApi(
        `No se puede eliminar la habitación ${fila.numero} porque todavía ` +
          `tiene ${enumerar(bloqueos)}. Reasigná o cancelá esos registros ` +
          `antes de borrarla.`,
        409,
      );
    }

    await tx.delete(habitaciones).where(eq(habitaciones.id, id));

    return { mensaje: "Habitación eliminada" };
  },
  { soloDueño: true },
);

function contar(cantidad: number, singular: string, plural: string): string {
  return `${cantidad} ${cantidad === 1 ? singular : plural}`;
}

function enumerar(partes: string[]): string {
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

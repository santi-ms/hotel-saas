import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { clientes, reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  celularCliente,
  columnasCliente,
  dniEditable,
  emailEditable,
  idCliente,
  nombreCliente,
  patenteExplicita,
  serializarCliente,
} from "../_comun";

/*
 * Edición y baja de un cliente.
 *
 * Los dos endpoints siguen abiertos a empleados, igual que el original. Es una
 * decisión heredada, no un descuido: contrasta con stock, que sí exige dueño.
 * Si el producto quiere que borrar clientes sea potestad del dueño, esto pasa a
 * rutaProtegida(handler, { soloDueño: true }) y listo, pero no se cambia por
 * cuenta propia.
 *
 * Sin where por hotelId: `tx` viene de withTenant() y RLS ya recorta a este
 * hotel, así que un uuid de otro hotel no se encuentra y termina en 404.
 */

type Params = { id: string };

/*
 * PUT de reemplazo total, no PATCH: los campos se pisan tal cual llegan.
 * `patente` y `dni` hay que mandarlos explícitos (null si no hay dato), que es
 * lo que evita el borrado silencioso del original.
 *
 * `origen` no se acepta nunca: un cliente que entró por la web sigue siendo de
 * la web aunque después lo editen desde el mostrador. Si se pudiera cambiar,
 * las métricas por canal se volverían basura sin que nadie lo note.
 */
const ClienteEditado = z.object({
  nombre: nombreCliente,
  dni: dniEditable,
  celular: celularCliente,
  patente: patenteExplicita,
  email: emailEditable,
});

export const PUT = rutaProtegida<Params>(async ({ req, sesion, tx, params }) => {
  const id = idCliente.parse(params.id);
  const datos = ClienteEditado.parse(await req.json());

  // El orden de los chequeos es el del original y hay que respetarlo: un
  // cliente inexistente con DNI duplicado da 404, no conflicto de DNI.
  const [existente] = await tx
    .select({ id: clientes.id })
    .from(clientes)
    .where(eq(clientes.id, id))
    .limit(1);

  if (!existente) throw new ErrorApi("Cliente no encontrado", 404);

  // Sin DNI no hay nada que chequear: en la base los NULL no colisionan entre
  // sí, y así el panel puede corregirle el teléfono a un cliente de la web.
  if (datos.dni !== null) {
    const [duplicado] = await tx
      .select({ id: clientes.id })
      .from(clientes)
      .where(and(eq(clientes.dni, datos.dni), ne(clientes.id, id)))
      .limit(1);

    if (duplicado) throw new ErrorApi("Ya existe un cliente con ese DNI", 409);
  }

  const [actualizado] = await tx
    .update(clientes)
    .set({
      nombre: datos.nombre,
      dni: datos.dni,
      celular: datos.celular,
      patente: datos.patente,
      // Solo si el body lo trajo: ver emailEditable en ../_comun.
      ...(datos.email !== undefined ? { email: datos.email } : {}),
    })
    .where(eq(clientes.id, id))
    .returning(columnasCliente);

  // Si entre el chequeo de existencia y el UPDATE alguien borró la fila, el
  // returning viene vacío. Sin esto la respuesta sería un 200 con
  // `cliente: undefined`: el panel avisaría "Cliente actualizado" sobre algo
  // que ya no existe.
  if (!actualizado) throw new ErrorApi("Cliente no encontrado", 404);

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  /*
   * A propósito no se propaga el nombre nuevo a reservas.nombreHuesped: ese
   * campo es el nombre con el que se registró esa estadía, un dato histórico.
   * Consecuencia conocida: después de renombrar, las reservas viejas siguen
   * mostrando el nombre anterior en las pantallas que leen el snapshot.
   */
  return {
    mensaje: "Cliente actualizado",
    cliente: serializarCliente(actualizado, zonaHoraria),
  };
});

export const DELETE = rutaProtegida<Params>(async ({ tx, params }) => {
  const id = idCliente.parse(params.id);

  const [cliente] = await tx
    .select({ id: clientes.id })
    .from(clientes)
    .where(eq(clientes.id, id))
    .limit(1);

  if (!cliente) throw new ErrorApi("Cliente no encontrado", 404);

  /*
   * El original borraba siempre y dejaba las reservas apuntando a un id que ya
   * no existía: el historial de facturación seguía ahí pero sin nombre, sin DNI
   * y sin teléfono, y nadie se enteraba hasta que alguien buscaba una estadía
   * vieja. Acá la FK real lo impediría, pero con un 23503 que el usuario lee
   * como "error interno". Se cuenta antes y se explica qué pasa.
   *
   * Y no: la FK no lleva onDelete cascade. Borrar un cliente no puede llevarse
   * puesto el historial de reservas.
   */
  const [{ total }] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(reservas)
    .where(eq(reservas.clienteId, id));

  if (total > 0) {
    throw new ErrorApi(
      `No se puede eliminar: el cliente tiene ${total} ` +
        `${total === 1 ? "reserva asociada" : "reservas asociadas"}. ` +
        "Eliminá o reasigná esas reservas primero.",
      409,
    );
  }

  await tx.delete(clientes).where(eq(clientes.id, id));

  return { mensaje: "Cliente eliminado" };
});

import { eq } from "drizzle-orm";
import { itemsPedido, pedidos, type Pedido } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import {
  ESTADOS_PUT,
  PedidoEntrada,
  descontarStockPorItems,
  detalleJson,
  idDePedido,
  leerBody,
  montoTotal,
  reponerStockDePedido,
  resolverHabitacionPorNumero,
} from "../_lib";

/*
 * PUT /pedidos/{id} — reemplazo completo de un pedido (items, habitación,
 * externo, estado y forma de pago). Es también el único camino para
 * cancelar un pedido (estado=CANCELADO).
 *
 * Igual que el original, es un PUT de reemplazo total: si el body no manda
 * habitacion_id o externo, se guardan null/false. No es un bug — es la
 * semántica de PUT — pero a diferencia del original acá SÍ se valida que la
 * habitación exista, y el efecto sobre stock se corrige de punta a punta
 * (ver más abajo).
 */
export const PUT = rutaProtegida<{ id: string }>(async ({ req, sesion, tx, params }) => {
  const id = idDePedido(params.id);
  const datos = PedidoEntrada.parse(await leerBody(req));

  const [pedido] = await tx.select().from(pedidos).where(eq(pedidos.id, id)).limit(1);
  if (!pedido) throw new ErrorApi("Pedido no encontrado", 404);

  const habitacionId =
    datos.habitacion_id != null
      ? await resolverHabitacionPorNumero(tx, datos.habitacion_id)
      : null;

  // Estado: si no viene, se conserva el actual. El original acá "inferí­a"
  // PAGADO con solo mirar si forma_pago tenía contenido, lo que podía
  // cambiar el estado de un pedido sin que nadie lo pidiera y sin fijar
  // pagado_at (bug corregido: editar items nunca cambia el estado solo).
  //
  // Nota sobre "": a diferencia del POST, acá "" NO cuenta como ausente —
  // es un valor presente pero inválido (así se comportaba el original).
  let estadoFinal: Pedido["estado"] = pedido.estado;
  if (datos.estado !== undefined && datos.estado !== null) {
    const limpio = datos.estado.trim().toUpperCase();
    if (!ESTADOS_PUT.has(limpio)) {
      throw new ErrorApi("Estado inválido. Use PENDIENTE, PAGADO o CANCELADO", 400);
    }
    estadoFinal = limpio as Pedido["estado"];
  }

  // forma_pago: si no viene, se conserva la actual en vez de "adivinar" o
  // forzarla a "".
  let formaPagoFinal = pedido.formaPago;
  if (datos.forma_pago !== undefined) {
    formaPagoFinal = datos.forma_pago ? datos.forma_pago.trim() || null : null;
  }

  if (estadoFinal === "PAGADO" && !formaPagoFinal) {
    throw new ErrorApi("Para estado PAGADO debe indicar forma_pago", 400);
  }

  // pagado_at: se fija la primera vez que pasa a PAGADO y nunca se borra al
  // cambiar de estado después (bug corregido: el original perdía la fecha
  // de cobro al pasar a PENDIENTE o CANCELADO, arruinando la auditoría).
  const pagadoEn = estadoFinal === "PAGADO" ? (pedido.pagadoEn ?? new Date()) : pedido.pagadoEn;

  const monto = montoTotal(datos.items);
  const detalle = detalleJson(datos.items);

  // Ajuste de stock: reponerStockDePedido es idempotente (repone el NETO
  // pendiente, no algo fijo), así que se llama sin condición. Repone lo que
  // este pedido tenía descontado hasta ahora y, si el estado nuevo no es
  // CANCELADO, se vuelve a descontar según los items nuevos — la diferencia
  // neta entre ambos pasos es exactamente el ajuste correcto, sea que se
  // editaron cantidades, se canceló (no se redescuenta nada) o se reactivó
  // un cancelado (se vuelve a descontar). CORRECCIÓN DEL BUG MÁS GRAVE DEL
  // DOMINIO: el original nunca tocaba stock al cancelar, borrar ni editar.
  await reponerStockDePedido(tx, sesion.hotelId, id, sesion.usuarioId);

  await tx.delete(itemsPedido).where(eq(itemsPedido.pedidoId, id));

  const matches = await descontarStockPorItems(
    tx,
    sesion.hotelId,
    id,
    sesion.usuarioId,
    datos.items,
    estadoFinal !== "CANCELADO", // un pedido cancelado no consume stock
  );

  await tx.insert(itemsPedido).values(
    datos.items.map((it, i) => ({
      hotelId: sesion.hotelId,
      pedidoId: id,
      stockId: matches[i],
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      precioUnitario: it.precio,
    })),
  );

  await tx
    .update(pedidos)
    .set({
      detalle,
      monto,
      habitacionId,
      externo: datos.externo,
      formaPago: formaPagoFinal,
      estado: estadoFinal,
      pagadoEn,
      usuarioId: sesion.usuarioId,
      actualizadoEn: new Date(),
    })
    .where(eq(pedidos.id, id));

  // El original no devuelve el pedido actualizado; el frontend re-consulta.
  return { mensaje: "Pedido actualizado correctamente" };
});

/*
 * DELETE /pedidos/{id} — borrado físico (igual que el original: sin soft
 * delete). items_pedido se va solo por el ON DELETE CASCADE.
 */
export const DELETE = rutaProtegida<{ id: string }>(async ({ sesion, tx, params }) => {
  const id = idDePedido(params.id);

  const [pedido] = await tx.select({ id: pedidos.id }).from(pedidos).where(eq(pedidos.id, id)).limit(1);
  if (!pedido) throw new ErrorApi("Pedido no encontrado", 404);

  // Corrección del bug más grave del dominio: el original borraba el pedido
  // y el stock descontado quedaba perdido para siempre, sin importar si
  // estaba PENDIENTE o ya PAGADO. Acá se repone antes de borrar.
  await reponerStockDePedido(tx, sesion.hotelId, id, sesion.usuarioId);

  await tx.delete(pedidos).where(eq(pedidos.id, id));

  return { mensaje: "Pedido eliminado correctamente" };
});

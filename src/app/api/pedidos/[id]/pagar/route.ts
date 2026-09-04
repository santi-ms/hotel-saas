import { eq } from "drizzle-orm";
import { z } from "zod";
import { pedidos } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { idDePedido, leerBody } from "../../_lib";

const CobrarEntrada = z.object({
  forma_pago: z.string().max(200),
});

/*
 * PATCH /pedidos/{id}/pagar — cobra un pedido: fija forma_pago, pasa a
 * PAGADO y estampa pagado_at.
 *
 * El original re-cobraba pedidos ya PAGADOS sin control y hasta "revivía"
 * un CANCELADO como PAGADO con solo pegarle a este endpoint. Se corrige:
 * un CANCELADO no se puede cobrar directamente (hay que reactivarlo por PUT
 * primero, lo cual además le vuelve a descontar stock a propósito) y
 * re-cobrar un PAGADO es idempotente — actualiza forma_pago pero nunca pisa
 * la fecha original de cobro.
 */
export const PATCH = rutaProtegida<{ id: string }>(async ({ req, sesion, tx, params }) => {
  const id = idDePedido(params.id);
  const { forma_pago } = CobrarEntrada.parse(await leerBody(req));

  const formaPagoTrim = forma_pago.trim();
  if (!formaPagoTrim) throw new ErrorApi("Debe indicar forma_pago", 400);

  const [pedido] = await tx.select().from(pedidos).where(eq(pedidos.id, id)).limit(1);
  if (!pedido) throw new ErrorApi("Pedido no encontrado", 404);

  if (pedido.estado === "CANCELADO") {
    throw new ErrorApi("No se puede cobrar un pedido cancelado", 409);
  }

  const ahora = new Date();
  const [actualizado] = await tx
    .update(pedidos)
    .set({
      formaPago: formaPagoTrim,
      estado: "PAGADO",
      pagadoEn: pedido.pagadoEn ?? ahora,
      actualizadoEn: ahora,
      usuarioId: sesion.usuarioId,
    })
    .where(eq(pedidos.id, id))
    .returning();

  return {
    mensaje: "Pedido marcado como pagado",
    id: actualizado.id,
    estado: actualizado.estado,
    forma_pago: actualizado.formaPago,
    pagado_at: actualizado.pagadoEn ? actualizado.pagadoEn.toISOString() : null,
  };
});

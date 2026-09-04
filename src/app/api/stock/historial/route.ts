import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { movimientosStock, stock } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { aIsoLocal } from "../_lib";

/*
 * GET /stock/historial — feed global de movimientos de todo el hotel.
 *
 * OJO CON LA RUTA: en el original era /stock/historial/todos. Acá cuelga de
 * /stock/historial porque en el App Router la ruta estática le gana a /stock/{id}
 * y no hace falta el segmento extra que existía solo para esquivar el matcheo de
 * FastAPI. El frontend tiene que apuntar a la nueva URL.
 */

const Consulta = z.object({
  limite: z.coerce
    .number()
    .int()
    .min(0, "El límite no puede ser negativo")
    .default(50)
    // Techo de seguridad: un año de ventas sin recortar es un payload sin techo
    // en serverless. Se recorta en silencio en vez de contestar 422, para no
    // romper a un cliente que pida de más. El original no validaba nada y un
    // límite negativo terminaba en un error de Postgres.
    .transform((v) => Math.min(v, 500)),
});

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);
  const { limite } = Consulta.parse({
    // `?limite=` (parámetro presente pero vacío, que es lo que manda un input
    // en blanco) tiene que valer lo mismo que no mandarlo. Sin el
    // `|| undefined`, searchParams.get devuelve "" y z.coerce.number() lo
    // convierte en 0: LIMIT 0, feed vacío, sin ningún error en pantalla.
    limite: url.searchParams.get("limite")?.trim() || undefined,
  });

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  // El original hacía un db.get(Stock, ...) por cada movimiento: 50 filas eran
  // 51 consultas. Acá es un LEFT JOIN.
  const filas = await tx
    .select({
      id: movimientosStock.id,
      stockId: movimientosStock.stockId,
      nombreProducto: stock.nombreProducto,
      categoria: stock.categoria,
      tipo: movimientosStock.tipo,
      cantidadAnterior: movimientosStock.cantidadAnterior,
      cantidadNueva: movimientosStock.cantidadNueva,
      diferencia: movimientosStock.diferencia,
      cantidadSolicitada: movimientosStock.cantidadSolicitada,
      motivo: movimientosStock.motivo,
      pedidoId: movimientosStock.pedidoId,
      fecha: movimientosStock.fecha,
    })
    .from(movimientosStock)
    .leftJoin(stock, eq(stock.id, movimientosStock.stockId))
    // Desempate por id: sin él, dos movimientos con la misma fecha salían en
    // orden no determinista y el feed "temblaba" entre recargas.
    .orderBy(desc(movimientosStock.fecha), desc(movimientosStock.id))
    .limit(limite);

  /*
   * Las 10 claves del original, en el mismo orden, más las dos columnas nuevas
   * al final (agregar campos no rompe a nadie; sacarlos sí).
   *
   * "Producto eliminado" queda como red de contención: con la baja lógica el
   * producto sobrevive al DELETE, así que el historial ahora muestra el nombre
   * real —que es justamente para lo que se hizo la baja lógica— y ese literal
   * en la práctica ya no aparece.
   */
  return filas.map((m) => ({
    id: m.id,
    stock_id: m.stockId,
    nombre_producto: m.nombreProducto ?? "Producto eliminado",
    categoria: m.categoria ?? null,
    tipo: m.tipo,
    cantidad_anterior: m.cantidadAnterior,
    cantidad_nueva: m.cantidadNueva,
    diferencia: m.diferencia,
    motivo: m.motivo,
    fecha: aIsoLocal(m.fecha, zonaHoraria),
    cantidad_solicitada: m.cantidadSolicitada,
    pedido_id: m.pedidoId,
  }));
});

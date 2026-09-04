import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { movimientosStock } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { ParamIdStock, serializarMovimiento } from "../../_lib";

/*
 * El original no aceptaba ningún parámetro y devolvía el historial completo: un
 * producto con miles de ventas se traía entero. `limite` es un agregado
 * opcional; sin él la respuesta es exactamente la de antes.
 */
const Consulta = z.object({
  limite: z.coerce.number().int().positive().max(1000).optional(),
});

/**
 * GET /stock/{id}/historial — movimientos de UN producto, más recientes
 * primero. Array plano en la raíz.
 *
 * Este endpoint SÍ trae usuario_id y NO trae nombre_producto ni categoria; el
 * historial global es exactamente al revés. La asimetría es del original y el
 * frontend depende de ella: no unificar sin revisar las dos pantallas.
 */
export const GET = rutaProtegida<{ id: string }>(
  async ({ req, params, sesion, tx }) => {
    const { id } = ParamIdStock.parse(params);
    const url = new URL(req.url);
    const { limite } = Consulta.parse({
      // searchParams.get devuelve null cuando el parámetro falta y "" cuando
      // viene vacío (`?limite=`); los dos casos significan "sin límite".
      // z.coerce.number() convertiría "" en 0, que acá rebota con un 422 por
      // el .positive(). Con undefined el campo queda realmente ausente.
      limite: url.searchParams.get("limite")?.trim() || undefined,
    });

    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    let consulta = tx
      .select()
      .from(movimientosStock)
      .where(eq(movimientosStock.stockId, id))
      // El desempate por id es arbitrario pero estable: sin él, dos movimientos
      // con la misma fecha (una edición que toca nombre y cantidad en el mismo
      // segundo) salían en orden distinto en cada request.
      .orderBy(desc(movimientosStock.fecha), desc(movimientosStock.id))
      .$dynamic();

    if (limite !== undefined) consulta = consulta.limit(limite);

    const filas = await consulta;

    // Un id inexistente devuelve [] con 200, no 404: es el comportamiento del
    // original y el drawer de producto lo usa para mostrar "sin movimientos".
    // Un producto dado de baja conserva su historial y se sigue viendo acá.
    return filas.map((m) => serializarMovimiento(m, zonaHoraria));
  },
);

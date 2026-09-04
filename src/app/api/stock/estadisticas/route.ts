import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { movimientosStock, stock } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { rangoUltimosDias } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";

/*
 * GET /stock/estadisticas — panel de métricas del dashboard de stock.
 *
 * ESTE ENDPOINT NUNCA CORRIÓ EN EL ORIGINAL. Allá se registraba después de
 * GET /stock/{stock_id}, y como FastAPI matchea por orden de registro,
 * /stock/estadisticas entraba por la ruta dinámica con stock_id="estadisticas",
 * fallaba la validación del int y devolvía 422: la pantalla estaba en blanco
 * desde siempre. En el App Router la ruta estática le gana a [id], así que acá
 * funciona por primera vez y estos números no los validó nunca nadie.
 *
 * CÓMO LEER EL RESUMEN (esto NO es un bug, es el diseño del original y el
 * frontend lo muestra tal cual):
 *
 *   productos_en_stock = todos los que tienen cantidad > 0, e INCLUYE a los que
 *   están bajo mínimo. O sea: los cuatro números se solapan y
 *   total_productos ≠ en_stock + agotados + bajo_minimo. Sirven como cuatro
 *   indicadores independientes, no como las porciones de una torta.
 *
 *   productos_bajo_minimo exige cantidad > 0 Y cantidad <= cantidad_minima Y
 *   cantidad_minima > 0: un producto sin mínimo configurado nunca aparece, y un
 *   agotado tampoco (para eso está productos_agotados).
 *
 * Los productos dados de baja quedan fuera de todo el panel, pero sus ventas
 * siguen en movimientos_stock: el histórico de meses anteriores no se mueve
 * cuando alguien limpia el catálogo.
 */

// Unidades vendidas. El original sumaba abs(diferencia), que subestima cuando
// el stock se agotó a mitad de la venta (había 2, se vendieron 5, diferencia
// -2). Con cantidad_solicitada la venta queda registrada por lo que realmente
// se pidió; el coalesce cubre los movimientos viejos que no la tienen.
const vendidas = sql<number>`sum(coalesce(${movimientosStock.cantidadSolicitada}, abs(${movimientosStock.diferencia})))::int`;

export const GET = rutaProtegida(async ({ sesion, tx }) => {
  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  const productos = await tx
    .select()
    .from(stock)
    .where(isNull(stock.eliminadoEn))
    .orderBy(asc(stock.nombreProducto));

  const agotados = productos.filter((p) => p.cantidad <= 0);
  const enStock = productos.filter((p) => p.cantidad > 0);
  const bajoMinimo = productos.filter(
    (p) => p.cantidad > 0 && p.cantidadMinima > 0 && p.cantidad <= p.cantidadMinima,
  );

  /*
   * Ventana de 30 días. El original usaba 30x24 horas exactas desde el instante
   * del request; acá son 30 días CALENDARIO en la zona del hotel, que es lo que
   * el dueño entiende por "últimos 30 días" y lo que usa el resto del sistema.
   * Los números difieren de los del original, pero como este endpoint nunca
   * llegó a ejecutarse no hay ningún reporte previo con el que romper la
   * comparación.
   */
  const { desde, hasta } = rangoUltimosDias(zonaHoraria, 30);

  const masVendidos = await tx
    .select({
      nombreProducto: stock.nombreProducto,
      cantidadVendida: vendidas,
      stockActual: stock.cantidad,
    })
    .from(movimientosStock)
    // INNER JOIN + eliminadoEn IS NULL: solo productos vigentes. En el original
    // un producto borrado se salteaba DESPUÉS de cortar el top 5, así que el
    // ranking podía quedar con menos de 5 filas habiendo más candidatos; acá el
    // filtro va antes del LIMIT y el top se completa.
    .innerJoin(stock, eq(stock.id, movimientosStock.stockId))
    .where(
      and(
        // Solo "venta": los ajustes y las entradas no son ventas. Ojo: una venta
        // de un pedido cancelado después sigue contando acá (la reposición se
        // registra como "entrada"), igual que en el original.
        eq(movimientosStock.tipo, "venta"),
        gte(movimientosStock.fecha, desde),
        lt(movimientosStock.fecha, hasta),
        isNull(stock.eliminadoEn),
      ),
    )
    .groupBy(movimientosStock.stockId, stock.nombreProducto, stock.cantidad)
    // Desempate por nombre: sin él, dos productos con las mismas unidades
    // vendidas se alternaban entre recargas.
    .orderBy(desc(vendidas), asc(stock.nombreProducto))
    .limit(5);

  const porCategoria = (categoria: (typeof productos)[number]["categoria"]) => {
    const lista = productos.filter((p) => p.categoria === categoria);
    return {
      total: lista.length,
      en_stock: lista.filter((p) => p.cantidad > 0).length,
      agotados: lista.filter((p) => p.cantidad <= 0).length,
    };
  };

  return {
    resumen: {
      total_productos: productos.length,
      productos_en_stock: enStock.length,
      productos_agotados: agotados.length,
      productos_bajo_minimo: bajoMinimo.length,
    },
    // Mismo nombre que dos de los contadores del resumen pero con otro
    // significado (y con dos formas distintas entre sí: el de agotados no trae
    // cantidad). Es el contrato del original.
    productos_agotados: agotados.map((p) => ({
      id: p.id,
      nombre_producto: p.nombreProducto,
      categoria: p.categoria,
    })),
    productos_bajo_minimo: bajoMinimo.map((p) => ({
      id: p.id,
      nombre_producto: p.nombreProducto,
      categoria: p.categoria,
      cantidad: p.cantidad,
      cantidad_minima: p.cantidadMinima,
    })),
    productos_mas_vendidos: masVendidos.map((v) => ({
      nombre_producto: v.nombreProducto,
      cantidad_vendida: v.cantidadVendida,
      stock_actual: v.stockActual,
    })),
    // En el destino la categoría es un enum (bebidas|comidas), así que ya no
    // hay productos con una categoría suelta que se pierdan de este desglose y
    // hagan que los totales no cierren contra total_productos.
    por_categoria: {
      bebidas: porCategoria("bebidas"),
      comidas: porCategoria("comidas"),
    },
  };
});

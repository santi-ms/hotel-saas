import { and, eq, isNull, ne } from "drizzle-orm";
import { movimientosStock, stock } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  ParamIdStock,
  ProductoEditado,
  leerBody,
  mismoNombre,
  normalizarNombre,
  serializarStock,
} from "../_lib";

/**
 * GET /stock/{id} — objeto plano en la raíz (NO envuelto en {mensaje, stock},
 * a diferencia del POST y del PUT).
 */
export const GET = rutaProtegida<{ id: string }>(
  async ({ params, sesion, tx }) => {
    const { id } = ParamIdStock.parse(params);
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    const [fila] = await tx
      .select()
      .from(stock)
      // Un producto dado de baja no existe para el catálogo: 404, igual que
      // después de un borrado en el original. Su historial sí sobrevive.
      .where(and(eq(stock.id, id), isNull(stock.eliminadoEn)))
      .limit(1);

    if (!fila) throw new ErrorApi("Stock no encontrado", 404);

    return serializarStock(fila, zonaHoraria);
  },
);

/*
 * PUT /stock/{id} — edición parcial con auditoría.
 *
 * Es el único camino para cambiar el nombre de un producto, y el movimiento que
 * genera es lo que deja registrado el renombre en el historial (tipo "ajuste"
 * con diferencia 0).
 */
export const PUT = rutaProtegida<{ id: string }>(
  async ({ req, params, sesion, tx }) => {
    const { id } = ParamIdStock.parse(params);
    const datos = ProductoEditado.parse(await leerBody(req));
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    const [fila] = await tx
      .select()
      .from(stock)
      .where(and(eq(stock.id, id), isNull(stock.eliminadoEn)))
      .limit(1);

    if (!fila) throw new ErrorApi("Stock no encontrado", 404);

    /*
     * El original no validaba unicidad al renombrar: quedaban dos filas con el
     * mismo nombre y a partir de ahí el descuento por venta tocaba cualquiera de
     * las dos. Acá el uniqueIndex (hotelId, nombreProducto) lo frena, pero solo
     * en el caso idéntico y con un 409 genérico; este chequeo cubre además los
     * duplicados por mayúsculas o espacios y explica qué pasó.
     */
    const nuevoNombre = datos.nombre_producto ?? null;

    if (
      nuevoNombre !== null &&
      normalizarNombre(nuevoNombre) !== normalizarNombre(fila.nombreProducto)
    ) {
      const [chocado] = await tx
        .select({ id: stock.id, eliminadoEn: stock.eliminadoEn })
        .from(stock)
        .where(and(mismoNombre(nuevoNombre), ne(stock.id, id)))
        .limit(1);

      if (chocado) {
        throw new ErrorApi(
          chocado.eliminadoEn
            ? "Ya existe un producto con ese nombre, dado de baja. Volvé a " +
                "darlo de alta desde el alta de productos o usá otro nombre."
            : "Ya existe un producto con ese nombre.",
          409,
        );
      }
    }

    const cantidadAnterior = fila.cantidad;
    const nombreAnterior = fila.nombreProducto;
    const categoriaAnterior = fila.categoria;

    // null y ausente significan "no tocar", igual que el Optional[...] = None
    // del original. No hay forma de poner un campo en null.
    const cambios: Partial<typeof stock.$inferInsert> = {};

    if (
      datos.nombre_producto != null &&
      datos.nombre_producto !== nombreAnterior
    ) {
      cambios.nombreProducto = datos.nombre_producto;
    }
    if (datos.categoria != null && datos.categoria !== categoriaAnterior) {
      cambios.categoria = datos.categoria;
    }
    if (datos.cantidad != null && datos.cantidad !== cantidadAnterior) {
      cambios.cantidad = datos.cantidad;
    }
    if (
      datos.cantidad_minima != null &&
      datos.cantidad_minima !== fila.cantidadMinima
    ) {
      cambios.cantidadMinima = datos.cantidad_minima;
    }

    const cambioNombre = cambios.nombreProducto !== undefined;
    const cambioCategoria = cambios.categoria !== undefined;
    const cambioCantidad = cambios.cantidad !== undefined;

    let actualizado = fila;

    if (Object.keys(cambios).length > 0) {
      const [nuevo] = await tx
        .update(stock)
        .set({ ...cambios, fechaActualizacion: new Date() })
        .where(eq(stock.id, id))
        .returning();
      actualizado = nuevo;
    }
    // Con un body {} (o con valores idénticos a los guardados) no se toca la
    // fila. El original pisaba fecha_actualizacion igual, así que un PUT sin
    // cambios reales movía el producto al tope de cualquier vista ordenada por
    // fecha.

    /*
     * Movimiento de auditoría: solo si cambió la cantidad o la identidad
     * (nombre / categoría). Un cambio únicamente de cantidad_minima no genera
     * movimiento, igual que en el original.
     */
    if (cambioCantidad || cambioNombre || cambioCategoria) {
      const partes: string[] = [];

      // El orden de las partes y el formato exacto (comillas simples, flecha
      // U+2192, separador " | ") son los que muestra la pantalla de historial.
      if (cambioNombre) {
        partes.push(
          `Renombre: '${nombreAnterior}' → '${actualizado.nombreProducto}'`,
        );
      }
      if (cambioCategoria) {
        partes.push(
          `Categoría: '${categoriaAnterior}' → '${actualizado.categoria}'`,
        );
      }
      if (cambioCantidad) {
        partes.push(`Cantidad: ${cantidadAnterior} → ${actualizado.cantidad}`);
      }

      await tx.insert(movimientosStock).values({
        hotelId: sesion.hotelId,
        stockId: actualizado.id,
        // Siempre "ajuste", aun cuando el cambio sea solo de nombre: el
        // frontend muestra este string tal cual y distingue el caso leyendo el
        // motivo.
        tipo: "ajuste",
        cantidadAnterior,
        cantidadNueva: actualizado.cantidad,
        diferencia: actualizado.cantidad - cantidadAnterior,
        motivo:
          datos.motivo?.trim() || partes.join(" | ") || "Edición manual de stock",
        usuarioId: sesion.usuarioId,
      });
    }

    return {
      mensaje: "Stock actualizado correctamente",
      stock: serializarStock(actualizado, zonaHoraria),
    };
  },
  { soloDueño: true },
);

/*
 * DELETE /stock/{id} — BAJA LÓGICA.
 *
 * El original hacía un borrado físico y dejaba los movimientos huérfanos; en el
 * destino movimientos_stock.stockId es una FK NOT NULL, así que un borrado real
 * se llevaría puesto todo el historial de ventas del producto y falsearía las
 * estadísticas hacia atrás. Se marca `eliminadoEn` y los listados filtran por
 * eliminadoEn IS NULL (GET /stock, /stock/{id} y /stock/estadisticas); el
 * historial sigue mostrando los movimientos con el nombre real del producto.
 *
 * PERMISO: queda en "cualquier usuario logueado", como el original. Es
 * inconsistente (un empleado no puede editar una cantidad pero sí dar de baja el
 * producto) y probablemente sea un descuido, pero subirlo a soloDueño le quita a
 * los empleados algo que hoy pueden hacer: es una decisión del dueño, no del
 * port. Con la baja lógica, además, el daño de un borrado accidental ahora es
 * reversible (volver a dar de alta el producto con el mismo nombre lo reactiva).
 */
export const DELETE = rutaProtegida<{ id: string }>(async ({ params, tx }) => {
  const { id } = ParamIdStock.parse(params);

  // El filtro por eliminadoEn hace que dar de baja dos veces conteste 404, igual
  // que borrar dos veces en el original.
  const [dadoDeBaja] = await tx
    .update(stock)
    .set({ eliminadoEn: new Date() })
    .where(and(eq(stock.id, id), isNull(stock.eliminadoEn)))
    .returning({ id: stock.id });

  if (!dadoDeBaja) throw new ErrorApi("Stock no encontrado", 404);

  return { mensaje: "Stock eliminado correctamente" };
});

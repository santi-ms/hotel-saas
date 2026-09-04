import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { movimientosStock, stock } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  CATEGORIAS,
  ProductoNuevo,
  leerBody,
  mismoNombre,
  serializarStock,
} from "./_lib";

/*
 * POST /stock — alta o actualización de un producto ("upsert" por nombre).
 *
 * LA SEMÁNTICA RARA SE MANTIENE A PROPÓSITO: un POST sobre un nombre que ya
 * existe le pisa la cantidad en vez de devolver 409. Es raro para un POST, pero
 * el original devuelve dos mensajes distintos ("Stock creado correctamente" /
 * "Stock actualizado correctamente") y el panel de stock usa esta misma llamada
 * para las dos cosas: contestar 409 le rompería el flujo de reposición.
 *
 * Lo que sí se corrige: la cantidad reemplaza, no suma (igual que antes), pero
 * ahora la categoría también se aplica. El original la ignoraba en la rama
 * "ya existe", así que reponer un producto con la categoría corregida no
 * cambiaba nada y la UI quedaba desincronizada sin ningún error visible.
 */
export const POST = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const datos = ProductoNuevo.parse(await leerBody(req));
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    // Se busca incluyendo los dados de baja: el uniqueIndex (hotelId,
    // nombreProducto) no distingue eliminados, así que sin esto volver a dar de
    // alta un producto borrado terminaría en un 409 incomprensible para el
    // usuario, que en su pantalla no ve ese producto por ningún lado.
    const [existente] = await tx
      .select()
      .from(stock)
      .where(mismoNombre(datos.nombre_producto))
      // Si quedaron dos filas que solo difieren en mayúsculas o espacios (datos
      // migrados del original, que las permitía), gana la que sigue activa.
      .orderBy(sql`${stock.eliminadoEn} asc nulls first`, asc(stock.nombreProducto))
      .limit(1);

    if (existente) {
      const cantidadAnterior = existente.cantidad;
      const categoriaAnterior = existente.categoria;
      const estabaDadoDeBaja = existente.eliminadoEn !== null;

      const [actualizado] = await tx
        .update(stock)
        .set({
          // El nombre guardado NO se pisa con el que vino: si difieren solo en
          // mayúsculas o espacios es la misma mercadería, y renombrar acá sería
          // un efecto invisible para quien solo quiso reponer.
          categoria: datos.categoria,
          cantidad: datos.cantidad,
          cantidadMinima: datos.cantidad_minima,
          eliminadoEn: null,
          fechaActualizacion: new Date(),
        })
        .where(eq(stock.id, existente.id))
        .returning();

      /*
       * Auditoría. El original solo registraba movimiento si cambiaba la
       * cantidad, así que un cambio de categoría quedaba sin rastro; como ahora
       * la categoría sí se aplica, también se audita.
       *
       * Va en el mismo `tx` que el UPDATE: en el original registrar_movimiento
       * hacía su propio commit y podía quedar el stock modificado sin registro.
       */
      const cambioCantidad = cantidadAnterior !== datos.cantidad;
      const cambioCategoria = categoriaAnterior !== datos.categoria;

      if (estabaDadoDeBaja || cambioCantidad || cambioCategoria) {
        const partes = estabaDadoDeBaja
          ? ["Reactivación de producto dado de baja"]
          : ["Actualización manual de stock"];

        if (cambioCategoria) {
          partes.push(
            `Categoría: '${categoriaAnterior}' → '${datos.categoria}'`,
          );
        }

        await tx.insert(movimientosStock).values({
          hotelId: sesion.hotelId,
          stockId: actualizado.id,
          // Un alta se registra como "entrada" y una corrección como "ajuste",
          // igual que el original.
          tipo: estabaDadoDeBaja ? "entrada" : "ajuste",
          cantidadAnterior,
          cantidadNueva: actualizado.cantidad,
          diferencia: actualizado.cantidad - cantidadAnterior,
          motivo: partes.join(" | "),
          usuarioId: sesion.usuarioId,
        });
      }

      return {
        // Para el usuario, un producto que estaba dado de baja no existía: lo
        // está creando, no actualizando.
        mensaje: estabaDadoDeBaja
          ? "Stock creado correctamente"
          : "Stock actualizado correctamente",
        stock: serializarStock(actualizado, zonaHoraria),
      };
    }

    const [creado] = await tx
      .insert(stock)
      .values({
        hotelId: sesion.hotelId,
        nombreProducto: datos.nombre_producto,
        categoria: datos.categoria,
        cantidad: datos.cantidad,
        cantidadMinima: datos.cantidad_minima,
      })
      .returning();

    // Sin condición, igual que el original: incluso con cantidad 0 queda el
    // movimiento de creación (diferencia 0) para que el historial arranque.
    await tx.insert(movimientosStock).values({
      hotelId: sesion.hotelId,
      stockId: creado.id,
      tipo: "entrada",
      cantidadAnterior: 0,
      cantidadNueva: creado.cantidad,
      diferencia: creado.cantidad,
      motivo: "Creación inicial de stock",
      usuarioId: sesion.usuarioId,
    });

    return {
      mensaje: "Stock creado correctamente",
      stock: serializarStock(creado, zonaHoraria),
    };
  },
  { soloDueño: true },
);

/*
 * El original trataba la cadena vacía como "sin filtro" (era falsy en Python) y
 * cualquier otro valor iba directo al WHERE. Acá la columna es un enum de
 * Postgres: mandar "limpieza" reventaría con un error de casteo, así que se
 * valida antes y sale un 422 con el detalle.
 */
const Consulta = z.object({
  categoria: z.enum(CATEGORIAS).optional(),
});

/**
 * GET /stock — grilla principal. Array plano en la raíz, ordenado por nombre.
 * Sin paginado, igual que el original: el panel filtra y agrupa en memoria.
 */
export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);
  const crudo = url.searchParams.get("categoria")?.trim();
  const { categoria } = Consulta.parse({ categoria: crudo || undefined });

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  const filas = await tx
    .select()
    .from(stock)
    // Baja lógica: los eliminados desaparecen del catálogo pero conservan su
    // historial de ventas (ver DELETE en [id]/route.ts).
    .where(
      and(
        isNull(stock.eliminadoEn),
        categoria ? eq(stock.categoria, categoria) : undefined,
      ),
    )
    .orderBy(asc(stock.nombreProducto));

  return filas.map((f) => serializarStock(f, zonaHoraria));
});

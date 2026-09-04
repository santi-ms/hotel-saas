import { sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { stock, type MovimientoStock, type Stock } from "@/db/schema";
import { ErrorApi } from "@/lib/api";
import { partesEn } from "@/lib/fechas";

/*
 * Helpers del dominio stock.
 *
 * TRES CONTRATOS QUE NO SE TOCAN:
 *
 * 1. Los campos salen en snake_case (nombre_producto, cantidad_minima,
 *    fecha_actualizacion, cantidad_anterior...). Drizzle devuelve camelCase, así
 *    que cada handler serializa explícitamente. Devolver la fila cruda rompería
 *    todas las pantallas de stock en silencio: undefined en pantalla, sin error.
 *
 * 2. Cada endpoint tiene su propia forma y así se queda: GET /stock y los dos
 *    historiales devuelven ARRAY en la raíz, GET /stock/{id} el objeto plano,
 *    POST y PUT devuelven {mensaje, stock}, DELETE solo {mensaje}. Uniformarlas
 *    "porque queda más prolijo" rompe el frontend.
 *
 * 3. La asimetría entre los dos historiales es del original y el frontend
 *    depende de ella: /stock/{id}/historial trae usuario_id y NO trae el nombre
 *    del producto; /stock/historial trae nombre_producto y categoria y NO trae
 *    usuario_id.
 */

export const CATEGORIAS = ["bebidas", "comidas"] as const;

/*
 * El toLowerCase() no es decorativo: Postgres devuelve los uuid en minúscula, y
 * un id en mayúsculas en la URL haría fallar comparaciones en memoria.
 */
export const ParamIdStock = z.object({
  id: z.string().toLowerCase().uuid("Identificador de producto inválido"),
});

/**
 * Un body vacío o roto hace que req.json() tire SyntaxError, que manejarError()
 * no reconoce: terminaría en un 500 "Error interno" más un console.error por
 * request. FastAPI contestaba 422 acá, así que se traduce.
 */
export async function leerBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ErrorApi("Body JSON inválido", 422);
  }
}

/* ─────────── ENTRADA ─────────── */

/*
 * El original no validaba NADA: aceptaba categoría "" o "limpieza", cantidades
 * negativas y nombres sin recortar. Se corrige acá:
 *   - categoria contra el enum categoria_stock de la base (antes se guardaba
 *     cualquier string y después no aparecía en ninguna rama de por_categoria);
 *   - cantidad y cantidad_minima >= 0 (una cantidad negativa hacía que el
 *     producto figurara como agotado en las estadísticas);
 *   - nombre con trim (el POST comparaba sin recortar y el PUT guardaba
 *     recortado, así que se generaban duplicados " Coca" / "Coca").
 *
 * z.coerce en los números por tolerancia: Pydantic aceptaba "5" y el formulario
 * viejo manda strings en algunos navegadores.
 */
export const ProductoNuevo = z.object({
  nombre_producto: z
    .string()
    .trim()
    .min(1, "El nombre del producto es obligatorio")
    .max(120),
  categoria: z.enum(CATEGORIAS),
  cantidad: z.coerce.number().int().min(0, "La cantidad no puede ser negativa"),
  cantidad_minima: z.coerce
    .number()
    .int()
    .min(0, "La cantidad mínima no puede ser negativa")
    .default(0),
});

/*
 * Todos opcionales: ausente (o null) quiere decir "no tocar este campo", igual
 * que el Optional[...] = None del original. Un body {} es válido y no cambia
 * nada.
 */
export const ProductoEditado = z.object({
  nombre_producto: z.string().trim().min(1).max(120).nullish(),
  categoria: z.enum(CATEGORIAS).nullish(),
  cantidad: z.coerce
    .number()
    .int()
    .min(0, "La cantidad no puede ser negativa")
    .nullish(),
  cantidad_minima: z.coerce
    .number()
    .int()
    .min(0, "La cantidad mínima no puede ser negativa")
    .nullish(),
  motivo: z.string().trim().max(300).nullish(),
});

/**
 * Compara por nombre normalizado (sin espacios de más, sin distinguir
 * mayúsculas).
 *
 * El original deduplicaba con igualdad exacta y case-sensitive, así que "Coca
 * Cola", "coca cola" y "Coca Cola " convivían como tres productos distintos y
 * después el descuento por venta tomaba cualquiera de los tres. El uniqueIndex
 * (hotelId, nombreProducto) del destino ataja solo el caso idéntico; esta
 * comparación cierra el resto en la capa de aplicación.
 */
export function mismoNombre(nombre: string): SQL {
  return sql`lower(trim(${stock.nombreProducto})) = ${normalizarNombre(nombre)}`;
}

/** Misma normalización que `mismoNombre`, para comparar en memoria. */
export function normalizarNombre(nombre: string): string {
  return nombre.trim().toLowerCase();
}

/* ─────────── SALIDA ─────────── */

export type StockSerializado = {
  id: string;
  nombre_producto: string;
  categoria: Stock["categoria"];
  cantidad: number;
  cantidad_minima: number;
  fecha_actualizacion: string;
};

export type MovimientoSerializado = {
  id: string;
  stock_id: string;
  tipo: MovimientoStock["tipo"];
  cantidad_anterior: number;
  cantidad_nueva: number;
  diferencia: number;
  motivo: string | null;
  usuario_id: string | null;
  fecha: string;
  // Columnas nuevas del destino, agregadas al final para no alterar el orden
  // de las que ya consume el frontend. cantidad_solicitada explica por qué una
  // venta puede tener diferencia -2 habiendo salido 5 unidades (clampeo a 0).
  cantidad_solicitada: number | null;
  pedido_id: string | null;
};

/**
 * Fecha en formato local del hotel CON offset: "2026-09-03T10:15:00-03:00".
 *
 * El original serializaba todo con obtener_fecha_argentina(), o sea siempre con
 * offset -03:00. En el destino los timestamps se guardan en UTC, así que un
 * toISOString() pelado devolvería "...T13:15:00.000Z": mismo instante, string
 * distinto. Cualquier frontend que haga split("T")[0] mostraría un día corrido
 * para las horas de la noche. Se emite en la zona del hotel para que el string
 * signifique lo mismo que antes.
 */
export function aIsoLocal(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");

  const comoUtc = Date.UTC(p.año, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  const desfaseMin = Math.round((comoUtc - instante.getTime()) / 60_000);
  const signo = desfaseMin < 0 ? "-" : "+";
  const abs = Math.abs(desfaseMin);

  return (
    `${p.año}-${dd(p.mes)}-${dd(p.dia)}` +
    `T${dd(p.hora)}:${dd(p.minuto)}:${dd(p.segundo)}` +
    `${signo}${dd(Math.floor(abs / 60))}:${dd(abs % 60)}`
  );
}

export function serializarStock(
  fila: Stock,
  zonaHoraria: string,
): StockSerializado {
  return {
    id: fila.id,
    nombre_producto: fila.nombreProducto,
    categoria: fila.categoria,
    cantidad: fila.cantidad,
    cantidad_minima: fila.cantidadMinima,
    fecha_actualizacion: aIsoLocal(fila.fechaActualizacion, zonaHoraria),
  };
}

export function serializarMovimiento(
  fila: MovimientoStock,
  zonaHoraria: string,
): MovimientoSerializado {
  return {
    id: fila.id,
    stock_id: fila.stockId,
    tipo: fila.tipo,
    cantidad_anterior: fila.cantidadAnterior,
    cantidad_nueva: fila.cantidadNueva,
    diferencia: fila.diferencia,
    motivo: fila.motivo,
    usuario_id: fila.usuarioId,
    fecha: aIsoLocal(fila.fecha, zonaHoraria),
    cantidad_solicitada: fila.cantidadSolicitada,
    pedido_id: fila.pedidoId,
  };
}

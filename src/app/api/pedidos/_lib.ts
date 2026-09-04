import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { TenantDb } from "@/db";
import {
  habitaciones,
  itemsPedido,
  movimientosStock,
  stock,
  type Pedido,
} from "@/db/schema";
import { ErrorApi } from "@/lib/api";

/*
 * Helpers compartidos por los endpoints de pedidos.
 *
 * OJO CON LA CONVENCIÓN DE NOMBRES: a diferencia de otros dominios ya
 * portados (que usan camelCase porque su frontend fue reescrito), el
 * frontend de pedidos (VerPedidos.jsx / RegistrarPedido.jsx) es EXACTAMENTE
 * el mismo que usaba la API vieja y no se toca. Sigue mandando y esperando
 * los nombres de campo en snake_case (habitacion_id, forma_pago, pagado_at).
 * Por eso acá los esquemas de entrada y las respuestas usan snake_case: no es
 * descuido, es el contrato real que hay que sostener.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valida un path param como uuid. Si no lo es, 404 (nunca un 500 de Postgres por cast inválido). */
export function idDePedido(id: string): string {
  if (!UUID_RE.test(id)) throw new ErrorApi("Pedido no encontrado", 404);
  return id;
}

/**
 * Lee el body JSON. Un body vacío o roto hace que req.json() tire SyntaxError,
 * que manejarError() no reconoce y termina en un 500 "Error interno" (además de
 * un console.error por request). FastAPI contestaba 422 en ese caso, así que se
 * traduce acá. Misma convención que leerBody() del dominio reservas.
 */
export async function leerBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ErrorApi("Body JSON inválido", 422);
  }
}

export const ItemEntrada = z.object({
  descripcion: z.string().trim().min(1, "La descripción es obligatoria"),
  // El original aceptaba cantidad/precio negativos o en cero sin chequear
  // nada. Acá se valida (bug corregido) — el límite de cantidad además
  // coincide con el min="1" que ya tiene el input del formulario viejo.
  cantidad: z.number().int().positive("La cantidad debe ser mayor a 0"),
  precio: z.number().nonnegative("El precio no puede ser negativo"),
  // Nuevo y opcional: el frontend actual no lo manda (matchea por nombre,
  // ver más abajo), pero si en el futuro un cliente lo manda, se usa para
  // descontar stock exacto en vez de adivinar.
  stock_id: z.string().uuid().optional(),
});

export const PedidoEntrada = z.object({
  // El original no validaba lista vacía; acá se exige al menos un item.
  items: z.array(ItemEntrada).min(1, "El pedido necesita al menos un item"),
  // OJO: esto NO es el uuid de la habitación. El frontend (input "Número de
  // habitación") manda el número de habitación de toda la vida, tal cual lo
  // hacía contra la API vieja donde el id de Habitacion y su número
  // coincidían. Acá se resuelve contra habitaciones.numero (ver
  // resolverHabitacionPorNumero) y se guarda el uuid real.
  habitacion_id: z.number().int().positive().nullable().optional(),
  externo: z.boolean().optional().default(false),
  forma_pago: z.string().trim().max(50).nullable().optional(),
  estado: z.string().trim().nullable().optional(),
});

export type ItemEntradaT = z.infer<typeof ItemEntrada>;
export type PedidoEntradaT = z.infer<typeof PedidoEntrada>;

export const ESTADOS_POST = new Set(["PENDIENTE", "PAGADO"]);
export const ESTADOS_PUT = new Set(["PENDIENTE", "PAGADO", "CANCELADO"]);

/**
 * Normaliza el estado como lo hacía el POST original: "" y null cuentan como
 * ausente (para que se infiera más abajo). El PUT NO usa esta función: ahí
 * "" es un valor presente pero inválido, no ausente (ver notas de la spec).
 */
export function normalizarEstadoPost(
  valor: string | null | undefined,
): string | null {
  if (!valor) return null;
  const limpio = valor.trim().toUpperCase();
  return limpio || null;
}

export function montoTotal(
  items: { cantidad: number; precio: number }[],
): number {
  return items.reduce((acc, it) => acc + it.cantidad * it.precio, 0);
}

/** JSON de compatibilidad para pedidos.detalle (VerPedidos.jsx lo usa como fallback de búsqueda). */
export function detalleJson(
  items: { descripcion: string; cantidad: number; precio: number }[],
): string {
  return JSON.stringify(
    items.map((it) => ({
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      precio: it.precio,
    })),
  );
}

/**
 * Traduce el "número de habitación" que manda el frontend al uuid real de
 * `habitaciones`. Sin esto, todo pedido con habitación asignada rompería:
 * la columna nueva es una FK a un uuid, no al número que el mostrador tipea.
 */
export async function resolverHabitacionPorNumero(
  tx: TenantDb,
  numero: number,
): Promise<string> {
  const [habitacion] = await tx
    .select({ id: habitaciones.id })
    .from(habitaciones)
    .where(eq(habitaciones.numero, numero))
    .limit(1);

  if (!habitacion) {
    throw new ErrorApi(`No existe la habitación número ${numero}`, 400);
  }
  return habitacion.id;
}

/* ─────────── STOCK ─────────── */

type StockRow = typeof stock.$inferSelect;

/**
 * Busca en `bebidas` el producto que matchea la descripción de un item,
 * reproduciendo la heurística del original: exacto case-insensitive, o
 * substring del nombre del producto dentro de la descripción (solo si el
 * nombre tiene 5+ caracteres, para que "Coca" no pegue con "Coca Cola").
 * Solo se usa cuando el item no trae stock_id explícito.
 */
function matchearProducto(
  descripcion: string,
  bebidas: StockRow[],
): StockRow | null {
  const limpia = descripcion.trim().toLowerCase();
  for (const s of bebidas) {
    const nombre = s.nombreProducto.trim().toLowerCase();
    if (nombre === limpia) return s;
    if (nombre.length >= 5 && limpia.includes(nombre)) return s;
  }
  return null;
}

/**
 * Descuenta stock por los items de un pedido y deja rastro en
 * movimientos_stock (tipo "venta") referenciando pedidoId. Reproduce el
 * clampeo a 0 del original (no hay 409 por falta de stock: es una decisión
 * de producto, no un bug), pero corrige el rastro: guarda cantidadSolicitada
 * para que el ranking de más vendidos no subestime cuando el clampeo se
 * activó (stock 2, venta 5 => diferencia -2, cantidadSolicitada 5).
 *
 * `aplicar = false` calcula los matches (para poblar items_pedido.stock_id)
 * sin tocar stock ni movimientos — lo usa el PUT cuando el pedido queda
 * CANCELADO: los items se registran igual, pero no consumen inventario.
 *
 * Corrige además el N+1 del original: acá es una sola consulta a `bebidas`
 * para todos los items del pedido, no un SELECT completo por item.
 */
export async function descontarStockPorItems(
  tx: TenantDb,
  hotelId: string,
  pedidoId: string,
  usuarioId: string,
  items: ItemEntradaT[],
  aplicar = true,
): Promise<(string | null)[]> {
  const bebidas = await tx
    .select()
    .from(stock)
    .where(and(eq(stock.categoria, "bebidas"), isNull(stock.eliminadoEn)));

  const idsExplicitos = [
    ...new Set(items.map((i) => i.stock_id).filter((v): v is string => !!v)),
  ];

  const porId = new Map<string, StockRow>();
  for (const s of bebidas) porId.set(s.id, s);

  if (idsExplicitos.length > 0) {
    const faltantes = idsExplicitos.filter((id) => !porId.has(id));
    if (faltantes.length > 0) {
      const extra = await tx
        .select()
        .from(stock)
        .where(and(inArray(stock.id, faltantes), isNull(stock.eliminadoEn)));
      for (const s of extra) porId.set(s.id, s);
    }
  }

  const matches: (string | null)[] = [];

  for (const item of items) {
    const producto = item.stock_id
      ? (porId.get(item.stock_id) ?? null)
      : matchearProducto(item.descripcion, bebidas);

    matches.push(producto?.id ?? null);
    if (!producto || !aplicar) continue;

    const cantidadAnterior = producto.cantidad;
    const cantidadNueva = Math.max(0, cantidadAnterior - item.cantidad);
    const diferencia = cantidadNueva - cantidadAnterior;

    await tx
      .update(stock)
      .set({ cantidad: cantidadNueva, fechaActualizacion: new Date() })
      .where(eq(stock.id, producto.id));

    await tx.insert(movimientosStock).values({
      hotelId,
      stockId: producto.id,
      tipo: "venta",
      cantidadAnterior,
      cantidadNueva,
      diferencia,
      cantidadSolicitada: item.cantidad,
      motivo: `Venta: ${item.descripcion} x${item.cantidad}`,
      pedidoId,
      usuarioId,
    });

    // Si el mismo producto aparece dos veces en el pedido, la segunda pasada
    // tiene que ver la cantidad ya descontada por la primera.
    producto.cantidad = cantidadNueva;
  }

  return matches;
}

/**
 * Repone el stock que este pedido tiene descontado NETO en este momento:
 * suma la diferencia de todos sus movimientos "venta" y "entrada" (los
 * "entrada" son reposiciones anteriores, si las hubo) y, si el neto por
 * producto quedó negativo, crea un movimiento "entrada" que lo vuelve a
 * cero con las unidades que REALMENTE se descontaron — no la cantidad
 * solicitada: si el clampeo a 0 dejó unidades "perdidas", esas nunca
 * salieron y no hay que inventar stock de la nada.
 *
 * Es IDEMPOTENTE a propósito: se llama sin condición al cancelar, borrar, y
 * como primer paso de editar (reponer neto y volver a descontar con los
 * items nuevos). Si ya no queda nada pendiente de reponer (por ejemplo, un
 * DELETE sobre un pedido que ya se había cancelado antes), no hace nada —
 * evita reponer dos veces lo mismo.
 *
 * CORRECCIÓN DEL BUG MÁS GRAVE DEL DOMINIO: el original nunca reponía stock
 * ni al cancelar ni al borrar un pedido, así que el inventario se desangraba
 * con cada pedido cargado por error.
 */
export async function reponerStockDePedido(
  tx: TenantDb,
  hotelId: string,
  pedidoId: string,
  usuarioId: string,
): Promise<void> {
  const movimientos = await tx
    .select()
    .from(movimientosStock)
    .where(eq(movimientosStock.pedidoId, pedidoId));

  const netoPorStock = new Map<string, number>();
  for (const m of movimientos) {
    if (m.tipo !== "venta" && m.tipo !== "entrada") continue;
    netoPorStock.set(m.stockId, (netoPorStock.get(m.stockId) ?? 0) + m.diferencia);
  }

  for (const [stockId, neto] of netoPorStock) {
    if (neto >= 0) continue; // ya está repuesto (o nunca descontó neto)
    const unidades = -neto;

    const [productoActual] = await tx
      .select()
      .from(stock)
      .where(eq(stock.id, stockId))
      .limit(1);
    if (!productoActual) continue; // el producto ya no existe (no debería, pero por las dudas)

    const cantidadAnterior = productoActual.cantidad;
    const cantidadNueva = cantidadAnterior + unidades;

    await tx
      .update(stock)
      .set({ cantidad: cantidadNueva, fechaActualizacion: new Date() })
      .where(eq(stock.id, productoActual.id));

    await tx.insert(movimientosStock).values({
      hotelId,
      stockId: productoActual.id,
      tipo: "entrada",
      cantidadAnterior,
      cantidadNueva,
      diferencia: cantidadNueva - cantidadAnterior,
      motivo: "Reposición por cancelación/edición de pedido",
      pedidoId,
      usuarioId,
    });
  }
}

/* ─────────── SERIALIZACIÓN ─────────── */

export type PedidoSerializado = {
  id: string;
  items: { descripcion: string; cantidad: number; precio: number }[];
  monto: number;
  habitacion_id: number | null;
  externo: boolean;
  forma_pago: string | null;
  estado: string;
  pagado_at: string | null;
  fecha: string;
};

/**
 * Arma la respuesta que espera VerPedidos.jsx / RegistrarPedido.jsx: junta
 * cada pedido con sus items_pedido y traduce habitacionId (uuid) de vuelta
 * al número de habitación, porque eso es lo que el frontend sabe mostrar y
 * reenviar (ver resolverHabitacionPorNumero).
 */
export async function conItems(
  tx: TenantDb,
  filas: Pedido[],
): Promise<PedidoSerializado[]> {
  if (filas.length === 0) return [];

  const ids = filas.map((f) => f.id);
  const items = await tx
    .select()
    .from(itemsPedido)
    .where(inArray(itemsPedido.pedidoId, ids));

  const habitacionIds = [
    ...new Set(filas.map((f) => f.habitacionId).filter((v): v is string => !!v)),
  ];
  const numeroPorHabitacion = new Map<string, number>();
  if (habitacionIds.length > 0) {
    const filasHab = await tx
      .select({ id: habitaciones.id, numero: habitaciones.numero })
      .from(habitaciones)
      .where(inArray(habitaciones.id, habitacionIds));
    for (const h of filasHab) numeroPorHabitacion.set(h.id, h.numero);
  }

  const itemsPorPedido = new Map<string, typeof items>();
  for (const it of items) {
    const lista = itemsPorPedido.get(it.pedidoId) ?? [];
    lista.push(it);
    itemsPorPedido.set(it.pedidoId, lista);
  }

  return filas.map((p) => ({
    id: p.id,
    items: (itemsPorPedido.get(p.id) ?? []).map((it) => ({
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      precio: it.precioUnitario,
    })),
    monto: p.monto,
    habitacion_id: p.habitacionId
      ? (numeroPorHabitacion.get(p.habitacionId) ?? null)
      : null,
    externo: p.externo,
    forma_pago: p.formaPago,
    estado: p.estado,
    pagado_at: p.pagadoEn ? p.pagadoEn.toISOString() : null,
    fecha: p.fecha.toISOString(),
  }));
}

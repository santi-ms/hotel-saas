import { asc } from "drizzle-orm";
import { itemsPedido, pedidos } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import {
  ESTADOS_POST,
  PedidoEntrada,
  conItems,
  descontarStockPorItems,
  detalleJson,
  leerBody,
  montoTotal,
  normalizarEstadoPost,
  resolverHabitacionPorNumero,
} from "./_lib";

/*
 * POST /pedidos — registrar un consumo (interno o externo).
 *
 * El stock se descuenta acá SIEMPRE que haya match, sea el pedido PENDIENTE o
 * PAGADO: el trago sale de la heladera cuando se sirve, no cuando se cobra.
 * Eso es correcto y se mantiene igual que el original. Lo que se corrige es
 * que ahora, si el pedido se cancela o se borra después, ese stock vuelve
 * (ver [id]/route.ts) — el original lo perdía para siempre.
 */
export const POST = rutaProtegida(async ({ req, sesion, tx }) => {
  const datos = PedidoEntrada.parse(await leerBody(req));

  const habitacionId =
    datos.habitacion_id != null
      ? await resolverHabitacionPorNumero(tx, datos.habitacion_id)
      : null;

  const estadoNormalizado = normalizarEstadoPost(datos.estado);
  if (estadoNormalizado !== null && !ESTADOS_POST.has(estadoNormalizado)) {
    throw new ErrorApi("Estado inválido. Use PENDIENTE o PAGADO", 400);
  }

  const formaPagoTrim = datos.forma_pago?.trim() || null;

  // Si no vino estado, se infiere de si hay forma de pago (igual que el
  // original). El frontend actual siempre manda estado explícito; esto
  // queda como red de contención para otros consumidores de la API.
  const estadoFinal = (estadoNormalizado ??
    (formaPagoTrim ? "PAGADO" : "PENDIENTE")) as "PENDIENTE" | "PAGADO";

  if (estadoFinal === "PAGADO" && !formaPagoTrim) {
    throw new ErrorApi("Para estado PAGADO debe indicar forma_pago", 400);
  }

  const monto = montoTotal(datos.items);
  // Se mantiene poblado por compatibilidad: VerPedidos.jsx lo usa como
  // fallback de búsqueda cuando items no está disponible.
  const detalle = detalleJson(datos.items);
  const ahora = new Date();

  const [creado] = await tx
    .insert(pedidos)
    .values({
      hotelId: sesion.hotelId,
      detalle,
      monto,
      habitacionId,
      externo: datos.externo,
      // Se guarda NULL en vez de "" cuando no hay forma de pago: el original
      // usaba "" como sentinel para que los GET infirieran el estado, pero
      // acá el estado es un enum confiable y el sentinel ya no hace falta.
      formaPago: formaPagoTrim,
      estado: estadoFinal,
      pagadoEn: estadoFinal === "PAGADO" ? ahora : null,
      usuarioId: sesion.usuarioId,
      fecha: ahora,
    })
    .returning();

  const matches = await descontarStockPorItems(
    tx,
    sesion.hotelId,
    creado.id,
    sesion.usuarioId,
    datos.items,
  );

  await tx.insert(itemsPedido).values(
    datos.items.map((it, i) => ({
      hotelId: sesion.hotelId,
      pedidoId: creado.id,
      stockId: matches[i],
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      precioUnitario: it.precio,
    })),
  );

  // Forma de la respuesta original: NO incluye items, monto ni
  // habitacion_id. El frontend que necesite el pedido completo re-consulta
  // GET /pedidos (o /pedidos-dia).
  return {
    mensaje: "Pedido registrado correctamente",
    id: creado.id,
    estado: creado.estado,
    forma_pago: creado.formaPago,
    fecha: creado.fecha.toISOString(),
  };
});

/*
 * GET /pedidos — histórico completo, sin filtros ni paginación.
 *
 * Se mantiene sin recortar a propósito: si el frontend hace sus propios
 * agrupamientos en memoria sobre el array completo, paginar acá le rompe
 * pantallas. Ver /pedidos/hoy y /pedidos-dia para las versiones acotadas.
 */
export const GET = rutaProtegida(async ({ tx }) => {
  const filas = await tx.select().from(pedidos).orderBy(asc(pedidos.fecha));
  return conItems(tx, filas);
});

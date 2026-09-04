import { and, asc, gte, lt } from "drizzle-orm";
import { pedidos } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { formatearYMD, rangoDelDia } from "@/lib/fechas";
import { conItems } from "../pedidos/_lib";

/*
 * GET /pedidos-dia?fecha=YYYY-MM-DD — pedidos de un día calendario puntual.
 *
 * OJO CON LA RUTA: es /pedidos-dia con GUION, sibling de /pedidos, NO
 * /pedidos/dia. RegistrarPedido.jsx pega directo a esa URL
 * (`${API_BASE_URL}/pedidos-dia?fecha=...`); si esto se sirviera anidado
 * bajo /pedidos, el frontend (que no se toca) rompería en cada carga del
 * panel de "pedidos de hoy". Por eso el archivo vive en su propia carpeta
 * de nivel superior en vez de en pedidos/dia/route.ts.
 */
export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);
  const fecha = url.searchParams.get("fecha");

  // El original exigía el query param con Query(...) (422 si falta) y
  // recién después validaba el formato con strptime (400 si es otra cosa).
  if (!fecha) throw new ErrorApi("Falta el parámetro fecha", 422);
  if (!fechaValida(fecha)) throw new ErrorApi("Formato de fecha inválido", 400);

  const hotel = await configHotel(tx, sesion.hotelId);
  const { desde, hasta } = rangoDelDia(hotel.zonaHoraria, fecha);

  // instanteLocal() desborda en silencio: "2025-02-31" terminaría devolviendo
  // los pedidos del 3 de marzo con cara de respuesta correcta. El original
  // parseaba con strptime, que SÍ rechaza esa fecha con 400, así que sin este
  // chequeo el port es menos estricto que lo que porta. Mismo guard que
  // /reservas/dia (src/app/api/reservas/dia/route.ts).
  if (formatearYMD(desde, hotel.zonaHoraria) !== fecha) {
    throw new ErrorApi("Formato de fecha inválido", 400);
  }

  const filas = await tx
    .select()
    .from(pedidos)
    .where(and(gte(pedidos.fecha, desde), lt(pedidos.fecha, hasta)))
    .orderBy(asc(pedidos.fecha));

  return conItems(tx, filas);
});

/**
 * YYYY-MM-DD con mes 01-12 y día 01-31. Las combinaciones imposibles (31/02)
 * pasan por acá y las corta el chequeo de desborde de arriba, que compara el
 * día que pidió el cliente contra el día que realmente quedó en el rango.
 */
function fechaValida(texto: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!m) return false;
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31;
}

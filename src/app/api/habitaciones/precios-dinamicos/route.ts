import { and, asc, gt, lt, ne } from "drizzle-orm";
import { z } from "zod";
import { habitaciones, reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { fechaLocalAInstante } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import {
  calcularPrecioDinamico,
  calcularTasaDisponibilidad,
} from "@/lib/precios";

/*
 * Cotización: todas las habitaciones con su precio dinámico para un rango, más
 * un flag de si están libres. Lo consume la pantalla de armado de reserva.
 *
 * CAMBIO DE CONTRATO PARA EL FRONTEND: el original devolvía snake_case
 * (precio_actual, precio_fijo, precio_minimo, rango_precios). Acá va camelCase,
 * igual que el GET /habitaciones ya portado y que el resto del proyecto.
 * `precioActual` es el mismo número que el GET /habitaciones llama
 * `precioCalculado`.
 *
 * El original hacía ~3 consultas por habitación (recalculaba la ocupación de
 * todo el hotel adentro del loop): con 15 habitaciones, 45 viajes a la base por
 * request. Acá son 3 consultas fijas.
 */

const FECHA = /^(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})$/;

const Consulta = z.object({
  checkin: z.string().regex(FECHA, "Formato esperado YYYY-MM-DD"),
  checkout: z.string().regex(FECHA, "Formato esperado YYYY-MM-DD"),
});

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);

  // El frontend viejo manda fecha_checkin/fecha_checkout y el resto del port
  // usa checkin/checkout. Se aceptan los dos nombres para no dejar colgada
  // ninguna pantalla durante la migración.
  const datos = Consulta.parse({
    checkin:
      url.searchParams.get("checkin") ?? url.searchParams.get("fecha_checkin"),
    checkout:
      url.searchParams.get("checkout") ??
      url.searchParams.get("fecha_checkout"),
  });

  // El original clavaba el offset -03:00 en el código. Acá la fecha que escribe
  // el operador se interpreta en la zona horaria de SU hotel.
  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
  const desde = fechaLocalAInstante(datos.checkin, zonaHoraria);
  const hasta = fechaLocalAInstante(datos.checkout, zonaHoraria);

  // Corregido: el original aceptaba checkout <= checkin. Con el rango
  // degenerado el filtro de solapamiento no matcheaba nada, así que todo salía
  // disponible y al precio mínimo — un error de tipeo cotizaba barato.
  if (hasta <= desde) {
    throw new ErrorApi("El checkout tiene que ser posterior al checkin", 422);
  }

  const filas = await tx
    .select()
    .from(habitaciones)
    .orderBy(asc(habitaciones.numero));

  if (filas.length === 0) return [];

  const tasa = await calcularTasaDisponibilidad(tx, desde, hasta);

  // Una sola consulta para el flag `disponible` de todas las habitaciones.
  // Igual que en el original, 'completada' cuenta como ocupada: solo se
  // excluye 'cancelada'. No tocarlo sin avisar, mueve precios históricos.
  const solapadas = await tx
    .select({ habitacionId: reservas.habitacionId })
    .from(reservas)
    .where(
      and(
        lt(reservas.fechaCheckin, hasta),
        gt(reservas.fechaCheckout, desde),
        ne(reservas.estado, "cancelada"),
      ),
    );

  const ocupadas = new Set(solapadas.map((r) => r.habitacionId));

  return filas.map((h) => ({
    id: h.id,
    numero: h.numero,
    tipo: h.tipo,
    precioActual: calcularPrecioDinamico(h, tasa),
    precioMinimo: h.precioMinimo,
    precioMaximo: h.precioMaximo,
    precioFijo: h.precio,
    capacidad: h.capacidad,
    descripcion: h.descripcion,
    disponible: !ocupadas.has(h.id),
    // Mismo criterio de "hay rango" que usa calcularPrecioDinamico (truthiness,
    // heredada del `if not precio_minimo` de Python). El original mezclaba los
    // dos criterios y con precioMinimo == 0 informaba rango_precios=true
    // mientras cobraba el precio fijo.
    rangoPrecios: Boolean(h.precioMinimo && h.precioMaximo),
  }));
});

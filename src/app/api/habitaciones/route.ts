import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { habitaciones } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { calcularPrecioDinamico, calcularTasaDisponibilidad } from "@/lib/precios";

/*
 * Plantilla de ruta de dominio. Fijate que:
 *   - No hay `where(eq(habitaciones.hotelId, ...))` por ningún lado.
 *   - Igual devuelve solo las habitaciones de este hotel.
 *
 * Eso lo hace RLS: `tx` viene de withTenant(), que fijó app.current_hotel_id, y
 * la policy de Postgres filtra sola. Podés agregar el WHERE explícito si te da
 * más tranquilidad, pero no hace falta y no cambia el resultado.
 */

const NuevaHabitacion = z
  .object({
    numero: z.number().int().positive(),
    tipo: z.string().trim().min(1).max(50),
    precio: z.number().nonnegative().nullable().optional(),
    precioMinimo: z.number().nonnegative().nullable().optional(),
    precioMaximo: z.number().nonnegative().nullable().optional(),
    capacidad: z.number().int().positive().max(20).default(2),
    descripcion: z.string().trim().max(500).nullable().optional(),
  })
  .refine(
    (h) =>
      h.precioMinimo == null ||
      h.precioMaximo == null ||
      h.precioMaximo >= h.precioMinimo,
    { message: "El precio máximo no puede ser menor al mínimo", path: ["precioMaximo"] },
  );

export const GET = rutaProtegida(async ({ req, tx }) => {
  const url = new URL(req.url);
  const checkin = url.searchParams.get("checkin");
  const checkout = url.searchParams.get("checkout");

  const filas = await tx
    .select()
    .from(habitaciones)
    .orderBy(asc(habitaciones.numero));

  // Sin fechas se devuelve el precio configurado. Con fechas se calcula el
  // dinámico, una sola vez para todas.
  if (!checkin || !checkout) return filas;

  const desde = new Date(checkin);
  const hasta = new Date(checkout);

  if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime())) {
    throw new ErrorApi("Fechas inválidas", 422);
  }

  const tasa = await calcularTasaDisponibilidad(tx, desde, hasta);

  return filas.map((h) => ({
    ...h,
    precioCalculado: calcularPrecioDinamico(h, tasa),
  }));
});

export const POST = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const datos = NuevaHabitacion.parse(await req.json());

    const [existente] = await tx
      .select({ id: habitaciones.id })
      .from(habitaciones)
      .where(eq(habitaciones.numero, datos.numero))
      .limit(1);

    if (existente) {
      throw new ErrorApi(`Ya existe la habitación ${datos.numero}`, 409);
    }

    // hotelId va explícito porque es un INSERT: la policy lo valida con el
    // WITH CHECK, pero el valor hay que ponerlo.
    const [creada] = await tx
      .insert(habitaciones)
      .values({ ...datos, hotelId: sesion.hotelId })
      .returning();

    return creada;
  },
  { soloDueño: true },
);

import { eq } from "drizzle-orm";
import type { TenantDb } from "@/db";
import { hoteles, type Hotel } from "@/db/schema";
import { ErrorApi } from "./api";

/*
 * Configuración del hotel de la sesión.
 *
 * La zona horaria y la moneda no viajan en el JWT a propósito: si el dueño las
 * cambia, tendría que cerrar sesión para que apliquen. Se leen de la base
 * cuando hacen falta — es un SELECT por clave primaria, cuesta nada.
 *
 * `hoteles` no está bajo RLS (ver drizzle/siempre/aislamiento.sql), por eso el WHERE por
 * id es obligatorio acá.
 */
export async function configHotel(
  tx: TenantDb,
  hotelId: string,
): Promise<Hotel> {
  const [hotel] = await tx
    .select()
    .from(hoteles)
    .where(eq(hoteles.id, hotelId))
    .limit(1);

  if (!hotel) throw new ErrorApi("Hotel no encontrado", 404);
  return hotel;
}

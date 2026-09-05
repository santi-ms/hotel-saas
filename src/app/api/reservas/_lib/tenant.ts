import { eq } from "drizzle-orm";
import { db } from "@/db";
import { hoteles } from "@/db/schema";
import { ErrorApi } from "@/lib/api";

/*
 * Resolución del tenant para el ÚNICO endpoint público de escritura del
 * dominio: POST /api/reservas/web, el formulario del sitio del hotel.
 *
 * POR QUÉ ACÁ SE IMPORTA `db` Y NO `tx`
 * La regla del proyecto es que una ruta de dominio nunca toque el `db` global.
 * Esta es la excepción inevitable: para abrir withTenant() hace falta el
 * hotelId, y averiguarlo es justamente lo que se hace acá. Es el mismo patrón
 * que resolverHotelPorClave() en src/lib/claves-api.ts para el chatbot.
 *
 * La consulta es de solo lectura, filtra por slug y devuelve UN id. No lee
 * ninguna tabla de dominio, así que no hay forma de sacar datos de otro hotel
 * por este camino. `hoteles` además está fuera de RLS a propósito
 * (drizzle/siempre/aislamiento.sql), o sea que ni siquiera podría resolverse desde
 * adentro de una transacción con tenant ajeno.
 *
 * Este helper pertenece a src/lib/hotel.ts; queda en el dominio porque los
 * archivos compartidos no se tocan en este port. Ver `necesitaCompartido`.
 */

/**
 * De dónde sale el slug, en este orden:
 *   1. query string: /api/reservas/web?hotel=hotelsantino
 *   2. body: { "hotel": "..." } | { "hotelSlug": "..." } | { "slug": "..." }
 *
 * El sitio público de cada hotel ya sabe su propio slug, así que puede mandarlo
 * por cualquiera de los dos lados. La query string es la preferida porque
 * permite cachear/rutear por hotel sin leer el cuerpo.
 */
export function slugDeLaPeticion(
  url: URL,
  body: Record<string, unknown>,
): string {
  const candidatos = [
    url.searchParams.get("hotel"),
    url.searchParams.get("slug"),
    body.hotel,
    body.hotelSlug,
    body.slug,
  ];

  for (const c of candidatos) {
    if (typeof c === "string" && c.trim()) return c.trim().toLowerCase();
  }

  throw new ErrorApi(
    "Falta el identificador del hotel. Mandalo como ?hotel=<slug> en la URL " +
      "o como \"hotel\" en el body.",
    400,
  );
}

/**
 * Slug ⇒ hotelId. Un hotel dado de baja se comporta como inexistente: no hay
 * que darle a un desconocido forma de distinguir "no existe" de "no paga".
 */
export async function resolverHotelPorSlug(slug: string): Promise<string> {
  const [hotel] = await db
    .select({ id: hoteles.id, activo: hoteles.activo })
    .from(hoteles)
    .where(eq(hoteles.slug, slug))
    .limit(1);

  if (!hotel || !hotel.activo) throw new ErrorApi("Hotel no encontrado", 404);
  return hotel.id;
}

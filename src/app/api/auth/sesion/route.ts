import { eq } from "drizzle-orm";
import { hoteles } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { urlReservasDe } from "@/lib/url-publica";

/**
 * Quién soy y en qué hotel estoy. El frontend lo llama al montar para saber si
 * la cookie sigue viva y qué mostrar según el rol.
 */
export const GET = rutaProtegida(async ({ req, sesion, tx, acceso }) => {
  const [hotel] = await tx
    .select({
      id: hoteles.id,
      nombre: hoteles.nombre,
      slug: hoteles.slug,
      moneda: hoteles.moneda,
      zonaHoraria: hoteles.zonaHoraria,
    })
    .from(hoteles)
    .where(eq(hoteles.id, sesion.hotelId))
    .limit(1);

  return {
    usuario: {
      id: sesion.usuarioId,
      email: sesion.email,
      rol: sesion.rol,
    },
    // urlReservas: la página pública del hotel, completa. La muestra el
    // tablero del dueño apenas entra, que es cuando la necesita compartir.
    hotel: hotel && { ...hotel, urlReservas: urlReservasDe(req, hotel.slug) },
    // El panel lo usa para el aviso de arriba y para no ofrecer botones que
    // el servidor va a rechazar con 402. El bloqueo real es del servidor: esto
    // es para no hacerle perder el tiempo a la recepción.
    acceso,
  };
});

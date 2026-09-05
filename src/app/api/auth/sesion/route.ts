import { eq } from "drizzle-orm";
import { hoteles } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";

/**
 * Quién soy y en qué hotel estoy. El frontend lo llama al montar para saber si
 * la cookie sigue viva y qué mostrar según el rol.
 */
export const GET = rutaProtegida(async ({ sesion, tx, acceso }) => {
  const [hotel] = await tx
    .select({
      id: hoteles.id,
      nombre: hoteles.nombre,
      slug: hoteles.slug,
      plan: hoteles.plan,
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
    hotel,
    // El panel lo usa para el aviso de arriba y para no ofrecer botones que
    // el servidor va a rechazar con 402. El bloqueo real es del servidor: esto
    // es para no hacerle perder el tiempo a la recepción.
    acceso,
  };
});

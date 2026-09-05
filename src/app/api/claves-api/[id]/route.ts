import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { clavesApi } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";

/*
 * Revocación de una clave de API del chatbot.
 *
 * Es un DELETE que NO borra la fila: marca `revocadaEn`. La diferencia importa
 * el día que hay que revocar de apuro, que es justo cuando se quiere saber
 * cuándo fue la última vez que esa clave se usó y desde cuándo estaba dando
 * vueltas. Si se borrara la fila, la única pregunta que se puede hacer después
 * de una filtración —"¿alcanzó a usarla alguien?"— se queda sin respuesta.
 *
 * El efecto es inmediato: resolverHotelPorClave() filtra por
 * `revocadaEn IS NULL`, así que el próximo request del bot con esa clave se va
 * en 401 sin tocar ningún dato del hotel.
 *
 * AISLAMIENTO: `claves_api` está fuera de RLS (ver el comentario largo en
 * ../route.ts). El where lleva id Y hotelId en las dos consultas: sin el
 * hotelId, mandar el uuid de una clave ajena apagaría el chatbot de otro hotel.
 */

type Params = { id: string };

const idClave = z.string().uuid("Identificador de clave inválido");

export const DELETE = rutaProtegida<Params>(
  async ({ sesion, tx, params }) => {
    const id = idClave.parse(params.id);

    const [clave] = await tx
      .select({ id: clavesApi.id, revocadaEn: clavesApi.revocadaEn })
      .from(clavesApi)
      .where(and(eq(clavesApi.id, id), eq(clavesApi.hotelId, sesion.hotelId)))
      .limit(1);

    // Mismo 404 para "no existe" y para "es de otro hotel": confirmar que el
    // uuid existe en algún lado ya es contar algo que no hace falta contar.
    if (!clave) throw new ErrorApi("Clave no encontrada", 404);

    if (clave.revocadaEn !== null) {
      // Idempotente y sin pisar la fecha original: la primera revocación es el
      // dato que sirve para reconstruir qué pasó y cuándo.
      return { mensaje: "Esa clave ya estaba revocada", id: clave.id };
    }

    const [revocada] = await tx
      .update(clavesApi)
      .set({ revocadaEn: new Date() })
      .where(
        and(
          eq(clavesApi.id, id),
          eq(clavesApi.hotelId, sesion.hotelId),
          // Si entre el SELECT y el UPDATE alguien más la revocó, gana esa
          // fecha y este request no la corre hacia adelante.
          isNull(clavesApi.revocadaEn),
        ),
      )
      .returning({ id: clavesApi.id });

    if (!revocada) return { mensaje: "Esa clave ya estaba revocada", id };

    return { mensaje: "Clave revocada", id: revocada.id };
  },
  { soloDueño: true },
);

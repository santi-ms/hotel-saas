import { rutaPublica } from "@/lib/api";
import { verificarCron } from "@/lib/cron";
import { purgarIntentosViejos } from "@/lib/rate-limit";
import { conRegistro } from "@/lib/registro-cron";

/**
 * Borra las filas de rate limiting con más de un día.
 *
 * YA NO ESTÁ EN vercel.json: el plan Hobby admite dos crons por cuenta y el
 * tercero se ignoraba en silencio. La purga pasó a correr al final del cron de
 * suscripciones, que es el otro trabajo diario de mantenimiento.
 *
 * La ruta se mantiene para poder dispararla a mano, y para que vuelva a ser un
 * cron propio el día que la cuenta pase a un plan con más cupo.
 *
 * `conRegistro` va DESPUÉS de verificarCron a propósito: una llamada sin el
 * secreto no tiene que dejar fila. Si no, cualquiera que conozca la URL puede
 * llenar `corridas_cron` de corridas inventadas y —peor— hacer que
 * /api/cron/estado muestre esta tarea como recién ejecutada cuando en realidad
 * hace días que Vercel no la dispara.
 */
export const GET = rutaPublica(async (req) => {
  verificarCron(req);

  return conRegistro("purgar-intentos", async () => {
    const borradas = await purgarIntentosViejos();
    return { ok: true, borradas };
  });
});

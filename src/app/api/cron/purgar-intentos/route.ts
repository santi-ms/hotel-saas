import { rutaPublica } from "@/lib/api";
import { verificarCron } from "@/lib/cron";
import { purgarIntentosViejos } from "@/lib/rate-limit";
import { conRegistro } from "@/lib/registro-cron";

/**
 * Cron diario: borra las filas de rate limiting con más de un día.
 * Programado en vercel.json. Vercel lo invoca con GET.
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

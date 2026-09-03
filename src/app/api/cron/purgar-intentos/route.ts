import { rutaPublica } from "@/lib/api";
import { verificarCron } from "@/lib/cron";
import { purgarIntentosViejos } from "@/lib/rate-limit";

/**
 * Cron diario: borra las filas de rate limiting con más de un día.
 * Programado en vercel.json. Vercel lo invoca con GET.
 */
export const GET = rutaPublica(async (req) => {
  verificarCron(req);
  const borradas = await purgarIntentosViejos();
  return { ok: true, borradas };
});

import type { NextRequest } from "next/server";
import { ErrorApi } from "./api";

/*
 * Autenticación de los crons de Vercel.
 *
 * Vercel llama a las rutas de `vercel.json > crons` con el header
 * `Authorization: Bearer <CRON_SECRET>`. Sin esta verificación, cualquiera que
 * adivine la URL puede disparar el checkout automático o la purga cuando
 * quiera. La comparación es en tiempo constante para no filtrar el secreto
 * byte a byte por diferencia de tiempos.
 */
export function verificarCron(req: NextRequest): void {
  const esperado = process.env.CRON_SECRET;

  if (!esperado || esperado.length < 16) {
    throw new ErrorApi(
      "CRON_SECRET no configurado. Generalo con: openssl rand -hex 32",
      500,
    );
  }

  const recibido = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";

  if (!igualesEnTiempoConstante(recibido, esperado)) {
    throw new ErrorApi("No autorizado", 401);
  }
}

function igualesEnTiempoConstante(a: string, b: string): boolean {
  const ba = new TextEncoder().encode(a);
  const bb = new TextEncoder().encode(b);
  // Si difieren en largo, igual se recorre todo: el resultado ya es falso pero
  // el tiempo no delata en qué posición.
  let diff = ba.length ^ bb.length;
  const n = Math.max(ba.length, bb.length);
  for (let i = 0; i < n; i++) {
    diff |= (ba[i % ba.length] ?? 0) ^ (bb[i % bb.length] ?? 0);
  }
  return diff === 0;
}

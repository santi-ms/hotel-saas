import { createHash, randomBytes } from "node:crypto";

/*
 * Tokens de recuperación de contraseña. Mismo patrón que src/lib/claves-api.ts:
 * se guarda sólo el hash SHA-256 (ver src/db/schema.ts), nunca el
 * token en claro. Es aleatoriedad pura de 32 bytes, no una contraseña humana,
 * así que no hace falta pagar el costo de bcrypt para protegerlo.
 */

/** El enlace del mail vence a la hora de haberse pedido. */
export const DURACION_TOKEN_MS = 60 * 60 * 1000;

/** Genera un token nuevo. Devuelve el texto plano (va en el mail) y su hash (va a la base). */
export function generarTokenRecuperacion(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashearTokenRecuperacion(token) };
}

export function hashearTokenRecuperacion(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

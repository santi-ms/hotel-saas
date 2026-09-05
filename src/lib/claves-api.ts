import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { eq, isNull, and } from "drizzle-orm";
import { db } from "@/db";
import { clavesApi, hoteles } from "@/db/schema";

/*
 * Claves de API para los endpoints del chatbot.
 *
 * Los tres endpoints de WhatsApp no tienen sesión de usuario: los llama n8n /
 * Evolution API desde un servidor. En el sistema original eso no era un
 * problema porque había un solo hotel, así que el backend sabía de quién
 * hablaba sin preguntarle a nadie. Acá esos endpoints escriben en `clientes` y
 * `reservas`, así que tienen que decir a qué hotel pertenecen — y no alcanza
 * con que lo declaren, hay que verificarlo.
 *
 * Se guarda únicamente el SHA-256. La clave en claro se muestra una sola vez,
 * cuando se genera. Si el dueño la pierde, se revoca y se emite otra: no hay
 * forma de recuperarla, que es exactamente la propiedad que se busca.
 *
 * SHA-256 y no bcrypt a propósito. bcrypt es lento por diseño para resistir
 * fuerza bruta sobre contraseñas humanas, que son cortas y predecibles. Esta
 * clave son 32 bytes de aleatoriedad real: no hay diccionario que la ataque, y
 * el costo de bcrypt se pagaría en cada mensaje de WhatsApp.
 */

const PREFIJO = "hs_";

/** Genera una clave nueva. Devuelve el texto plano (única vez) y su hash. */
export function generarClave(): { clave: string; hash: string } {
  const clave = PREFIJO + randomBytes(32).toString("base64url");
  return { clave, hash: hashearClave(clave) };
}

export function hashearClave(clave: string): string {
  return createHash("sha256").update(clave).digest("hex");
}

/**
 * Traduce una clave al hotel al que pertenece.
 *
 * Devuelve null si no existe, si fue revocada o si el hotel está inactivo.
 * Nunca dice cuál de las tres cosas pasó: distinguirlas le confirmaría a quien
 * prueba claves al azar que acertó una que existió alguna vez.
 */
export async function resolverHotelPorClave(
  clave: string | null | undefined,
): Promise<string | null> {
  if (!clave || !clave.startsWith(PREFIJO)) return null;

  const hash = hashearClave(clave);

  // `claves_api` está fuera de RLS a propósito: es la consulta que averigua el
  // tenant, así que corre antes de poder fijarlo. Ver drizzle/siempre/aislamiento.sql.
  const filas = await db
    .select({ id: clavesApi.id, hotelId: clavesApi.hotelId, activo: hoteles.activo })
    .from(clavesApi)
    .innerJoin(hoteles, eq(hoteles.id, clavesApi.hotelId))
    .where(and(eq(clavesApi.hash, hash), isNull(clavesApi.revocadaEn)))
    .limit(1);

  const fila = filas[0];
  if (!fila || !fila.activo) return null;

  // Marca de último uso, para poder detectar claves olvidadas y revocarlas.
  // No se espera el resultado: si falla, el mensaje del huésped igual se
  // atiende. Es telemetría, no parte del camino crítico.
  void db
    .update(clavesApi)
    .set({ ultimoUsoEn: new Date() })
    .where(eq(clavesApi.id, fila.id))
    .catch(() => {});

  return fila.hotelId;
}

/** Comparación en tiempo constante, para comparar dos hashes sin filtrar. */
export function compararHashes(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

import { SignJWT, jwtVerify } from "jose";

/*
 * Firma y verificación de JWT. Separado de auth.ts porque este módulo tiene
 * que poder correr en el edge runtime (src/proxy.ts), donde `next/headers` y
 * bcrypt no están disponibles. Solo depende de jose, que es Web Crypto puro.
 */

export const COOKIE_SESION = "hs_sesion";

export type Rol = "dueño" | "empleado";

export type Sesion = {
  usuarioId: string;
  hotelId: string;
  rol: Rol;
  email: string;
};

const ALGORITMO = "HS256";
const DURACION = "12h";
export const DURACION_SEGUNDOS = 60 * 60 * 12;

let secretCache: Uint8Array | null = null;

/*
 * Se resuelve en el primer uso, no al importar: si validáramos al importar,
 * `next build` fallaría donde las variables no estén cargadas todavía. La
 * validación igual ocurre — en el primer login en vez de en el build.
 *
 * No hay valor por defecto a propósito. El original caía en
 * "clave-secreta-desarrollo-local-cambiar-en-produccion" si faltaba la
 * variable, o sea que un deploy mal configurado quedaba firmando con una clave
 * pública y cualquiera podía emitirse un token de dueño.
 */
function secret(): Uint8Array {
  if (secretCache) return secretCache;

  const raw = process.env.AUTH_SECRET;

  if (!raw || raw.length < 32) {
    throw new Error(
      "AUTH_SECRET falta o es muy corta (mínimo 32 caracteres). " +
        "Generá una con: openssl rand -base64 48",
    );
  }

  secretCache = new TextEncoder().encode(raw);
  return secretCache;
}

export async function crearToken(sesion: Sesion): Promise<string> {
  return new SignJWT({
    hotelId: sesion.hotelId,
    rol: sesion.rol,
    email: sesion.email,
  })
    .setProtectedHeader({ alg: ALGORITMO })
    .setSubject(sesion.usuarioId)
    .setIssuedAt()
    .setExpirationTime(DURACION)
    .sign(secret());
}

export async function leerToken(token: string): Promise<Sesion | null> {
  try {
    const { payload } = await jwtVerify(token, secret(), {
      algorithms: [ALGORITMO],
    });

    if (
      typeof payload.sub !== "string" ||
      typeof payload.hotelId !== "string" ||
      typeof payload.email !== "string" ||
      (payload.rol !== "dueño" && payload.rol !== "empleado")
    ) {
      return null;
    }

    return {
      usuarioId: payload.sub,
      hotelId: payload.hotelId,
      rol: payload.rol,
      email: payload.email,
    };
  } catch {
    // Vencido, firma inválida o payload corrupto: todos son "no hay sesión".
    return null;
  }
}

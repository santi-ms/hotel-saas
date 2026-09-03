import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";

/*
 * Autenticación con el hotel adentro del token.
 *
 * Diferencias deliberadas con el sistema original:
 *
 * 1. El token lleva `hotelId`. Sin eso no hay multi-tenancy posible: el
 *    backend no tendría forma de saber a qué hotel pertenece quien pregunta.
 *
 * 2. La cookie es httpOnly. El original guardaba el JWT en localStorage, que
 *    cualquier XSS puede leer. Una cookie httpOnly no es accesible desde JS.
 *
 * 3. No hay SECRET por defecto. El original caía en la string
 *    "clave-secreta-desarrollo-local-cambiar-en-produccion" si faltaba la
 *    variable — o sea que un deploy mal configurado quedaba con una clave
 *    pública, y cualquiera podía firmarse un token de dueño.
 */

let secretCache: Uint8Array | null = null;

/*
 * Se resuelve en el primer uso, no al importar el módulo: si validáramos al
 * importar, `next build` fallaría en cualquier entorno donde las variables no
 * estén cargadas todavía. La validación igual ocurre — solo que en el primer
 * login en vez de en el build.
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

const ALGORITMO = "HS256";
const DURACION = "12h";

export const COOKIE_SESION = "hs_sesion";

export type Rol = "dueño" | "empleado";

export type Sesion = {
  usuarioId: string;
  hotelId: string;
  rol: Rol;
  email: string;
};

/* ─────────── CONTRASEÑAS ─────────── */

export function hashearPassword(plano: string): Promise<string> {
  return bcrypt.hash(plano, 12);
}

export function verificarPassword(
  plano: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plano, hash);
}

/* ─────────── TOKENS ─────────── */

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
    // Token vencido, firma inválida o payload corrupto. Todos son "no hay
    // sesión" desde el punto de vista de quien llama.
    return null;
  }
}

/* ─────────── COOKIES ─────────── */

export async function guardarSesion(sesion: Sesion): Promise<void> {
  const token = await crearToken(sesion);
  const store = await cookies();

  store.set(COOKIE_SESION, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
}

export async function cerrarSesion(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_SESION);
}

export async function obtenerSesion(): Promise<Sesion | null> {
  const store = await cookies();
  const token = store.get(COOKIE_SESION)?.value;
  if (!token) return null;
  return leerToken(token);
}

/* ─────────── GUARDAS ─────────── */

export class ErrorAuth extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ErrorAuth";
  }
}

/** Devuelve la sesión o corta con 401. */
export async function requerirSesion(): Promise<Sesion> {
  const sesion = await obtenerSesion();
  if (!sesion) throw new ErrorAuth("No autenticado", 401);
  return sesion;
}

/** Igual que requerirSesion pero además exige rol dueño. Corta con 403. */
export async function requerirDueño(): Promise<Sesion> {
  const sesion = await requerirSesion();
  if (sesion.rol !== "dueño") {
    throw new ErrorAuth("Requiere rol de dueño", 403);
  }
  return sesion;
}

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import {
  COOKIE_SESION,
  DURACION_SEGUNDOS,
  crearToken,
  leerToken,
  type Sesion,
} from "./token";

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
 * 3. No hay SECRET por defecto (ver token.ts).
 *
 * La firma/verificación vive en token.ts para que el proxy (edge) pueda usarla
 * sin arrastrar bcrypt ni next/headers.
 */

export { COOKIE_SESION, crearToken, leerToken } from "./token";
export type { Sesion, Rol } from "./token";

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

/* ─────────── COOKIES ─────────── */

export async function guardarSesion(sesion: Sesion): Promise<void> {
  const token = await crearToken(sesion);
  const store = await cookies();

  store.set(COOKIE_SESION, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: DURACION_SEGUNDOS,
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

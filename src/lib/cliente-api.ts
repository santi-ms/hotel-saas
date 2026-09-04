/*
 * Cliente HTTP para el navegador.
 *
 * Reemplaza a lib/axiosInstance.js del original. Diferencias:
 *   - No maneja token: la sesión viaja en una cookie httpOnly que el navegador
 *     manda solo. No hay nada que leer de localStorage ni header que armar.
 *   - Ante 401 redirige a /login, igual que el interceptor original.
 *   - Los errores de la API (400/404/409/422) se lanzan como ErrorApiCliente
 *     con el mensaje del servidor y los detalles de validación de Zod, para que
 *     cada pantalla los muestre en un Toast sin parsear nada.
 */

export type DetalleValidacion = { campo: string; mensaje: string };

export class ErrorApiCliente extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detalles: DetalleValidacion[] = [],
  ) {
    super(message);
    this.name = "ErrorApiCliente";
  }

  /** Mensaje listo para mostrar: el general, o el primer detalle de campo. */
  get mensajeUsuario(): string {
    if (this.detalles.length > 0) {
      const d = this.detalles[0];
      return d.campo ? `${d.campo}: ${d.mensaje}` : d.mensaje;
    }
    return this.message;
  }
}

type Metodo = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

async function pedir<T>(
  metodo: Metodo,
  ruta: string,
  cuerpo?: unknown,
  params?: Record<string, string | number | boolean | null | undefined>,
): Promise<T> {
  const url = new URL(ruta, window.location.origin);

  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const respuesta = await fetch(url, {
    method: metodo,
    credentials: "same-origin",
    headers: cuerpo !== undefined ? { "Content-Type": "application/json" } : {},
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(15_000),
  });

  if (respuesta.status === 401) {
    // Sesión vencida o inválida. Mismo comportamiento que el interceptor del
    // original: a la pantalla de login. Se evita el loop si ya estamos ahí.
    if (!window.location.pathname.startsWith("/login")) {
      // Navegación dura a propósito, en contra de lo que sugiere la regla de
      // ESLint. router.push() conserva el árbol de React montado, y con él los
      // datos del hotel anterior en el estado de los componentes y en el caché
      // del router. En un sistema multi-tenant eso significa que la próxima
      // persona que entre en esa pestaña puede ver, aunque sea un instante,
      // reservas del hotel de la sesión anterior. Recargar entero es la única
      // forma barata de garantizar que no queda nada.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/login";
    }
    throw new ErrorApiCliente("Sesión vencida", 401);
  }

  const texto = await respuesta.text();
  const datos = texto ? JSON.parse(texto) : null;

  if (!respuesta.ok) {
    throw new ErrorApiCliente(
      datos?.error ?? `Error ${respuesta.status}`,
      respuesta.status,
      datos?.detalles ?? [],
    );
  }

  return datos as T;
}

export const api = {
  get: <T>(ruta: string, params?: Record<string, string | number | boolean | null | undefined>) =>
    pedir<T>("GET", ruta, undefined, params),
  post: <T>(ruta: string, cuerpo?: unknown) => pedir<T>("POST", ruta, cuerpo),
  put: <T>(ruta: string, cuerpo?: unknown) => pedir<T>("PUT", ruta, cuerpo),
  patch: <T>(ruta: string, cuerpo?: unknown) => pedir<T>("PATCH", ruta, cuerpo),
  delete: <T>(ruta: string) => pedir<T>("DELETE", ruta),
};

/** Extrae un mensaje mostrable de cualquier error atrapado en un catch. */
export function mensajeDeError(error: unknown, porDefecto = "Ocurrió un error"): string {
  if (error instanceof ErrorApiCliente) return error.mensajeUsuario;
  if (error instanceof Error && error.name === "TimeoutError") {
    return "El servidor tardó demasiado en responder";
  }
  if (error instanceof Error && error.message) return error.message;
  return porDefecto;
}

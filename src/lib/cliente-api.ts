/*
 * Cliente HTTP para el navegador.
 *
 * Reemplaza a lib/axiosInstance.js del original. Diferencias:
 *   - No maneja token: la sesión viaja en una cookie httpOnly que el navegador
 *     manda solo. No hay nada que leer de localStorage ni header que armar.
 *   - Ante 401 redirige a /login, igual que el interceptor original.
 *   - Ante 402 (suscripción sin permiso de escritura) avisa una sola vez con el
 *     mensaje del servidor, para que ninguna pantalla lo pierda en un catch.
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
  const cuerpoRespuesta = parsearCuerpo(texto);

  if (!respuesta.ok) {
    const { error: mensaje, detalles } = leerErrorDelCuerpo(
      cuerpoRespuesta.valido ? cuerpoRespuesta.datos : null,
    );

    const error = new ErrorApiCliente(
      mensaje ?? mensajePorEstado(respuesta.status),
      respuesta.status,
      detalles,
    );

    // 402: la suscripción no habilita a escribir. Ver programarAvisoSoloLectura.
    if (respuesta.status === 402) programarAvisoSoloLectura(error.mensajeUsuario);

    throw error;
  }

  /*
   * Un 2xx con un cuerpo que no es JSON no es un éxito: es alguien que no somos
   * nosotros contestando (el portal cautivo del wifi del hotel devuelve 200 con
   * su HTML de login, y algunos proxies hacen lo mismo). Devolver null acá haría
   * que la pantalla siga como si todo hubiera salido bien y recién se rompa al
   * leer un campo de la nada —"Cannot read properties of null"—, o directamente
   * al pintar. Un error con un texto entendible es mucho mejor que eso.
   */
  if (!cuerpoRespuesta.valido) {
    throw new ErrorApiCliente(
      "El servidor devolvió una respuesta que no entendemos. Revisá la " +
        "conexión y probá de nuevo",
      respuesta.status,
    );
  }

  return cuerpoRespuesta.datos as T;
}

/*
 * El cuerpo se parsea con tolerancia.
 *
 * Cuando el que contesta no es la aplicación —un 502 de la plataforma, la
 * pantalla de error de un proxy, el portal cautivo del wifi del hotel— el cuerpo
 * no viene en JSON, y JSON.parse tiraba un SyntaxError que la pantalla mostraba
 * tal cual: "Unexpected token '<'". Frente a un corte de red pasajero, eso hace
 * que un hotel al día crea que el sistema se rompió. Sin cuerpo, el mensaje sale
 * del código de estado, que al menos dice algo cierto.
 *
 * "No se pudo parsear" y "vino vacío" NO son lo mismo y por eso el resultado
 * lleva la marca: un 204 sin cuerpo es una respuesta legítima que vale null,
 * mientras que un HTML donde esperábamos JSON es un error que hay que lanzar.
 */
type CuerpoParseado = { valido: true; datos: unknown } | { valido: false };

function parsearCuerpo(texto: string): CuerpoParseado {
  if (!texto) return { valido: true, datos: null };
  try {
    return { valido: true, datos: JSON.parse(texto) };
  } catch {
    return { valido: false };
  }
}

/** Lee `error` y `detalles` de un cuerpo que puede no tener la forma esperada. */
function leerErrorDelCuerpo(datos: unknown): {
  error: string | null;
  detalles: DetalleValidacion[];
} {
  if (typeof datos !== "object" || datos === null) {
    return { error: null, detalles: [] };
  }

  const cuerpo = datos as { error?: unknown; detalles?: unknown };

  return {
    error: typeof cuerpo.error === "string" ? cuerpo.error : null,
    detalles: Array.isArray(cuerpo.detalles)
      ? (cuerpo.detalles as DetalleValidacion[])
      : [],
  };
}

/** Último recurso: el servidor no mandó texto, o lo que mandó no era nuestro. */
function mensajePorEstado(status: number): string {
  if (status === 402) {
    return (
      "La suscripción no está activa. Podés consultar todo, pero no cargar " +
      "cambios hasta regularizarla."
    );
  }
  if (status === 403) return "No tenés permiso para hacer esto";
  if (status === 404) return "No encontramos lo que buscabas";
  if (status >= 500) {
    return "El servidor tuvo un problema. Probá de nuevo en un momento";
  }
  return `Error ${status}`;
}

export const api = {
  get: <T>(ruta: string, params?: Record<string, string | number | boolean | null | undefined>) =>
    pedir<T>("GET", ruta, undefined, params),
  post: <T>(ruta: string, cuerpo?: unknown) => pedir<T>("POST", ruta, cuerpo),
  put: <T>(ruta: string, cuerpo?: unknown) => pedir<T>("PUT", ruta, cuerpo),
  patch: <T>(ruta: string, cuerpo?: unknown) => pedir<T>("PATCH", ruta, cuerpo),
  delete: <T>(ruta: string) => pedir<T>("DELETE", ruta),
};

/* ─────────── AVISO DE SOLO LECTURA (402) ─────────── */

/*
 * El servidor contesta 402 cuando la suscripción no habilita a escribir, con un
 * mensaje ya redactado para una persona ("La suscripción está suspendida por
 * falta de pago. Podés consultar todo, pero...").
 *
 * Ese mensaje no puede quedar librado al catch de cada pantalla. Hay guardados
 * masivos que se comen el error y sólo informan cuántos fallaron: contra un 402
 * la recepción vería "fallaron las habitaciones 3, 5 y 7" y ninguna pista de por
 * qué. Así que el aviso sale de acá, una vez, para toda la aplicación.
 *
 * El retraso de 250 ms es a propósito. Casi todas las pantallas ya muestran el
 * mismo texto en su propio catch con mensajeDeError(); esa espera alcanza para
 * enterarse de que alguien se hizo cargo y no repetir el mismo cartel dos veces.
 * Si nadie lo mostró, el aviso sale igual.
 */

export type AvisoSoloLectura = {
  /** Mensaje del servidor, listo para mostrar. */
  mensaje: string;
  /** true si ninguna pantalla lo mostró por su cuenta: hay que avisar nosotros. */
  hayQueMostrarlo: boolean;
};

type OyenteSoloLectura = (aviso: AvisoSoloLectura) => void;

const oyentesSoloLectura = new Set<OyenteSoloLectura>();

/** Devuelve la función para desuscribirse (sirve tal cual como cleanup de useEffect). */
export function suscribirSoloLectura(oyente: OyenteSoloLectura): () => void {
  oyentesSoloLectura.add(oyente);
  return () => {
    oyentesSoloLectura.delete(oyente);
  };
}

const MS_ESPERA_PANTALLA = 250;

let avisoPendiente: {
  mensaje: string;
  loMostroLaPantalla: boolean;
  temporizador: ReturnType<typeof setTimeout>;
} | null = null;

function programarAvisoSoloLectura(mensaje: string): void {
  // Un guardado masivo se puede chocar veinte 402 seguidos: con avisar una vez
  // alcanza y sobra.
  if (avisoPendiente) return;

  avisoPendiente = {
    mensaje,
    loMostroLaPantalla: false,
    temporizador: setTimeout(() => {
      const aviso = avisoPendiente;
      avisoPendiente = null;
      if (!aviso) return;

      for (const oyente of oyentesSoloLectura) {
        oyente({
          mensaje: aviso.mensaje,
          hayQueMostrarlo: !aviso.loMostroLaPantalla,
        });
      }
    }, MS_ESPERA_PANTALLA),
  };
}

/** Extrae un mensaje mostrable de cualquier error atrapado en un catch. */
export function mensajeDeError(error: unknown, porDefecto = "Ocurrió un error"): string {
  if (error instanceof ErrorApiCliente) {
    // La pantalla está por mostrar el 402 con sus propias palabras: que no le
    // salga además el aviso global diciendo exactamente lo mismo.
    if (error.status === 402 && avisoPendiente) {
      avisoPendiente.loMostroLaPantalla = true;
    }
    return error.mensajeUsuario;
  }
  if (error instanceof Error && error.name === "TimeoutError") {
    return "El servidor tardó demasiado en responder";
  }
  if (error instanceof Error && error.message) return error.message;
  return porDefecto;
}

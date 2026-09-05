import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { ErrorAuth, requerirSesion, requerirDueño, type Sesion } from "./auth";
import { resolverHotelPorClave } from "./claves-api";
import { accesoDelHotel, type Acceso } from "./suscripcion";
import { reportarError, type ContextoError } from "./observar";
import { withTenant, type TenantDb } from "@/db";

/*
 * Envoltorio para route handlers.
 *
 * El punto no es ahorrar líneas, es cerrar una clase de bug: el handler nunca
 * recibe el `db` global, solo un `tx` que ya está adentro de withTenant(). Para
 * escribir una query que cruce hoteles habría que importar `db` a mano, lo cual
 * salta a la vista en cualquier review. El camino fácil es el camino correcto.
 */

export type Contexto<P = Record<string, string>> = {
  req: NextRequest;
  sesion: Sesion;
  tx: TenantDb;
  params: P;
  /** Estado de la suscripción, por si el handler necesita mirarlo. */
  acceso: Acceso;
};

type Handler<P> = (ctx: Contexto<P>) => Promise<unknown>;

type Opciones = {
  /** Si es true, corta con 403 a los empleados. */
  soloDueño?: boolean;
  /**
   * Deja pasar la escritura aunque la suscripción esté suspendida.
   *
   * Es para las rutas SIN las cuales el hotel no podría volver a pagar: la
   * suscripción misma, el medio de pago, cerrar sesión. Bloquearlas sería
   * encerrar al cliente afuera y después pedirle que entre.
   */
  siempreDisponible?: boolean;
};

/** Métodos que cuentan como escribir. GET y HEAD siempre pasan. */
const METODOS_ESCRITURA = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function rutaProtegida<P = Record<string, string>>(
  handler: Handler<P>,
  opciones: Opciones = {},
) {
  return async (
    req: NextRequest,
    ctx: { params: Promise<P> } = { params: Promise.resolve({} as P) },
  ): Promise<NextResponse> => {
    // Fuera del try para que el catch pueda etiquetar el error con el hotel
    // aunque el fallo ocurra después de resolver la sesión.
    let sesionParaLog: Sesion | null = null;

    try {
      const sesion = opciones.soloDueño
        ? await requerirDueño()
        : await requerirSesion();
      sesionParaLog = sesion;

      const params = await ctx.params;

      const acceso = await accesoDelHotel(sesion.hotelId);

      // Solo lectura cuando no pagó. Se bloquea acá, en el servidor, y no
      // escondiendo botones: la API responde igual a quien la llame directo.
      if (
        !acceso.puedeEscribir &&
        !opciones.siempreDisponible &&
        METODOS_ESCRITURA.has(req.method)
      ) {
        throw new ErrorApi(
          acceso.aviso ??
            "La suscripción no está activa. Podés consultar, pero no cargar " +
              "cambios hasta regularizarla.",
          402, // Payment Required: dice exactamente qué pasa.
        );
      }

      const resultado = await withTenant(sesion.hotelId, (tx) =>
        Promise.resolve(handler({ req, sesion, tx, params, acceso })),
      );

      if (resultado instanceof NextResponse) return resultado;
      return NextResponse.json(resultado ?? { ok: true });
    } catch (error) {
      return manejarError(error, {
        ruta: new URL(req.url).pathname,
        metodo: req.method,
        hotelId: sesionParaLog?.hotelId,
      });
    }
  };
}

/** Para rutas públicas (login, signup, webhooks) que no tienen tenant todavía. */
export function rutaPublica(
  handler: (req: NextRequest) => Promise<unknown>,
) {
  return async (req: NextRequest): Promise<NextResponse> => {
    try {
      const resultado = await handler(req);
      if (resultado instanceof NextResponse) return resultado;
      return NextResponse.json(resultado ?? { ok: true });
    } catch (error) {
      return manejarError(error, {
        ruta: new URL(req.url).pathname,
        metodo: req.method,
      });
    }
  };
}

export type ContextoBot = {
  req: NextRequest;
  hotelId: string;
  tx: TenantDb;
};

/**
 * Para los endpoints del chatbot, que no tienen sesión de usuario.
 *
 * Los llama n8n / Evolution API con una clave de API en el header
 * `X-Clave-Api` (o `Authorization: Bearer hs_...`). La clave se traduce a un
 * hotel y recién ahí se abre la transacción con el tenant fijado.
 *
 * No usar `rutaPublica` para esto: esa NO fija tenant, así que cualquier
 * consulta de dominio adentro devolvería cero filas por RLS — y las escrituras
 * fallarían. Estos endpoints escriben en `clientes` y `reservas`.
 */
export function rutaBot(handler: (ctx: ContextoBot) => Promise<unknown>) {
  return async (req: NextRequest): Promise<NextResponse> => {
    let hotelParaLog: string | null = null;

    try {
      const cabecera = req.headers.get("authorization");
      const clave =
        req.headers.get("x-clave-api") ??
        (cabecera?.startsWith("Bearer ") ? cabecera.slice(7) : null);

      const hotelId = await resolverHotelPorClave(clave);
      if (!hotelId) throw new ErrorApi("Clave de API inválida", 401);
      hotelParaLog = hotelId;

      const resultado = await withTenant(hotelId, (tx) =>
        Promise.resolve(handler({ req, hotelId, tx })),
      );

      if (resultado instanceof NextResponse) return resultado;
      return NextResponse.json(resultado ?? { ok: true });
    } catch (error) {
      return manejarError(error, {
        ruta: new URL(req.url).pathname,
        metodo: req.method,
        hotelId: hotelParaLog ?? undefined,
      });
    }
  };
}

export class ErrorApi extends Error {
  constructor(
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
    this.name = "ErrorApi";
  }
}

function manejarError(
  error: unknown,
  contexto: ContextoError = {},
): NextResponse {
  if (error instanceof ErrorAuth || error instanceof ErrorApi) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }

  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: "Datos inválidos",
        detalles: error.issues.map((i) => ({
          campo: i.path.join("."),
          mensaje: i.message,
        })),
      },
      { status: 422 },
    );
  }

  const bd = traducirErrorPostgres(error);
  if (bd) return NextResponse.json({ error: bd.mensaje }, { status: bd.status });

  /*
   * Acá abajo está lo que nadie previó, que es justo lo que hay que mirar.
   *
   * Al cliente se le devuelve un mensaje genérico a propósito: el texto real
   * puede filtrar estructura de la base o de la infraestructura. El detalle
   * completo se va a Sentry, con la ruta y el hotel como etiquetas para poder
   * contestar la primera pregunta de cualquier reporte: ¿le pasa a todos o
   * solo a uno?
   *
   * `void` porque reportar no puede hacer esperar al request ni fallar con él.
   */
  void reportarError(error, contexto);
  return NextResponse.json({ error: "Error interno" }, { status: 500 });
}

/*
 * Traducción de violaciones de restricción.
 *
 * Las restricciones de la base son la última línea de defensa: atrapan lo que
 * la validación de la aplicación no vio, sobre todo las carreras entre dos
 * requests simultáneos. Pero si el error sale crudo, el usuario ve un 500 y
 * cree que el sistema se rompió, cuando en realidad el sistema lo protegió.
 *
 * Cada restricción con nombre propio tiene acá su mensaje en castellano.
 */
const MENSAJES_RESTRICCION: Record<string, { mensaje: string; status: number }> =
  {
    reservas_sin_solapamiento: {
      mensaje:
        "Esa habitación ya está reservada en esas fechas. Actualizá la " +
        "pantalla para ver la reserva que se cargó.",
      status: 409,
    },
    clientes_hotel_dni_celular_key: {
      mensaje: "Ya existe un cliente con ese DNI y ese celular.",
      status: 409,
    },
    habitaciones_hotel_numero_key: {
      mensaje: "Ya existe una habitación con ese número.",
      status: 409,
    },
    stock_hotel_producto_key: {
      mensaje: "Ya existe un producto con ese nombre.",
      status: 409,
    },
    usuarios_email_key: {
      mensaje: "Ya hay una cuenta con ese email.",
      status: 409,
    },
    hoteles_slug_key: {
      mensaje: "Ese identificador de hotel ya está en uso.",
      status: 409,
    },
    reservas_hotel_codigo_key: {
      mensaje: "Ese código de confirmación ya existe.",
      status: 409,
    },
  };

type ErrorPostgres = { code?: string; constraint?: string };

/*
 * Drizzle no deja pasar el error de Postgres tal cual: lo envuelve en un
 * DrizzleQueryError cuyo `message` es siempre "Failed query: insert into ..."
 * y cuelga el original de `cause`. Leer `error.code` de arriba devuelve
 * undefined, así que una violación de restricción terminaba como 500
 * "Error interno" en vez del 409 con el mensaje entendible.
 *
 * Se ve justo en el caso que más importa: cuando dos personas reservan la
 * misma habitación a la vez y la que pierde la carrera se choca contra la
 * restricción de exclusión en lugar de contra la verificación previa.
 */
function buscarErrorPostgres(error: unknown): ErrorPostgres | null {
  let actual: unknown = error;

  // El tope es por si alguna capa arma un ciclo de causas.
  for (let salto = 0; actual != null && salto < 10; salto++) {
    const candidato = actual as ErrorPostgres;
    if (typeof candidato.code === "string") return candidato;
    actual = (actual as { cause?: unknown }).cause;
  }

  return null;
}

export function traducirErrorPostgres(
  error: unknown,
): { mensaje: string; status: number } | null {
  const postgres = buscarErrorPostgres(error);
  if (!postgres) return null;

  const { code, constraint } = postgres;
  if (!code) return null;

  if (constraint && MENSAJES_RESTRICCION[constraint]) {
    return MENSAJES_RESTRICCION[constraint];
  }

  switch (code) {
    // exclusion_violation: hoy solo la usa el solapamiento de reservas.
    case "23P01":
      return {
        mensaje: "Esa habitación ya está reservada en esas fechas.",
        status: 409,
      };
    case "23505":
      return { mensaje: "Ese registro ya existe.", status: 409 };
    // foreign_key_violation: se apunta a algo que no existe, o se intenta
    // borrar algo que todavía está referenciado.
    case "23503":
      return {
        mensaje:
          "No se puede completar: el registro está vinculado a otro que " +
          "todavía existe.",
        status: 409,
      };
    default:
      return null;
  }
}

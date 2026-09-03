import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { ErrorAuth, requerirSesion, requerirDueño, type Sesion } from "./auth";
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
};

type Handler<P> = (ctx: Contexto<P>) => Promise<unknown>;

type Opciones = {
  /** Si es true, corta con 403 a los empleados. */
  soloDueño?: boolean;
};

export function rutaProtegida<P = Record<string, string>>(
  handler: Handler<P>,
  opciones: Opciones = {},
) {
  return async (
    req: NextRequest,
    ctx: { params: Promise<P> } = { params: Promise.resolve({} as P) },
  ): Promise<NextResponse> => {
    try {
      const sesion = opciones.soloDueño
        ? await requerirDueño()
        : await requerirSesion();

      const params = await ctx.params;

      const resultado = await withTenant(sesion.hotelId, (tx) =>
        Promise.resolve(handler({ req, sesion, tx, params })),
      );

      if (resultado instanceof NextResponse) return resultado;
      return NextResponse.json(resultado ?? { ok: true });
    } catch (error) {
      return manejarError(error);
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
      return manejarError(error);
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

function manejarError(error: unknown): NextResponse {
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

  // Un error no previsto no se le muestra al cliente: el mensaje puede filtrar
  // estructura de la base o de la infraestructura. Al log sí va completo.
  console.error("Error no manejado en ruta API:", error);
  return NextResponse.json({ error: "Error interno" }, { status: 500 });
}

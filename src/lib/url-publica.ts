import type { NextRequest } from "next/server";

/*
 * El origen público de la aplicación, para armar direcciones que salen del
 * sistema: la página de reservas de cada hotel, los enlaces de los mails, el
 * retorno de Mercado Pago.
 *
 * APP_URL manda. Si falta o no es una URL válida, se usa el host del request:
 * una variable mal cargada no puede ser la razón por la que un hotel no sepa
 * cuál es su página. La diferencia entre las dos fuentes importa cuando el
 * panel se abre por el alias *.vercel.app: con APP_URL la dirección que ve el
 * dueño es la del dominio propio, que es la que tiene que compartir.
 *
 * src/app/api/suscripcion/route.ts y el cron de suscripciones hacen esta
 * misma cuenta por su lado, con sus propios avisos en el log. Convendría que
 * pasaran por acá; no se tocaron para no mezclar ese cambio con éste.
 */
export function origenPublico(req: NextRequest): string {
  const configurado = process.env.APP_URL?.trim();
  if (configurado) {
    try {
      return new URL(configurado).origin;
    } catch {
      console.error(
        `[url-publica] APP_URL no es una URL válida ("${configurado}"); se usa ` +
          "el host del request.",
      );
    }
  }
  return req.nextUrl.origin;
}

/** La página pública de reservas de un hotel, completa, lista para compartir. */
export function urlReservasDe(req: NextRequest, slug: string): string {
  return `${origenPublico(req)}/h/${encodeURIComponent(slug)}/reservar`;
}

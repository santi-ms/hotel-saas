/*
 * Reporte de errores.
 *
 * EL PROBLEMA QUE RESUELVE
 *
 * Hoy los errores no salen de la salida estándar de Vercel, que se rota en
 * horas. Con un solo hotel eso alcanzaba porque el dueño del sistema era el
 * mismo que lo programó y se enteraba solo. Con veinte hoteles, un 500 que le
 * pasa a uno es invisible: ese hotel asume que "el sistema anda mal", deja de
 * cargar reservas ahí, y se va sin avisar. Y cuando sí llaman, los logs de ese
 * domingo ya no están.
 *
 * POR QUÉ NO ES UN SDK PESADO
 *
 * Un cliente HTTP contra el endpoint de "store" de Sentry alcanza para lo que
 * hace falta acá y no arrastra instrumentación automática, ni parcheo del
 * runtime, ni tres archivos de configuración. Si algún día hace falta trazas
 * distribuidas, se cambia; hoy sería peso sin uso.
 *
 * SIN SENTRY_DSN NO SE ROMPE NADA
 *
 * Igual que el correo y que Mercado Pago: sin la variable, el error se imprime
 * y listo. Es lo que permite desarrollar sin cuenta, y hace que una variable
 * que falta no pueda ser la razón por la que se cae un request.
 *
 * NUNCA BLOQUEA NI PROPAGA
 *
 * Reportar es telemetría: pasa fuera del camino crítico y traga sus propios
 * errores. Un fallo del servicio de monitoreo no puede ser lo que tire abajo
 * la carga de una reserva.
 */

export type ContextoError = {
  /** Ruta que falló, sin ids ni datos del huésped. */
  ruta?: string;
  metodo?: string;
  /** Hotel afectado. Sirve para responder "¿a quién le está pasando?". */
  hotelId?: string;
  /** Etiquetas cortas para agrupar. Nada de datos personales acá. */
  extra?: Record<string, string | number | boolean | null>;
};

const DSN = process.env.SENTRY_DSN?.trim();
const ENTORNO = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development";
const VERSION = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7);

/** DSN de Sentry desarmado en lo que hace falta para postear. */
const destino = (() => {
  if (!DSN) return null;

  try {
    const u = new URL(DSN);
    const proyecto = u.pathname.replace(/^\//, "");
    if (!u.username || !proyecto) return null;

    return {
      url: `${u.protocol}//${u.host}/api/${proyecto}/store/`,
      clave: u.username,
    };
  } catch {
    // Un DSN mal escrito no puede tumbar la aplicación al importar el módulo.
    console.warn("SENTRY_DSN tiene un formato que no se entiende; se ignora.");
    return null;
  }
})();

/**
 * Reporta un error. Nunca lanza y nunca hace esperar a quien la llama.
 *
 * `void reportarError(e, {...})` es la forma de usarla: el request sigue.
 */
export async function reportarError(
  error: unknown,
  contexto: ContextoError = {},
): Promise<void> {
  // Al log siempre, haya o no Sentry: es lo que se mira cuando el incidente
  // está pasando ahora y no hay tiempo de abrir otra pantalla.
  console.error("[error]", contexto.ruta ?? "", error);

  if (!destino) return;

  try {
    const e = error instanceof Error ? error : new Error(String(error));

    await fetch(destino.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sentry-Auth": [
          "Sentry sentry_version=7",
          `sentry_key=${destino.clave}`,
          "sentry_client=hotel-saas/1.0",
        ].join(", "),
      },
      body: JSON.stringify({
        timestamp: new Date().toISOString(),
        platform: "node",
        environment: ENTORNO,
        release: VERSION,
        level: "error",
        logger: contexto.ruta ?? "api",
        exception: {
          values: [
            {
              type: e.name,
              value: e.message,
              stacktrace: { frames: armarFrames(e) },
            },
          ],
        },
        tags: {
          ruta: contexto.ruta,
          metodo: contexto.metodo,
          // El hotel va como etiqueta para poder filtrar "¿esto le pasa a
          // todos o solo a uno?", que es la primera pregunta ante un reporte.
          hotel: contexto.hotelId,
        },
        extra: contexto.extra,
      }),
      // Si el servicio de monitoreo está lento, no se lo hacemos pagar al
      // hotel: se abandona el reporte.
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // A propósito en silencio. Si falla el reporte del error, avisar de eso
    // por consola solo agrega ruido sobre el error que de verdad importa.
  }
}

/**
 * Convierte el stack en la forma que espera Sentry.
 *
 * Se recortan a 30 cuadros: los stacks de Next incluyen decenas de cuadros
 * internos que no dicen nada y hacen el evento más pesado que el error.
 */
function armarFrames(e: Error) {
  const lineas = (e.stack ?? "").split("\n").slice(1, 31);

  return lineas
    .map((linea) => {
      const m = /at\s+(?:(.+?)\s+\()?(.+?):(\d+):(\d+)\)?$/.exec(linea.trim());
      if (!m) return null;

      return {
        function: m[1] ?? "?",
        filename: m[2],
        lineno: Number(m[3]),
        colno: Number(m[4]),
      };
    })
    .filter(Boolean)
    // Sentry los espera del más viejo al más nuevo.
    .reverse();
}

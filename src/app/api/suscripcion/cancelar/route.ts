import { and, eq, ne } from "drizzle-orm";
import { suscripciones } from "@/db/schema";
import { ErrorApi, rutaProtegida } from "@/lib/api";
import {
  cancelarPreaprobacion,
  obtenerPreaprobacion,
} from "@/lib/mercadopago";
import { obtenerSuscripcion, olvidarAcceso } from "@/lib/suscripcion";

/*
 * Baja de la suscripción.
 *
 * `siempreDisponible` por el mismo motivo que el alta: la ruta tiene que
 * responder aunque el hotel esté suspendido. Un hotel al que no le podemos
 * cobrar y que además no puede darse de baja es un hotel que va a llamar al
 * banco a desconocer el débito, y eso sale mucho más caro que perderlo bien.
 *
 * AISLAMIENTO: `suscripciones` está fuera de RLS. El `where hotelId` es
 * obligatorio y explícito — acá especialmente, porque esta ruta CANCELA.
 *
 * Se da de baja primero en Mercado Pago y después acá. Si se hiciera al revés y
 * la llamada al proveedor fallara, quedaría un hotel que cree que se dio de baja
 * y al que le siguen cobrando todos los meses.
 */

export const POST = rutaProtegida(
  async ({ sesion, tx }) => {
    const s = await obtenerSuscripcion(sesion.hotelId);

    if (s.estado === "cancelada") {
      // No es un error: el dueño apretó dos veces, o ya la había dado de baja.
      return {
        ok: true,
        estado: s.estado,
        canceladaEn: s.canceladaEn,
        yaEstaba: true,
      };
    }

    if (!s.proveedorId) {
      throw new ErrorApi(
        "No hay ningún débito automático dado de alta, así que no hay nada " +
          "que dar de baja. Si estás en el período de prueba, se termina solo " +
          "y no se te cobra nada.",
        400,
      );
    }

    await darDeBajaEnProveedor(s.proveedorId);

    const ahora = new Date();

    /*
     * El `ne` sobre el estado es por si el webhook de la cancelación llegó
     * primero (Mercado Pago avisa apenas cancela, y suele ser más rápido que el
     * viaje de vuelta de esta misma llamada). Si ya la marcó, esto no pisa
     * nada.
     */
    const [actualizada] = await tx
      .update(suscripciones)
      .set({ estado: "cancelada", canceladaEn: ahora, actualizadoEn: ahora })
      .where(
        and(
          eq(suscripciones.hotelId, sesion.hotelId),
          ne(suscripciones.estado, "cancelada"),
        ),
      )
      .returning({ canceladaEn: suscripciones.canceladaEn });

    // Sin esto el hotel sigue hasta un minuto con el acceso viejo en caché. Da
    // igual que acá se pierda acceso en vez de ganarlo: la pantalla tiene que
    // decir la verdad apenas termina la operación.
    olvidarAcceso(sesion.hotelId);

    return {
      ok: true,
      estado: "cancelada" as const,
      canceladaEn: actualizada?.canceladaEn ?? s.canceladaEn ?? ahora,
      yaEstaba: false,
    };
  },
  { soloDueño: true, siempreDisponible: true },
);

/**
 * Cancela en Mercado Pago, tolerando que ya estuviera cancelada.
 *
 * Que el proveedor rechace la baja porque la suscripción ya no está viva no es
 * un error para el dueño: el resultado que pidió ya está. Se confirma
 * consultándola antes de dar por buena la excusa — si sigue autorizada, el
 * error era de verdad y hay que cortar, porque marcarla cancelada acá mientras
 * le siguen debitando es la peor combinación posible.
 */
async function darDeBajaEnProveedor(proveedorId: string): Promise<void> {
  let quedoEn: string;

  try {
    quedoEn = await cancelarPreaprobacion(proveedorId);
  } catch (error) {
    if ((await estadoEnProveedor(proveedorId)) === "cancelled") {
      console.warn(
        "[suscripcion] La baja devolvió error pero la suscripción ya estaba " +
          "cancelada en Mercado Pago; se sigue.",
      );
      return;
    }

    throw error;
  }

  if (quedoEn === "cancelled") return;

  /*
   * Respondió 200 pero NO dice que haya quedado cancelada.
   *
   * No alcanza con que la llamada no haya tirado: lo único que importa es el
   * estado en el que quedó la suscripción del otro lado. Se vuelve a consultar
   * y, si tampoco confirma, se corta con error en vez de marcarla cancelada
   * acá. Escribir "cancelada" en nuestra base mientras Mercado Pago le sigue
   * debitando todos los meses es la peor combinación posible: el dueño deja de
   * mirar, el débito sigue, y se entera por el resumen de la tarjeta.
   */
  if ((await estadoEnProveedor(proveedorId)) === "cancelled") return;

  console.error(
    `[suscripcion] La baja del preapproval respondió sin error pero la ` +
      `suscripción quedó en "${quedoEn}" y no se pudo confirmar la baja.`,
  );

  throw new ErrorApi(
    "Mercado Pago no confirmó la baja del débito automático, así que no la " +
      "damos por hecha: no queremos decirte que te diste de baja mientras te " +
      "siguen debitando. Probá de nuevo en unos minutos y, si sigue igual, " +
      "escribinos antes del próximo cobro.",
    502,
  );
}

async function estadoEnProveedor(proveedorId: string): Promise<string | null> {
  try {
    const preaprobacion = await obtenerPreaprobacion(proveedorId);
    return preaprobacion?.estado ?? null;
  } catch {
    return null;
  }
}

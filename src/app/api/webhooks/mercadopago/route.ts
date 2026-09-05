import { createHash } from "node:crypto";
import { and, eq, gt, inArray, like, lt, ne, or } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { eventosPago, suscripciones } from "@/db/schema";
import { ErrorApi, rutaPublica } from "@/lib/api";
import {
  ErrorFirmaWebhook,
  obtenerCobro,
  obtenerPreaprobacion,
  verificarFirmaWebhook,
} from "@/lib/mercadopago";
import { DIAS_GRACIA, olvidarAcceso } from "@/lib/suscripcion";
import { avisarCobroFallido } from "@/lib/aviso-cobro";
import { reportarError } from "@/lib/observar";

/*
 * Webhook de Mercado Pago. Es lo único que mueve el estado de una suscripción
 * hacia "pagada", y por eso es la ruta más delicada del sistema.
 *
 * Cuatro cosas que no se pueden aflojar, en orden de importancia:
 *
 * 1. FIRMA. La URL es pública y no hay sesión. Sin verificar la firma,
 *    cualquiera que la descubra manda un JSON con el preapproval_id de un hotel
 *    y se regala la suscripción; o manda una cancelación y deja en solo lectura
 *    a un hotel que paga.
 *
 * 2. IDEMPOTENCIA. Mercado Pago reintenta ante cualquier respuesta que no sea
 *    2xx, y a veces manda el mismo evento dos veces sin que nada haya fallado.
 *    El unique de `eventos_pago.proveedor_evento_id` es lo que impide que un
 *    reintento sume otro mes. Además las transiciones se calculan desde el
 *    instante actual y no acumulan, así que aunque se aplicaran dos veces el
 *    resultado sería el mismo.
 *
 * 3. RESPONDER 200 Y RÁPIDO. Todo lo que no sea 2xx se reintenta. Un evento de
 *    un tipo que no manejamos se guarda y se responde 200: reintentarlo mil
 *    veces no va a cambiar que no lo manejamos. Se devuelve error solo cuando el
 *    reintento SÍ puede arreglar algo (falló la consulta al proveedor, falta el
 *    secreto de firma).
 *
 * 4. EL CUERPO CRUDO SE GUARDA SIEMPRE. Cuando un hotel diga "yo pagué", eso es
 *    la prueba de qué llegó y cuándo.
 *
 * POR QUÉ ACÁ SE USA `db` Y NO `tx`
 *
 * No hay sesión ni tenant: el hotel se descubre recién al mirar
 * `suscripciones.proveedor_id`. Es la misma excepción legítima que los crons.
 * `suscripciones` y `eventos_pago` están fuera de RLS a propósito, así que
 * Postgres no filtra nada: apenas se sabe el hotelId, TODA escritura lleva su
 * `where hotelId` explícito.
 */

// El SDK de Mercado Pago es de Node (usa crypto para la firma), no de edge.
export const runtime = "nodejs";

// Dos llamadas a la API del proveedor entran cómodas en 10 s, pero si el
// proveedor está lento es mejor terminar y responder que quedar cortado a la
// mitad de un cambio de estado.
export const maxDuration = 30;

const MS_DIA = 86_400_000;

/*
 * Cuánto se espera antes de dar por muerta una invocación que se quedó a mitad
 * de camino, para que el reintento de Mercado Pago la pueda retomar.
 *
 * Tiene que ser CÓMODAMENTE MAYOR que maxDuration: mientras la invocación
 * original siga viva no queremos que un reintento la procese en paralelo.
 */
const MS_INVOCACION_MUERTA = 5 * 60_000;

/*
 * Hasta cuándo un cobro sirve para dar por paga la suscripción.
 *
 * `summarized.charged_quantity` es ACUMULADO de toda la vida: un hotel que pagó
 * tres meses en 2025 y dejó de pagar lo sigue teniendo en 3 para siempre. Sin
 * esta ventana, cualquier notificación de preapproval de una suscripción que
 * alguna vez cobró le regalaba otro mes — repetible tantas veces como
 * notificaciones se generen.
 */
const DIAS_COBRO_VIGENTE = 32;

/*
 * Solo se declara lo que se usa. Zod v4 descarta lo demás sin fallar, que es lo
 * que se quiere: Mercado Pago agrega campos a las notificaciones y una
 * validación estricta convertiría eso en pagos rechazados.
 */
const Notificacion = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  type: z.string().optional(),
  topic: z.string().optional(),
  action: z.string().optional(),
  data: z
    .object({ id: z.union([z.string(), z.number()]).optional() })
    .optional(),
});

type Efecto = "activar" | "fallo" | "cancelar" | "ninguno";

type Resuelto = {
  /** El preapproval al que pertenece el evento. Es como se resuelve el hotel. */
  preapprovalId: string | null;
  efecto: Efecto;
  /** Qué se vio, para que quede escrito en `eventos_pago.resultado`. */
  detalle: string;
};

export const POST = rutaPublica(async (req) => {
  // El cuerpo se lee como texto y no como JSON: es lo que se guarda de prueba,
  // y la firma se verifica sobre lo que llegó, no sobre lo que interpretamos.
  const crudo = await req.text();
  const notificacion = interpretar(crudo);

  /*
   * El manifest de la firma se arma con el `data.id` del query string, que es
   * como Mercado Pago lo manda. Se cae al del cuerpo solo si no vino en la URL.
   */
  const dataId =
    req.nextUrl.searchParams.get("data.id") ??
    req.nextUrl.searchParams.get("id") ??
    (notificacion?.data?.id != null ? String(notificacion.data.id) : null);

  verificarFirma(req, dataId);

  /* ── A partir de acá sabemos que lo mandó Mercado Pago ── */

  if (!notificacion) {
    // Firmado pero sin cuerpo JSON. No se procesa (no hay con qué) pero se
    // guarda igual: si algún día aparece un reclamo, esto es lo que llegó.
    console.warn(
      "[webhook mp] Llegó una notificación firmada sin cuerpo JSON. Revisá " +
        "que en el panel de Mercado Pago esté configurada como Webhooks y no " +
        "como IPN.",
    );
    await guardarSinProcesar(
      `mp:cuerpo-invalido:${huella(crudo)}`,
      "desconocido",
      crudo,
      "cuerpo_invalido",
    );
    return { ok: true, procesado: false, resultado: "cuerpo_invalido" };
  }

  const tipo = notificacion.type ?? notificacion.topic ?? "desconocido";

  /*
   * La clave de idempotencia es el id de la NOTIFICACIÓN, no el del recurso.
   * Con el del recurso, dos cambios de estado del mismo preapproval (autorizado
   * y después cancelado) compartirían clave y el segundo se descartaría como si
   * fuera un reintento. El respaldo por huella del cuerpo cubre el caso raro de
   * una notificación sin id: dos reintentos idénticos dan la misma huella.
   */
  const eventoId =
    notificacion.id != null
      ? `mp:${notificacion.id}`
      : `mp:${tipo}:${dataId ?? "sin-dato"}:${huella(crudo)}`;

  const eventoRowId = await reservarEvento(eventoId, tipo, crudo);

  if (!eventoRowId) {
    // Ya se procesó. 200 sin volver a tocar nada: es exactamente el caso que
    // esta tabla existe para atajar.
    return { ok: true, procesado: false, resultado: "repetido" };
  }

  try {
    /*
     * APP_URL primero: en una invocación de webhook el host del request es el
     * del deployment de Vercel, no el dominio público, y ese enlace en un
     * correo no le sirve a nadie.
     */
    const origen = process.env.APP_URL?.trim() || req.nextUrl.origin;

    return await procesar(eventoRowId, tipo, dataId, origen);
  } catch (error) {
    /*
     * Se marca el evento como fallido ANTES de propagar. La marca es lo que
     * permite que el reintento de Mercado Pago vuelva a procesarlo: sin ella la
     * fila reservada haría que el reintento se descarte como repetido y el
     * cobro se perdería para siempre. Un hotel que paga no puede quedar
     * bloqueado por un error nuestro.
     */
    await marcarError(eventoRowId, error);
    throw error;
  }
});

/* ─────────── FIRMA ─────────── */

function verificarFirma(req: NextRequest, dataId: string | null): void {
  try {
    verificarFirmaWebhook({
      xSignature: req.headers.get("x-signature"),
      xRequestId: req.headers.get("x-request-id"),
      dataId,
    });
  } catch (error) {
    if (!(error instanceof ErrorFirmaWebhook)) throw error;

    if (error.motivo === "sin_secreto") {
      console.error(`[webhook mp] ${error.message}`);
      /*
       * 503 y no 200: Mercado Pago reintenta. Si el secreto se configura en las
       * próximas horas, el reintento entra y el cobro no se pierde. Responder
       * 200 acá sería tirar a la basura, en silencio, la notificación de que
       * alguien pagó.
       */
      throw new ErrorApi("Webhook sin configurar", 503);
    }

    // No se loguea el cuerpo ni las cabeceras: es contenido de un tercero no
    // autenticado y puede traer cualquier cosa, incluso datos de tarjeta.
    console.warn("[webhook mp] Firma inválida: se descarta la notificación.");
    throw new ErrorApi("Firma inválida", 401);
  }
}

/* ─────────── IDEMPOTENCIA ─────────── */

/**
 * Reserva el evento. Devuelve el id de la fila si hay que procesarlo, o `null`
 * si ya está procesado.
 *
 * El `onConflictDoNothing` contra el unique es la barrera real: si dos
 * reintentos llegan al mismo tiempo, uno solo inserta.
 *
 * El segundo paso es para los eventos que quedaron a mitad de camino, y son DOS
 * casos distintos:
 *
 *   1. `error:...` — el proceso falló y alcanzó a marcarlo. Se retoma enseguida.
 *
 *   2. `pendiente` / `reintento` viejo — la invocación se murió SIN poder
 *      marcar nada: se le acabó el maxDuration, se quedó sin memoria, o el
 *      deploy la cortó. Marcar el error es justamente lo que no llegó a pasar,
 *      así que condicionar el rescate a ese prefijo dejaba estas filas
 *      reservadas para siempre y TODO reintento posterior de Mercado Pago se
 *      descartaba como "repetido". Es el caso caro: el hotel pagó, el cobro se
 *      perdió y queda en solo lectura hasta que alguien lo note a mano.
 *
 * El UPDATE es atómico: entre dos reintentos simultáneos del caso 1, uno solo
 * se lo lleva. En el caso 2 los dos podrían entrar (la condición sigue siendo
 * cierta después del primero), y está bien: las transiciones se calculan desde
 * `ahora` y no acumulan, así que aplicar el mismo efecto dos veces deja el
 * mismo resultado. Perder un cobro no tiene arreglo; repetir un efecto
 * idempotente, sí.
 */
async function reservarEvento(
  eventoId: string,
  tipo: string,
  crudo: string,
): Promise<string | null> {
  const [insertado] = await db
    .insert(eventosPago)
    .values({
      proveedorEventoId: eventoId,
      tipo,
      cuerpo: crudo,
      resultado: "pendiente",
    })
    .onConflictDoNothing({ target: eventosPago.proveedorEventoId })
    .returning({ id: eventosPago.id });

  if (insertado) return insertado.id;

  const abandonado = new Date(Date.now() - MS_INVOCACION_MUERTA);

  const [retomado] = await db
    .update(eventosPago)
    .set({ resultado: "reintento" })
    .where(
      and(
        eq(eventosPago.proveedorEventoId, eventoId),
        or(
          like(eventosPago.resultado, "error:%"),
          and(
            inArray(eventosPago.resultado, ["pendiente", "reintento"]),
            lt(eventosPago.recibidoEn, abandonado),
          ),
        ),
      ),
    )
    .returning({ id: eventosPago.id });

  return retomado?.id ?? null;
}

/** Deja el evento cerrado, con a qué suscripción correspondía y qué se hizo. */
async function cerrarEvento(
  eventoRowId: string,
  suscripcionId: string | null,
  resultado: string,
): Promise<void> {
  await db
    .update(eventosPago)
    .set({ suscripcionId, resultado })
    .where(eq(eventosPago.id, eventoRowId));
}

async function marcarError(eventoRowId: string, error: unknown): Promise<void> {
  const mensaje = error instanceof Error ? error.message : "error desconocido";

  try {
    await db
      .update(eventosPago)
      // El prefijo "error:" es lo que reconoce reservarEvento para permitir el
      // reintento. El mensaje se recorta: acá no van cuerpos de respuesta.
      .set({ resultado: `error: ${mensaje.slice(0, 180)}` })
      .where(eq(eventosPago.id, eventoRowId));
  } catch (fallo) {
    console.error("[webhook mp] No se pudo marcar el evento como fallido:", fallo);
  }
}

async function guardarSinProcesar(
  eventoId: string,
  tipo: string,
  crudo: string,
  resultado: string,
): Promise<void> {
  await db
    .insert(eventosPago)
    .values({ proveedorEventoId: eventoId, tipo, cuerpo: crudo, resultado })
    .onConflictDoNothing({ target: eventosPago.proveedorEventoId });
}

/* ─────────── PROCESO ─────────── */

async function procesar(
  eventoRowId: string,
  tipo: string,
  dataId: string | null,
  /** Origen público, para el enlace al panel en el correo de cobro rebotado. */
  origen: string,
): Promise<{ ok: true; procesado: boolean; resultado: string }> {
  const resuelto = dataId ? await resolver(tipo, dataId) : null;

  if (!resuelto) {
    // Tipo que no manejamos, o notificación sin recurso. Se guarda y se
    // responde 200: reintentarla no va a cambiar nada.
    await cerrarEvento(eventoRowId, null, `no_manejado:${tipo}`);
    return { ok: true, procesado: false, resultado: "no_manejado" };
  }

  if (!resuelto.preapprovalId) {
    await cerrarEvento(eventoRowId, null, resuelto.detalle);
    return { ok: true, procesado: false, resultado: resuelto.detalle };
  }

  /*
   * Acá se resuelve el hotel. Es la única consulta de este archivo que no
   * filtra por hotelId, porque justamente todavía no lo sabemos: el
   * preapproval_id es único (`suscripciones_proveedor_key`) y es lo que ata el
   * evento a un hotel. De acá en adelante todo lleva hotelId explícito.
   */
  const [s] = await db
    .select({ id: suscripciones.id, hotelId: suscripciones.hotelId })
    .from(suscripciones)
    .where(eq(suscripciones.proveedorId, resuelto.preapprovalId))
    .limit(1);

  if (!s) {
    /*
     * Nadie tiene ese preapproval. Puede ser la notificación de prueba del
     * panel de Mercado Pago, o una suscripción creada a mano. Se guarda con el
     * cuerpo y se responde 200: no hay nada que reintentar.
     */
    await cerrarEvento(eventoRowId, null, "sin_suscripcion");
    return { ok: true, procesado: false, resultado: "sin_suscripcion" };
  }

  const cambio = await aplicar(resuelto.efecto, s.hotelId);

  if (cambio) {
    // Sin esto el hotel espera hasta un minuto para recuperar la escritura,
    // justo después de pagar — que es el peor momento para hacerlo esperar.
    olvidarAcceso(s.hotelId);

    /*
     * El aviso de cobro rebotado.
     *
     * Sin esto el hotel se gasta los siete días de gracia sin recibir un solo
     * mensaje y se entera cuando el sistema ya pasó a modo consulta: es el
     * reclamo "a mí nunca me avisaron", y tiene razón.
     *
     * Se lee la fecha de gracia recién escrita en vez de recalcularla, para
     * que el correo diga exactamente la misma fecha que decide el bloqueo.
     * Va sin `await` a propósito: un problema del proveedor de correo no puede
     * hacer que le respondamos algo que no sea 200 a Mercado Pago, porque eso
     * dispararía un reintento del webhook.
     */
    if (resuelto.efecto === "fallo") {
      const [actualizada] = await db
        .select({ graciaHasta: suscripciones.graciaHasta })
        .from(suscripciones)
        .where(eq(suscripciones.hotelId, s.hotelId))
        .limit(1);

      if (actualizada?.graciaHasta) {
        void avisarCobroFallido({
          hotelId: s.hotelId,
          suscripcionId: s.id,
          graciaHasta: actualizada.graciaHasta,
          origen,
        }).catch((e) => reportarError(e, { ruta: "webhook:aviso-cobro" }));
      }
    }
  }

  await cerrarEvento(
    eventoRowId,
    s.id,
    `${resuelto.detalle}:${cambio ? "aplicado" : "sin_cambio"}`,
  );

  return { ok: true, procesado: cambio, resultado: resuelto.efecto };
}

/**
 * Qué significa este evento, preguntándoselo a Mercado Pago.
 *
 * El cuerpo de la notificación trae el id del recurso y NADA más: nunca si el
 * cobro salió bien. Aunque lo trajera no habría que creerle — el estado se
 * consulta contra la API, que es la fuente de verdad.
 *
 * Devuelve `null` para los tipos que no manejamos.
 */
async function resolver(tipo: string, dataId: string): Promise<Resuelto | null> {
  /* ── Cambió el estado de la suscripción (alta, baja, pausa) ── */
  if (tipo === "subscription_preapproval" || tipo === "preapproval") {
    const preaprobacion = await obtenerPreaprobacion(dataId);

    if (!preaprobacion) {
      return { preapprovalId: null, efecto: "ninguno", detalle: "no_existe_en_proveedor" };
    }

    if (preaprobacion.estado === "cancelled") {
      return { preapprovalId: dataId, efecto: "cancelar", detalle: "cancelada_en_proveedor" };
    }

    /*
     * "authorized" es que el dueño autorizó el débito, no que se haya cobrado:
     * el cobro llega aparte, como subscription_authorized_payment. Pero si el
     * proveedor dice que cobró RECIÉN, se activa igual. Es la red para el caso
     * en que se pierda la notificación del cobro: un hotel que pagó no puede
     * quedar en solo lectura por un webhook que no llegó.
     *
     * LA FECHA NO ES UN DETALLE. `cobros` es acumulado de toda la vida de la
     * suscripción, así que sin mirar CUÁNDO fue el último cobro, cualquier
     * notificación de preapproval —y el dueño genera una cada vez que toca su
     * suscripción en Mercado Pago— reactivaba un mes entero a un hotel que dejó
     * de pagar hace meses, tantas veces como quisiera. Con la fecha, la red
     * sigue cubriendo lo que tiene que cubrir (un cobro real que no nos llegó)
     * y no cubre lo que nunca se cobró.
     *
     * Si el proveedor no devuelve la fecha, NO se activa: queda registrado en
     * eventos_pago con este detalle y el cobro se resuelve por el webhook de
     * subscription_authorized_payment, que es el camino normal.
     */
    if (preaprobacion.estado === "authorized" && preaprobacion.cobros > 0) {
      if (cobroVigente(preaprobacion.ultimoCobro)) {
        return { preapprovalId: dataId, efecto: "activar", detalle: "autorizada_con_cobros" };
      }

      return {
        preapprovalId: dataId,
        efecto: "ninguno",
        detalle: "autorizada_sin_cobro_vigente",
      };
    }

    return {
      preapprovalId: dataId,
      efecto: "ninguno",
      detalle: `preapproval_${preaprobacion.estado}`,
    };
  }

  /* ── Un cobro mensual concreto: es lo que de verdad mueve la plata ── */
  if (tipo === "subscription_authorized_payment") {
    const cobro = await obtenerCobro(dataId);

    if (!cobro) {
      return { preapprovalId: null, efecto: "ninguno", detalle: "cobro_inexistente" };
    }

    return {
      preapprovalId: cobro.preapprovalId,
      efecto: efectoDelCobro(cobro.estadoPago, cobro.estado),
      detalle: `cobro_${cobro.estadoPago ?? cobro.estado ?? "sin_estado"}`,
    };
  }

  return null;
}

/**
 * Si ese cobro es del período que se está pagando ahora y no de hace un año.
 *
 * Una fecha en el futuro tampoco se acepta: si el proveedor devolviera
 * cualquier cosa, el resultado no puede ser un mes de servicio regalado.
 */
function cobroVigente(ultimoCobro: Date | null): boolean {
  if (!ultimoCobro) return false;

  const desde = Date.now() - ultimoCobro.getTime();
  return desde >= -MS_DIA && desde <= DIAS_COBRO_VIGENTE * MS_DIA;
}

/**
 * Cómo queda la suscripción según el resultado de un cobro.
 *
 * Se mira primero el estado del PAGO, que es el que dice si la plata entró.
 * Recién si no hay pago se mira el de la factura: "recycling" es Mercado Pago
 * reintentando un cobro que rebotó, o sea un cobro fallido.
 */
function efectoDelCobro(
  estadoPago: string | null,
  estadoFactura: string | null,
): Efecto {
  switch (estadoPago) {
    case "approved":
      return "activar";
    // Devuelto o contracargado: la plata volvió, el mes no está pago.
    case "rejected":
    case "cancelled":
    case "refunded":
    case "charged_back":
      return "fallo";
    case "pending":
    case "in_process":
    case "in_mediation":
    case "authorized":
      // Todavía no se sabe. No se toca nada: ya va a llegar otro webhook, y si
      // no llega, el cron lo agarra cuando venza el período.
      return "ninguno";
  }

  if (estadoFactura === "recycling" || estadoFactura === "cancelled") {
    return "fallo";
  }

  return "ninguno";
}

/* ─────────── TRANSICIONES ─────────── */

/**
 * Aplica el efecto sobre la suscripción del hotel. Devuelve si cambió algo.
 *
 * Todas las fechas se calculan desde el instante actual y ninguna se acumula
 * sobre lo que ya había. Es lo que hace que un evento repetido sea inofensivo
 * incluso si llegara a procesarse dos veces: el resultado es el mismo.
 */
async function aplicar(efecto: Efecto, hotelId: string): Promise<boolean> {
  if (efecto === "ninguno") return false;

  const ahora = new Date();

  if (efecto === "activar") {
    const cambiadas = await db
      .update(suscripciones)
      .set({
        estado: "activa",
        inicioPeriodo: ahora,
        finPeriodo: unMesDespues(ahora),
        // Se cobró: no hay gracia pendiente ni baja vigente.
        graciaHasta: null,
        canceladaEn: null,
        actualizadoEn: ahora,
      })
      .where(eq(suscripciones.hotelId, hotelId))
      .returning({ id: suscripciones.id });

    return cambiadas.length > 0;
  }

  if (efecto === "fallo") {
    const cambiadas = await db
      .update(suscripciones)
      .set({
        estado: "pago_fallido",
        graciaHasta: new Date(ahora.getTime() + DIAS_GRACIA * MS_DIA),
        actualizadoEn: ahora,
      })
      /*
       * Solo desde "activa" o desde una prueba QUE TODAVÍA CORRE, y por tres
       * motivos distintos:
       *
       *   - "pago_fallido": Mercado Pago reintenta un cobro rechazado varias
       *     veces. Si cada rechazo reabriera la gracia, los 7 días se
       *     convertirían en un mes y el hotel nunca se suspendería.
       *   - "suspendida" y "cancelada": pasar a pago_fallido DEVUELVE la
       *     escritura (ver evaluarAcceso). Un cobro que rebota no puede
       *     regalarle una semana de gracia a quien ya está suspendido.
       *   - "prueba" VENCIDA: es el mismo caso que "suspendida" disfrazado. La
       *     fila sigue diciendo "prueba" hasta que pase el cron, pero
       *     evaluarAcceso ya lo trata como suspendido y no lo deja escribir.
       *     Sin el `gt`, alguien cuya prueba se terminó se daba de alta, ponía
       *     una tarjeta que rebota y el rechazo le abría siete días de
       *     escritura sin haber pagado un peso.
       */
      .where(
        and(
          eq(suscripciones.hotelId, hotelId),
          or(
            eq(suscripciones.estado, "activa"),
            and(
              eq(suscripciones.estado, "prueba"),
              gt(suscripciones.pruebaHasta, ahora),
            ),
          ),
        ),
      )
      .returning({ id: suscripciones.id });

    return cambiadas.length > 0;
  }

  const cambiadas = await db
    .update(suscripciones)
    .set({ estado: "cancelada", canceladaEn: ahora, actualizadoEn: ahora })
    .where(
      and(
        eq(suscripciones.hotelId, hotelId),
        ne(suscripciones.estado, "cancelada"),
      ),
    )
    .returning({ id: suscripciones.id });

  return cambiadas.length > 0;
}

/* ─────────── AUXILIARES ─────────── */

function interpretar(crudo: string): z.infer<typeof Notificacion> | null {
  if (!crudo.trim()) return null;

  try {
    const leido = Notificacion.safeParse(JSON.parse(crudo));
    return leido.success ? leido.data : null;
  } catch {
    return null;
  }
}

/** Huella del cuerpo. Solo para armar claves de idempotencia estables. */
function huella(crudo: string): string {
  return createHash("sha256").update(crudo).digest("hex").slice(0, 32);
}

/**
 * Un mes después.
 *
 * `setUTCMonth` sobre un 31 se pasa al mes siguiente (31 de enero + 1 mes daría
 * 3 de marzo), lo cual le regalaría días a unos hoteles y se los sacaría a
 * otros según el día en que se suscribieron. `setUTCDate(0)` vuelve al último
 * día del mes que corresponde.
 */
function unMesDespues(desde: Date): Date {
  const fecha = new Date(desde.getTime());
  const dia = fecha.getUTCDate();

  fecha.setUTCMonth(fecha.getUTCMonth() + 1);
  if (fecha.getUTCDate() !== dia) fecha.setUTCDate(0);

  return fecha;
}

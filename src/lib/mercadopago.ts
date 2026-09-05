import MercadoPagoConfig, {
  Invoice,
  PreApproval,
  WebhookSignatureValidator,
} from "mercadopago";
import { z } from "zod";
import { ErrorApi } from "./api";

/*
 * Cobro RECURRENTE con Mercado Pago.
 *
 * Es el producto "Suscripciones" (preapproval), NO Checkout Pro. La diferencia
 * no es de nombre: Checkout Pro cobra UNA vez y después no vuelve a pasar nada,
 * así que habría que perseguir a cada hotel todos los meses. Un preapproval
 * queda autorizado por el dueño una sola vez y Mercado Pago cobra solo, avisando
 * por webhook cada vez que cobra o que le rebota.
 *
 * Se usa el SDK oficial y no fetch a mano por dos razones concretas: la firma de
 * los webhooks (WebhookSignatureValidator implementa el HMAC exacto que la
 * documentación describe, y equivocarse ahí significa aceptar webhooks falsos) y
 * porque los nombres de campo del preapproval son suyos, no nuestros.
 *
 * DECISIÓN A PROPÓSITO, igual que src/lib/correo.ts: si falta MP_ACCESS_TOKEN
 * este módulo NO explota al importarse. El sistema entero —login, reservas,
 * pedidos, el panel— sigue funcionando y el error aparece, con un mensaje que se
 * entiende, recién cuando alguien intenta suscribirse. Es lo que permite
 * desarrollar y correr los tests sin una cuenta de Mercado Pago, y lo que evita
 * que un deploy al que se le olvidó una variable se caiga entero en vez de
 * perder una sola pantalla.
 *
 * NUNCA se loguea el access token, ni el cuerpo de un error crudo del SDK: de
 * ahí se puede filtrar el token o datos de la tarjeta del pagador. Se registran
 * mensaje y status, que es lo que sirve para diagnosticar.
 */

/* ─────────── CONFIGURACIÓN ─────────── */

/** Precio de lista si no está MP_PRECIO_MENSUAL. En la moneda de la suscripción. */
const PRECIO_POR_DEFECTO = 25_000;

/** Un cobro por mes. Es lo único que vende el producto hoy. */
const FRECUENCIA = { cantidad: 1, tipo: "months" } as const;

function tokenDeAcceso(): string {
  const token = process.env.MP_ACCESS_TOKEN?.trim();

  if (!token) {
    throw new ErrorApi(
      "El cobro por suscripción todavía no está configurado (falta " +
        "MP_ACCESS_TOKEN). Escribinos y lo activamos: el resto del sistema " +
        "sigue funcionando normal mientras tanto.",
      503,
    );
  }

  return token;
}

/**
 * Configuración para UNA llamada. Deliberadamente sin caché.
 *
 * ⚠️ NO CACHEAR ESTE OBJETO. El SDK lo MUTA: cada método hace
 * `this.config.options = { ...this.config.options, ...requestOptions }` antes de
 * disparar el request (ver clients/preApproval/index.js). O sea que el
 * `idempotencyKey` que se le pasa al `create` de un hotel queda PEGADO en la
 * configuración y se lo lleva puesto la siguiente llamada que no traiga uno
 * propio.
 *
 * Con una configuración compartida entre requests —la instancia serverless se
 * reusa— eso significaba que la BAJA (`update`, que es un PUT y por lo tanto
 * lleva header X-Idempotency-Key) viajaba con la clave de un `create` anterior.
 * Mercado Pago responde a una clave ya usada con la respuesta original: la baja
 * no se ejecuta, devuelve el preapproval viejo como si todo hubiera salido
 * bien, acá se marca "cancelada" y AL HOTEL LE SIGUEN DEBITANDO TODOS LOS
 * MESES. Es exactamente el desastre que la ruta de baja intenta evitar
 * cancelando primero en el proveedor.
 *
 * Instanciar es armar un objeto con dos campos: no hay nada que ahorrar.
 */
function configuracion(): MercadoPagoConfig {
  return new MercadoPagoConfig({
    accessToken: tokenDeAcceso(),
    options: {
      // El timeout es corto a propósito: esto corre adentro de un request que
      // alguien está esperando, y en el webhook Mercado Pago corta a los pocos
      // segundos. Es mejor fallar y que se reintente que quedarse colgado.
      timeout: 8000,
      /*
       * Y el timeout solo no alcanza: el SDK reintenta 3 veces por su cuenta
       * (AppConfig.DEFAULT_RETRIES) con backoff exponencial, así que "8
       * segundos" eran en realidad 4 intentos + 7 s de espera ≈ 39 s. Más que
       * el maxDuration del webhook, y una eternidad para el dueño que apretó
       * "pagar". Un intento de más y listo: para reintentar de verdad están
       * Mercado Pago (que reenvía el webhook) y la persona (que vuelve a
       * apretar).
       */
      maxRetries: 1,
    },
  });
}

/**
 * Si el cobro está configurado. La pantalla lo usa para no ofrecer un botón
 * que va a fallar; el bloqueo real está en las funciones de acá abajo.
 */
export function hayMercadoPago(): boolean {
  return Boolean(process.env.MP_ACCESS_TOKEN?.trim());
}

// z.number() de Zod 4 ya rechaza NaN e infinitos por su cuenta.
const Precio = z.coerce.number().positive();

/**
 * Cuánto se cobra por mes.
 *
 * Si MP_PRECIO_MENSUAL está pero es basura NO se cae al valor por defecto: se
 * corta. Cobrar un importe distinto del que quiso quien configuró el sistema es
 * peor que no cobrar hoy — el dinero ya salió de la tarjeta de alguien.
 */
export function precioMensual(): number {
  const crudo = process.env.MP_PRECIO_MENSUAL?.trim();
  if (!crudo) return PRECIO_POR_DEFECTO;

  const leido = Precio.safeParse(crudo);

  if (!leido.success) {
    throw new ErrorApi(
      "MP_PRECIO_MENSUAL tiene un valor inválido. Tiene que ser un número " +
        'mayor que cero, sin símbolos ni separadores de miles (ej: "25000").',
      500,
    );
  }

  return leido.data;
}

/* ─────────── PREAPPROVAL ─────────── */

export type Preaprobacion = {
  id: string;
  /** "pending", "authorized", "paused", "cancelled". */
  estado: string;
  /** A dónde hay que mandar al dueño para que autorice el débito. */
  initPoint: string | null;
  /** Cuántas veces cobró. Sirve para no dejar sin activar a alguien que ya pagó. */
  cobros: number;
  /**
   * Cuándo fue el ÚLTIMO cobro exitoso, según el proveedor.
   *
   * `cobros` es acumulado de toda la vida de la suscripción: un hotel que pagó
   * tres meses en 2025 y dejó de pagar sigue teniendo `cobros = 3` para
   * siempre. Sin esta fecha no hay forma de distinguir "cobró recién y se
   * perdió el webhook" de "cobró una vez hace un año", y el que decide eso
   * está regalando un mes de servicio.
   */
  ultimoCobro: Date | null;
};

export type NuevaPreaprobacion = {
  /** Va como external_reference: es lo que permite conciliar contra el hotel. */
  hotelId: string;
  /** Texto que el dueño ve en el resumen de su tarjeta. */
  razon: string;
  emailPagador: string;
  monto: number;
  moneda: string;
  /** A dónde vuelve el dueño después de autorizar. */
  urlRetorno: string;
};

export async function crearPreaprobacion(
  datos: NuevaPreaprobacion,
): Promise<Preaprobacion> {
  const cliente = new PreApproval(configuracion());

  const respuesta = await intentar("crear la suscripción", () =>
    cliente.create({
      body: {
        reason: datos.razon.slice(0, 255),
        external_reference: datos.hotelId,
        payer_email: datos.emailPagador,
        back_url: datos.urlRetorno,
        // "pending" es el flujo con init_point: el dueño autoriza el débito en
        // el sitio de Mercado Pago con su medio de pago. La alternativa
        // ("authorized" + card_token_id) exige tokenizar la tarjeta acá, o sea
        // datos de tarjeta pasando por nuestro servidor. No, gracias.
        status: "pending",
        auto_recurring: {
          frequency: FRECUENCIA.cantidad,
          frequency_type: FRECUENCIA.tipo,
          transaction_amount: datos.monto,
          currency_id: datos.moneda,
        },
      },
      requestOptions: {
        // Ventana corta de idempotencia: si el dueño hace doble clic, los dos
        // requests caen en el mismo minuto y no quedan dos suscripciones vivas
        // cobrándole dos veces. Pasado el minuto vuelve a ser una alta nueva,
        // que es lo que hace falta para re-suscribirse después de una baja.
        idempotencyKey: `preapproval:${datos.hotelId}:${ventanaDeMinuto()}`,
      },
    }),
  );

  const id = respuesta.id;
  const initPoint = respuesta.init_point;

  if (!id || !initPoint) {
    // Sin init_point no hay a dónde mandar al dueño, y sin id no podríamos
    // reconocer después los webhooks de esta suscripción.
    throw new ErrorApi(
      "Mercado Pago aceptó la suscripción pero no devolvió el enlace de pago. " +
        "Probá de nuevo en un minuto.",
      502,
    );
  }

  return {
    id,
    estado: respuesta.status ?? "pending",
    initPoint,
    cobros: respuesta.summarized?.charged_quantity ?? 0,
    ultimoCobro: aFecha(respuesta.summarized?.last_charged_date),
  };
}

/** Estado real de la suscripción según Mercado Pago. `null` si no existe. */
export async function obtenerPreaprobacion(
  id: string,
): Promise<Preaprobacion | null> {
  const cliente = new PreApproval(configuracion());

  const respuesta = await intentarBuscar("consultar la suscripción", () =>
    cliente.get({ id }),
  );

  if (!respuesta?.id) return null;

  return {
    id: respuesta.id,
    estado: respuesta.status ?? "pending",
    initPoint: respuesta.init_point ?? null,
    cobros: respuesta.summarized?.charged_quantity ?? 0,
    ultimoCobro: aFecha(respuesta.summarized?.last_charged_date),
  };
}

/** Da de baja el débito automático. Devuelve el estado que quedó en el proveedor. */
export async function cancelarPreaprobacion(id: string): Promise<string> {
  const cliente = new PreApproval(configuracion());

  const respuesta = await intentar("dar de baja la suscripción", () =>
    cliente.update({ id, body: { status: "cancelled" } }),
  );

  return respuesta.status ?? "cancelled";
}

/* ─────────── COBROS DE LA SUSCRIPCIÓN ─────────── */

export type CobroSuscripcion = {
  id: string;
  /** El preapproval al que pertenece: así se resuelve de qué hotel es. */
  preapprovalId: string | null;
  /** Estado de la factura: "scheduled", "processed", "recycling", "cancelled". */
  estado: string | null;
  /** Estado del pago: "approved", "rejected", "pending", "refunded"... */
  estadoPago: string | null;
  monto: number | null;
};

/**
 * Un cobro mensual concreto (authorized payment).
 *
 * Es lo que llega en los webhooks `subscription_authorized_payment`, y es la
 * única fuente confiable de si el mes se cobró o rebotó: el cuerpo del webhook
 * trae solo el id, nunca el resultado.
 */
export async function obtenerCobro(id: string): Promise<CobroSuscripcion | null> {
  const cliente = new Invoice(configuracion());

  const respuesta = await intentarBuscar("consultar el cobro", () =>
    cliente.get({ id }),
  );

  if (!respuesta?.id) return null;

  return {
    id: respuesta.id,
    preapprovalId: respuesta.preapproval_id ?? null,
    estado: respuesta.status ?? null,
    estadoPago: respuesta.payment?.status ?? null,
    monto: respuesta.transaction_amount ?? null,
  };
}

/* ─────────── FIRMA DE LOS WEBHOOKS ─────────── */

export type MotivoFirma = "sin_secreto" | "invalida";

export class ErrorFirmaWebhook extends Error {
  constructor(
    readonly motivo: MotivoFirma,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = "ErrorFirmaWebhook";
  }
}

/**
 * Verifica que el webhook lo mandó Mercado Pago y no cualquiera.
 *
 * Sin esto, quien descubra la URL del webhook —que es pública y no tiene
 * sesión— puede mandarnos un "cobro aprobado" con el preapproval_id de
 * cualquier hotel y activarle la suscripción gratis, o mandar una cancelación y
 * dejar a un hotel que paga en solo lectura.
 *
 * El algoritmo es HMAC-SHA256 sobre un manifest `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
 * con el secreto del panel de Mercado Pago. No se implementa a mano: lo hace el
 * SDK oficial, que compara en tiempo constante.
 *
 * ⚠️ LO QUE ESTO NO HACE HOY: no controla que el `ts` sea reciente. El SDK
 * saltea esa comprobación salvo que se le pase `toleranceSeconds` (ver
 * utils/webhook: `if (toleranceSeconds !== undefined)`), y acá NO se le pasa. O
 * sea que un request firmado capturado se puede reenviar indefinidamente; lo
 * único que lo frena es la clave de idempotencia, y esa sale del cuerpo, que
 * NO está firmado (la firma cubre data.id, x-request-id y ts, nada más).
 *
 * No se activa a ciegas porque el riesgo del otro lado es peor: si Mercado Pago
 * reenviara sus reintentos con el `ts` original en vez de refirmar, una
 * tolerancia corta convertiría cada reintento en un 401 y se perderían cobros.
 * HAY QUE MEDIRLO EN SANDBOX (ver cuánto separa al reintento del original) y
 * recién ahí agregar `toleranceSeconds` con margen de sobra.
 *
 * Se distingue "no hay secreto configurado" de "la firma no da" porque la
 * respuesta correcta es distinta: sin secreto no podemos decidir y conviene que
 * Mercado Pago reintente más tarde; con firma inválida es un impostor.
 */
export function verificarFirmaWebhook(entrada: {
  xSignature: string | null;
  xRequestId: string | null;
  dataId: string | null;
}): void {
  const secreto = process.env.MP_WEBHOOK_SECRET?.trim();

  if (!secreto) {
    throw new ErrorFirmaWebhook(
      "sin_secreto",
      "Falta MP_WEBHOOK_SECRET: no se puede verificar que el webhook venga " +
        "de Mercado Pago, así que no se procesa.",
    );
  }

  try {
    WebhookSignatureValidator.validate({
      xSignature: entrada.xSignature,
      xRequestId: entrada.xRequestId,
      dataId: entrada.dataId,
      secret: secreto,
    });
  } catch (error) {
    throw new ErrorFirmaWebhook(
      "invalida",
      error instanceof Error ? error.message : "Firma inválida",
    );
  }
}

/* ─────────── AUXILIARES ─────────── */

/** Minuto actual en UTC. Solo se usa para armar claves de idempotencia. */
function ventanaDeMinuto(): number {
  return Math.floor(Date.now() / 60_000);
}

/**
 * Fecha del proveedor a Date, o null si no vino o no se entiende.
 *
 * Devolver null y no "hoy" es a propósito: quien la usa decide si activar una
 * suscripción, y una fecha inventada ahí es un mes de servicio regalado.
 */
function aFecha(valor: string | null | undefined): Date | null {
  if (!valor) return null;

  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * Corre una llamada al SDK y traduce lo que falle a un ErrorApi entendible.
 *
 * Nunca se loguea el error crudo: el SDK cuelga de ahí la configuración del
 * request (con el access token) y el cuerpo de la respuesta (con datos del
 * pagador). Se registran mensaje y status, que es lo que hace falta para
 * entender qué pasó.
 */
async function intentar<T>(accion: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw traducirFalla(accion, error);
  }
}

/**
 * Igual que `intentar`, pero un 404 devuelve `null` en vez de romper.
 *
 * Es para las consultas: que Mercado Pago no conozca un recurso no es una falla
 * nuestra ni algo que se arregle reintentando. Pasa de verdad con la
 * notificación de prueba del panel, que manda un id inventado — sin esto, cada
 * prueba que hace quien configura el sistema termina en error.
 */
async function intentarBuscar<T>(
  accion: string,
  fn: () => Promise<T>,
): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    if (resumirError(error).status === 404) return null;
    throw traducirFalla(accion, error);
  }
}

function traducirFalla(accion: string, error: unknown): ErrorApi {
  const { mensaje, status } = resumirError(error);

  console.error(
    `[mercadopago] Falló ${accion}. status=${status ?? "?"} mensaje=${mensaje}`,
  );

  // 502 y no 500: el que falló es el proveedor, no nosotros. Además le dice a
  // quien mira los logs dónde buscar.
  return new ErrorApi(
    `No pudimos ${accion} contra Mercado Pago. Volvé a intentar en unos ` +
      "minutos; si sigue igual, escribinos.",
    502,
  );
}

function resumirError(error: unknown): { mensaje: string; status?: number } {
  if (error instanceof Error) {
    const status = (error as { status?: unknown }).status;
    return {
      mensaje: error.message,
      status: typeof status === "number" ? status : undefined,
    };
  }

  return { mensaje: "error desconocido" };
}

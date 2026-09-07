import { desc, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { eventosPago, suscripciones } from "@/db/schema";
import { ErrorApi, rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  crearPreaprobacion,
  hayMercadoPago,
  obtenerPreaprobacion,
  precioMensual,
} from "@/lib/mercadopago";
import { evaluarAcceso, obtenerSuscripcion } from "@/lib/suscripcion";
import { MARCA } from "@/lib/marca";
/*
 * La suscripción del hotel: cómo está y cómo se activa.
 *
 * AISLAMIENTO — leer antes de tocar cualquier query de este archivo:
 * `suscripciones` y `eventos_pago` están FUERA de Row Level Security a
 * propósito (ver drizzle/siempre/aislamiento.sql). Se consultan en cada request
 * para decidir si el hotel puede escribir, y esa consulta corre ANTES de que
 * haya tenant fijado, así que Postgres no las filtra solo. Acá el `where
 * hotelId` es obligatorio y explícito: sin él, un dueño lee —o peor, cancela—
 * la suscripción de otro hotel.
 *
 * NADA de lo que decide plata sale del body. El hotel sale de la sesión, el
 * precio de la configuración del servidor, y el estado lo mueven únicamente el
 * webhook y el cron. Si el estado se pudiera mandar por POST, activarse la
 * suscripción sería un curl.
 */

/* ─────────── ESTADO ─────────── */

/**
 * Lo que la pantalla necesita para decidir qué mostrar.
 *
 * No exige suscripción activa (es GET, y rutaProtegida deja pasar las lecturas
 * igual): un hotel suspendido tiene que poder ver por qué está suspendido.
 */
export const GET = rutaProtegida(
  async ({ sesion, tx }) => {
    const s = await obtenerSuscripcion(sesion.hotelId);
    const acceso = evaluarAcceso(s);

    // El último movimiento del proveedor sobre ESTA suscripción. Es lo que
    // contesta "¿me cobraron o no?" sin tener que llamar por teléfono.
    // `eventos_pago` no tiene hotelId (el webhook llega sin tenant conocido):
    // se acota por suscripcionId, que ya salió de un WHERE por hotelId.
    const [ultimo] = await tx
      .select({
        tipo: eventosPago.tipo,
        resultado: eventosPago.resultado,
        recibidoEn: eventosPago.recibidoEn,
      })
      .from(eventosPago)
      .where(eq(eventosPago.suscripcionId, s.id))
      .orderBy(desc(eventosPago.recibidoEn))
      .limit(1);

    return {
      // Mismo objeto que devuelve /api/auth/sesion, para que la pantalla no
      // tenga que interpretar dos formas distintas de lo mismo.
      acceso,

      suscripcion: {
        estado: s.estado,
        pruebaHasta: s.pruebaHasta,
        inicioPeriodo: s.inicioPeriodo,
        finPeriodo: s.finPeriodo,
        graciaHasta: s.graciaHasta,
        canceladaEn: s.canceladaEn,
        montoMensual: s.montoMensual,
        moneda: s.moneda,
        // Que ya haya un preapproval significa que el débito automático está
        // dado de alta; no significa que esté al día.
        tieneDebitoAutomatico: Boolean(s.proveedorId),
        proveedorId: s.proveedorId,
      },

      /*
       * Hay algo pendiente de pago cuando un cobro rebotó (sigue trabajando
       * durante la gracia) o cuando ya se agotó la gracia (solo lectura). La
       * prueba vencida también cae acá porque para el dueño es el mismo
       * problema: hay que poner un medio de pago.
       */
      pendientePago:
        s.estado === "pago_fallido" || s.estado === "suspendida",

      ultimoEvento: ultimo ?? null,

      // Lo que se le va a cobrar si activa hoy. Si ya tiene un importe
      // acordado, ese: el precio se congela al suscribirse.
      precio: precioParaMostrar(s.montoMensual, s.moneda),

      // Si el cobro no está configurado en el servidor, la pantalla lo dice en
      // vez de ofrecer un botón que va a devolver 503.
      cobroDisponible: hayMercadoPago(),
    };
  },
  { soloDueño: true },
);

/* ─────────── ALTA ─────────── */

// El body no se usa para nada: strict para que un intento de mandar monto,
// plan, hotelId o estado se corte con 422 en vez de ignorarse en silencio.
const CuerpoVacio = z.strictObject({});

/**
 * Crea el preapproval y devuelve el enlace al que hay que mandar al dueño.
 *
 * `siempreDisponible` NO ES OPCIONAL ACÁ. Sin eso, rutaProtegida rechaza el
 * POST con 402 cuando la suscripción no está al día — que es exactamente el
 * único momento en que alguien necesita esta ruta. Un hotel suspendido no
 * podría volver a pagar nunca: quedaría encerrado afuera y con la puerta
 * cerrada desde adentro.
 */
export const POST = rutaProtegida(
  async ({ req, sesion, tx }) => {
    CuerpoVacio.parse(await leerJsonOpcional(req));

    const hotel = await configHotel(tx, sesion.hotelId);
    const s = await obtenerSuscripcion(sesion.hotelId);

    // Si ya hay un preapproval dado de alta, se mira qué dice el proveedor
    // antes de crear otro. Sin esto, dos clics en el botón dejan dos
    // suscripciones vivas y al hotel le cobran dos veces por mes.
    if (s.proveedorId) {
      /*
       * Si esta consulta falla se corta con 502 y NO se crea nada.
       *
       * Tragarse el error y seguir de largo parece lo amable —"que el hotel
       * pueda pagar igual"— pero lo que deja atrás es un segundo preapproval
       * vivo mientras el primero puede seguir autorizado: al hotel le debitan
       * dos veces por mes. Y encima el `proveedorId` del viejo se pisa unas
       * líneas más abajo, así que el débito duplicado queda sin rastro nuestro
       * y hay que ir a buscarlo al panel de Mercado Pago.
       *
       * Un 404 no entra acá: obtenerPreaprobacion devuelve null y se sigue de
       * largo, que es lo correcto cuando el preapproval ya no existe.
       */
      const existente = await obtenerPreaprobacion(s.proveedorId);

      if (existente?.estado === "authorized") {
        throw new ErrorApi(
          "El débito automático ya está activo. Si el sistema igual te " +
            "figura sin acceso, esperá un minuto y actualizá la pantalla.",
          409,
        );
      }

      // Autorización a medio hacer: el dueño llegó a Mercado Pago y no
      // terminó. Se lo devuelve al mismo enlace en vez de generar otro.
      if (existente?.estado === "pending" && existente.initPoint) {
        return {
          init_point: existente.initPoint,
          proveedor_id: existente.id,
          reutilizada: true,
          monto: s.montoMensual ?? precioMensual(),
          moneda: s.moneda,
        };
      }
    }

    // El precio NO viene del cliente. Si el hotel ya tiene un importe acordado
    // se respeta ese: lo que paga no puede cambiarle solo porque cambió la
    // lista de precios.
    const monto = s.montoMensual ?? precioMensual();

    const preaprobacion = await crearPreaprobacion({
      hotelId: sesion.hotelId,
      razon: `${MARCA} — ${hotel.nombre}`,
      emailPagador: sesion.email,
      monto,
      moneda: s.moneda,
      urlRetorno: urlDeRetorno(req),
    });

    /*
     * Se guarda el proveedorId y el importe, NADA MÁS.
     *
     * El estado no se toca acá aunque el dueño esté por pagar: todavía no pagó,
     * y el único que puede decir que sí lo hizo es el webhook. Si esta ruta
     * pusiera "activa", cualquiera con sesión de dueño se regalaría un mes
     * apretando un botón y yéndose de la pantalla de Mercado Pago.
     */
    await tx
      .update(suscripciones)
      .set({
        proveedorId: preaprobacion.id,
        montoMensual: monto,
        actualizadoEn: new Date(),
      })
      .where(eq(suscripciones.hotelId, sesion.hotelId));

    return {
      init_point: preaprobacion.initPoint,
      proveedor_id: preaprobacion.id,
      reutilizada: false,
      monto,
      moneda: s.moneda,
    };
  },
  { soloDueño: true, siempreDisponible: true },
);

/* ─────────── AUXILIARES ─────────── */

function precioParaMostrar(
  montoMensual: number | null,
  moneda: string,
): { monto: number; moneda: string; congelado: boolean } | null {
  if (montoMensual != null) {
    return { monto: montoMensual, moneda, congelado: true };
  }

  try {
    return { monto: precioMensual(), moneda, congelado: false };
  } catch {
    // Un precio mal configurado no puede romper la pantalla de estado: el
    // dueño tiene que poder ver igual hasta cuándo tiene acceso. El error real
    // aparece —con su mensaje— cuando intenta suscribirse.
    return null;
  }
}

/**
 * A dónde vuelve el dueño después de autorizar el débito.
 *
 * APP_URL manda, pero si falta se usa el host del request (mismo criterio que
 * el cron de suscripciones para el enlace de los correos). Una variable que
 * falta no puede ser la razón por la que un hotel no pueda pagar.
 *
 * EL `?vuelta=mercadopago` NO ES DECORATIVO. Es lo único que le permite a la
 * pantalla saber que la persona viene de autorizar el débito, y con eso mostrar
 * "estamos confirmando el pago, NO lo pagues de nuevo" durante los segundos que
 * tarda el webhook en mover el estado. Sin el parámetro, quien acaba de pagar
 * vuelve a una pantalla que le sigue diciendo "no pudimos cobrar la
 * suscripción" y el reflejo es pagar por segunda vez.
 */
const RETORNO = "/suscripcion?vuelta=mercadopago";

function urlDeRetorno(req: NextRequest): string {
  const base = process.env.APP_URL?.trim();

  if (base) {
    try {
      return new URL(RETORNO, base).toString();
    } catch {
      console.error(
        "[suscripcion] APP_URL no es una URL válida; se usa el host del " +
          "request para el retorno de Mercado Pago.",
      );
    }
  }

  return new URL(RETORNO, req.nextUrl.origin).toString();
}

/** Body JSON roto ⇒ 422; sin body ⇒ objeto vacío, que es lo que esta ruta espera. */
async function leerJsonOpcional(req: NextRequest): Promise<unknown> {
  const crudo = await req.text();
  if (!crudo.trim()) return {};

  try {
    return JSON.parse(crudo);
  } catch {
    throw new ErrorApi("Body JSON inválido", 422);
  }
}

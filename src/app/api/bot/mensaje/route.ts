import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { TenantDb } from "@/db";
import { chatSessions, type Hotel } from "@/db/schema";
import { rutaBot, ErrorApi } from "@/lib/api";
import { buscarDisponibilidad } from "@/lib/disponibilidad";
import { fechaLocalAInstante, nochesEntre } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import {
  ESTADOS,
  cotizar,
  crearReservaDelBot,
  elegirHabitacion,
  leerJson,
  limitarEnTx,
  maxPersonasDelHotel,
  mensajeReservaCreada,
  procesarMensaje,
  type Cambios,
  type ContextoBotHotel,
  type DatosSesion,
  type Disponibilidad,
  type Politica,
} from "../maquina-estados";

/*
 * Conversación del bot de WhatsApp (era POST /api/bot/handle-message).
 *
 * n8n manda cada mensaje entrante y esta ruta devuelve el texto a responder. El
 * estado de la conversación vive en `chat_sessions`, una fila por (hotel,
 * teléfono). La máquina de estados en sí está en ../maquina-estados.ts y es
 * pura: acá se persiste, se consulta la base y se crea la reserva.
 *
 * TENANT — el punto crítico del port. El endpoint original no tenía forma de
 * saber de qué hotel hablaba: había uno solo. Acá lo resuelve rutaBot con la
 * clave de API del header (X-Clave-Api o Authorization: Bearer hs_...), que a
 * su vez abre withTenant. Con rutaPublica no habría tenant fijado y los INSERT
 * en clientes/reservas fallarían por RLS.
 *
 * CONTRATO DE SALIDA: siempre { reply, action }. `action` vale "PAUSADO"
 * cuando el bot está en silencio (conversación derivada a una persona) —n8n lo
 * lee como "no mandes nada"— y "DUPLICADO" cuando el webhook reintentó un
 * mensaje ya procesado. En todo lo demás va null, como en el original.
 *
 * LO QUE NO SE PORTA DEL ORIGINAL
 *
 *   - La habitación cotizada no se guardaba (había un `pass` con el comentario
 *     "lo usaremos cuando se confirme"), así que al confirmar se volvía a
 *     buscar y se podía reservar OTRA habitación que la que se le mostró al
 *     huésped. Ahora se persiste en chat_sessions.habitacion_id.
 *   - Nombre y DNI sintéticos ("Cliente WhatsApp 4567", dni "WA-91234567"): dos
 *     teléfonos terminados igual colisionaban en un mismo cliente y compartían
 *     reservas. Ahora el bot pregunta el nombre y el DNI queda null; el cliente
 *     se identifica por celular.
 *   - Sin idempotencia: un reintento del webhook reprocesaba el mensaje y podía
 *     crear una segunda reserva. Ahora se guarda el id del mensaje del
 *     proveedor y el duplicado se descarta.
 *   - Los datos bancarios estaban escritos en bot_service.py. En multi-tenant
 *     eso mandaría a los huéspedes del hotel B a la cuenta del hotel A: salen
 *     del registro del hotel, y si no están cargados el bot lo dice.
 *   - Si la confirmación fallaba, respondía { reply: null, action: null } y el
 *     huésped no recibía NADA. Acá siempre sale un texto.
 *   - Commits parciales (cliente por un lado, reserva por otro, sesión al
 *     final): todo va en la transacción que abre rutaBot.
 *   - Sin límite de mensajes y sin vencimiento de sesión.
 */

/** Un teléfono que manda más de 40 mensajes en 5 minutos está inundando. */
const LIMITE_MENSAJES: Politica = { maxIntentos: 40, ventanaMinutos: 5 };

/**
 * Vencimiento de la conversación. En el original una sesión quedaba congelada
 * para siempre: alguien que empezó hace tres meses seguía en ESPERANDO_MASCOTA
 * y su próximo "hola" se interpretaba como respuesta a esa pregunta.
 */
const TTL_HORAS = 12;

const TXT_HILO_PERDIDO =
  "Se me perdió el hilo de la consulta 😅 Arranquemos de nuevo: ¿para qué " +
  "fecha sería el check-in? (AAAA-MM-DD)";

const TXT_SE_OCUPO =
  "Uf, justo se ocupó esa habitación 😕 Probemos con otras fechas. ¿Para qué " +
  "fecha sería el check-in? (AAAA-MM-DD)";

const TXT_NO_PUDE =
  "No pude tomar esa reserva 😕 Probemos de nuevo. ¿Para qué fecha sería el " +
  "check-in? (AAAA-MM-DD)";

const MensajeEntrante = z.object({
  // La clave es literalmente "from", igual que en el original: renombrarla
  // rompería el workflow de n8n en silencio (422 y el bot deja de responder).
  from: z.string().trim().min(3).max(40),
  text: z.string().max(4096),
  // Id del mensaje del proveedor (Evolution / Meta), para idempotencia. Es
  // opcional porque el workflow viejo no lo manda; sin él no hay protección
  // contra reintentos.
  mensaje_id: z.string().trim().max(200).nullish(),
  message_id: z.string().trim().max(200).nullish(),
});

/** El estado de la conversación mientras se procesa el turno. */
type EstadoTurno = DatosSesion & {
  reservaId: string | null;
  /** El bot no lo pregunta; se arrastra si otro canal ya lo cargó. */
  dni: string | null;
};

export const POST = rutaBot(async ({ hotelId, req, tx }) => {
  const datos = MensajeEntrante.parse(await leerJson(req));
  const telefono = datos.from.trim();
  const texto = datos.text.trim();
  const mensajeId = datos.mensaje_id ?? datos.message_id ?? null;

  await limitarEnTx(
    tx,
    `bot-mensaje:${hotelId}:${telefono.replace(/\D/g, "")}`,
    LIMITE_MENSAJES,
  );

  const hotel = await configHotel(tx, hotelId);

  /*
   * Alta o recuperación de la sesión en una sola sentencia. Con SELECT + INSERT
   * dos mensajes simultáneos del mismo teléfono chocaban contra el unique;
   * el ON CONFLICT devuelve la fila que ya estaba. El SET es deliberadamente un
   * no-op: `actualizado_en` no se toca todavía porque el vencimiento lo
   * necesita, y DO NOTHING no devolvería la fila existente.
   */
  const [fila] = await tx
    .insert(chatSessions)
    .values({ hotelId, phone: telefono, estado: ESTADOS.INICIO })
    .onConflictDoUpdate({
      target: [chatSessions.hotelId, chatSessions.phone],
      set: { phone: sql`excluded.phone` },
    })
    .returning();

  if (mensajeId && fila.ultimoMensajeId === mensajeId) {
    // Reintento del webhook: ya se contestó este mensaje. Sin esto el huésped
    // podía terminar con dos reservas por un timeout de red.
    return { reply: null, action: "DUPLICADO" };
  }

  if (fila.botPausado || fila.estado === ESTADOS.DERIVADO_A_HUMANO) {
    // Corta antes de procesar el texto, igual que el original: una vez derivada
    // la conversación, ni "reset" la revive. Despausarla es una acción del
    // hotel, no del huésped.
    return { reply: null, action: "PAUSADO" };
  }

  const vencida =
    Date.now() - fila.actualizadoEn.getTime() > TTL_HORAS * 3_600_000;

  const sesion: EstadoTurno = vencida
    ? {
        estado: ESTADOS.INICIO,
        checkin: null,
        checkout: null,
        personas: null,
        mascota: null,
        habitacionId: null,
        // Los datos de la persona no caducan; los de la consulta sí.
        nombreHuesped: fila.nombreHuesped,
        dni: fila.dni,
        botPausado: false,
        reservaId: null,
      }
    : {
        estado: fila.estado,
        checkin: fila.checkin,
        checkout: fila.checkout,
        personas: fila.personas,
        mascota: fila.mascota,
        habitacionId: fila.habitacionId,
        nombreHuesped: fila.nombreHuesped,
        dni: fila.dni,
        botPausado: fila.botPausado,
        reservaId: fila.reservaId,
      };

  const contexto: ContextoBotHotel = {
    zonaHoraria: hotel.zonaHoraria,
    moneda: hotel.moneda,
    porcentajeSena: hotel.porcentajeSena,
    // El original tenía "1-7" escrito en el código y en el texto del mensaje.
    maxPersonas: await maxPersonasDelHotel(tx),
  };

  const paso = procesarMensaje(sesion, texto, contexto);
  aplicar(sesion, paso.cambios);
  sesion.estado = paso.estado;

  let reply = paso.reply;
  let cambios = paso.cambios;

  /*
   * Segunda pasada: la rama ESPERANDO_MASCOTA deja reply en null y pide
   * disponibilidad, porque la máquina de estados no toca la base. Se consulta y
   * se vuelve a procesar el MISMO texto, ahora con el resultado en la mano.
   */
  if (
    cambios.necesitaDisponibilidad &&
    sesion.checkin &&
    sesion.checkout &&
    sesion.personas !== null &&
    sesion.mascota !== null
  ) {
    const disponibilidad = await consultarDisponibilidad(tx, hotel, {
      checkin: sesion.checkin,
      checkout: sesion.checkout,
      personas: sesion.personas,
      mascota: sesion.mascota,
    });

    const segundo = procesarMensaje(sesion, texto, contexto, disponibilidad);
    aplicar(sesion, segundo.cambios);
    sesion.estado = segundo.estado;
    reply = segundo.reply;
    cambios = segundo.cambios;
  }

  if (cambios.confirmarReserva) {
    reply = await confirmar(tx, hotel, sesion, telefono);
  }

  // Red de seguridad: el original podía responder { reply: null, action: null }
  // y dejar al huésped esperando una respuesta que nunca llegaba.
  if (reply === null && sesion.estado !== ESTADOS.DERIVADO_A_HUMANO) {
    reply = TXT_HILO_PERDIDO;
    sesion.estado = ESTADOS.ESPERANDO_CHECKIN;
  }

  // Un único UPDATE con todo el estado del turno. En el original la sesión se
  // guardaba al final y por su cuenta, así que una falla intermedia dejaba la
  // reserva creada y la conversación en el estado viejo — y el huésped, al
  // escribir de nuevo, creaba una segunda reserva.
  await tx
    .update(chatSessions)
    .set({
      estado: sesion.estado,
      checkin: sesion.checkin,
      checkout: sesion.checkout,
      personas: sesion.personas,
      mascota: sesion.mascota,
      habitacionId: sesion.habitacionId,
      nombreHuesped: sesion.nombreHuesped,
      dni: sesion.dni,
      reservaId: sesion.reservaId,
      botPausado: sesion.botPausado,
      ultimoMensajeId: mensajeId ?? fila.ultimoMensajeId,
      actualizadoEn: new Date(),
    })
    .where(eq(chatSessions.id, fila.id));

  return { reply, action: null };
});

/* ─────────── AUXILIARES ─────────── */

/**
 * Aplica sobre la sesión lo que devolvió la máquina de estados, en el mismo
 * orden que el original: primero los reset, después el pausado, y al final las
 * asignaciones (así un turno que resetea y asigna en la misma vuelta no se
 * pisa a sí mismo).
 */
function aplicar(sesion: EstadoTurno, cambios: Cambios): void {
  if (cambios.resetCampos) {
    sesion.checkin = null;
    sesion.checkout = null;
    sesion.personas = null;
    sesion.mascota = null;
    sesion.habitacionId = null;
    sesion.reservaId = null;
    sesion.botPausado = false;
  }

  if (cambios.resetFechas) {
    sesion.checkin = null;
    sesion.checkout = null;
    // La habitación cotizada era para ESAS fechas: si se caen, se cae también.
    sesion.habitacionId = null;
  }

  if (cambios.limpiarReservaId) sesion.reservaId = null;
  if (cambios.pausarBot) sesion.botPausado = true;

  if (cambios.checkin !== undefined) sesion.checkin = cambios.checkin;
  if (cambios.checkout !== undefined) sesion.checkout = cambios.checkout;
  if (cambios.personas !== undefined) sesion.personas = cambios.personas;
  if (cambios.mascota !== undefined) sesion.mascota = cambios.mascota;
  if (cambios.habitacionId !== undefined) {
    sesion.habitacionId = cambios.habitacionId;
  }
  if (cambios.nombreHuesped !== undefined) {
    sesion.nombreHuesped = cambios.nombreHuesped;
  }
}

/**
 * Disponibilidad para lo que la sesión tiene cargado.
 *
 * El original duplicaba acá adentro la lógica del endpoint de disponibilidad,
 * con un criterio de solapamiento distinto (por forma_pago) que dejaba pasar
 * habitaciones ocupadas y bloqueaba canceladas. Se usa el mismo helper que el
 * panel, la web y /api/bot/disponibilidad: una sola definición de "libre" y una
 * sola de "precio".
 */
async function consultarDisponibilidad(
  tx: TenantDb,
  hotel: Hotel,
  datos: {
    checkin: string;
    checkout: string;
    personas: number;
    mascota: boolean;
  },
): Promise<Disponibilidad> {
  const checkin = fechaLocalAInstante(datos.checkin, hotel.zonaHoraria);
  const checkout = fechaLocalAInstante(datos.checkout, hotel.zonaHoraria);

  const { disponibles } = await buscarDisponibilidad(tx, {
    checkin,
    checkout,
    huespedes: datos.personas,
  });

  const elegida = elegirHabitacion(disponibles, datos.personas);

  if (!elegida) {
    return {
      disponible: false,
      mensaje: "No hay habitaciones disponibles para las fechas solicitadas",
    };
  }

  return {
    disponible: true,
    habitacion: {
      id: elegida.id,
      numero: elegida.numero,
      tipo: elegida.tipo,
      capacidad: elegida.capacidad,
      descripcion: elegida.descripcion,
    },
    cotizacion: cotizar(
      elegida.precio,
      nochesEntre(checkin, checkout),
      datos.mascota,
      hotel.extraMascotaPorNoche,
    ),
  };
}

/**
 * Crea la reserva confirmada y devuelve el texto para el huésped.
 *
 * Muta `sesion`: deja el id de la reserva y la conversación derivada a una
 * persona, que es la que va a confirmar la seña.
 */
async function confirmar(
  tx: TenantDb,
  hotel: Hotel,
  sesion: EstadoTurno,
  telefono: string,
): Promise<string> {
  const { habitacionId, checkin, checkout, personas, mascota, nombreHuesped } =
    sesion;

  if (
    !habitacionId ||
    !checkin ||
    !checkout ||
    personas === null ||
    mascota === null ||
    !nombreHuesped
  ) {
    // Faltan datos: la sesión quedó a medias. El original seguía de largo y
    // respondía vacío.
    sesion.estado = ESTADOS.ESPERANDO_CHECKIN;
    sesion.checkin = null;
    sesion.checkout = null;
    sesion.habitacionId = null;
    return TXT_HILO_PERDIDO;
  }

  try {
    const creada = await crearReservaDelBot(tx, hotel, {
      // Es la habitación que se le COTIZÓ, no una nueva búsqueda.
      habitacionId,
      checkin: fechaLocalAInstante(checkin, hotel.zonaHoraria),
      checkout: fechaLocalAInstante(checkout, hotel.zonaHoraria),
      personas,
      mascota,
      nombreHuesped,
      // El wa_id con el que escribe: es el único dato de contacto verificado.
      celular: telefono,
      // El bot no pide DNI: `clientes.dni` es nullable y el huésped de WhatsApp
      // se identifica por su teléfono. Si otro canal ya lo cargó en la sesión,
      // se aprovecha.
      dni: sesion.dni,
    });

    sesion.reservaId = creada.reservaId;
    // El bot se calla: de acá en adelante atiende una persona, que es quien
    // cobra la seña y responde el comprobante.
    sesion.estado = ESTADOS.DERIVADO_A_HUMANO;

    return mensajeReservaCreada(hotel, creada.sena);
  } catch (error) {
    // La habitación se ocupó entre la cotización y la confirmación, la borraron,
    // o le cambiaron la capacidad. Son reglas de negocio, no fallas: se le
    // explica al huésped y se vuelve a arrancar en vez de devolverle un 4xx que
    // n8n no sabe convertir en texto.
    //
    // Solo se atrapa ErrorApi. Un error de Postgres (por ejemplo el 23P01 de la
    // restricción de exclusión) deja la transacción abortada: no se puede
    // seguir escribiendo después, así que tiene que subir.
    if (error instanceof ErrorApi && error.status < 500) {
      sesion.estado = ESTADOS.ESPERANDO_CHECKIN;
      sesion.checkin = null;
      sesion.checkout = null;
      sesion.habitacionId = null;
      return error.status === 409 ? TXT_SE_OCUPO : TXT_NO_PUDE;
    }
    throw error;
  }
}

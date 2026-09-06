import { z } from "zod";
import { rutaBot, ErrorApi } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { formatearYMD, hoyEn } from "@/lib/fechas";
import {
  crearReservaDelBot,
  fechaDelBot,
  leerJson,
  limitarEnTx,
  type Politica,
} from "../maquina-estados";

/*
 * Alta de reserva desde el bot (era POST /api/reservas/bot).
 *
 * Es el camino "serio" del bot: n8n ya le pidió al huésped nombre, DNI y
 * patente, y manda todo junto. El flujo conversacional vive en
 * /api/bot/mensaje y comparte con este las mismas reglas de negocio, que están
 * en crearReservaDelBot() — en el original cada endpoint tenía su copia y las
 * dos habían divergido.
 *
 * TENANT: rutaBot resuelve el hotel desde la clave de API y abre withTenant, así
 * que el chequeo de solapamiento, el alta del cliente y el INSERT de la reserva
 * corren dentro de UNA transacción con el tenant fijado. Con rutaPublica no
 * habría tenant y las escrituras fallarían por RLS.
 *
 * LO QUE NO SE PORTA DEL ORIGINAL
 *
 *   - Endpoint público sin ninguna autenticación: cualquiera con la URL creaba
 *     reservas ilimitadas. Ahora exige clave de API por hotel y además se limita
 *     por teléfono y por hotel.
 *   - Buscaba al cliente por DNI y le PISABA nombre, celular y patente. Con solo
 *     conocer un DNI se reescribía la ficha de cualquier huésped desde afuera.
 *     Ahora se busca por celular y solo se completan campos vacíos.
 *   - Commiteaba el cliente ANTES de crear la reserva: si la reserva fallaba,
 *     quedaba un cliente huérfano. Todo va en la misma transacción.
 *   - Chequeaba el solapamiento SIN filtrar por estado, así que una reserva
 *     cancelada bloqueaba la habitación para siempre. Ahora usa el criterio del
 *     resto del sistema (todo lo que no esté cancelado).
 *   - Metía "🐾 Viaja con mascota pequeña" DENTRO de nombre_huesped, y ese
 *     string terminaba en el panel y en los reportes. Va a `observaciones`, con
 *     `mascota` y `cantidad_personas` en sus columnas (el original los validaba
 *     y los tiraba).
 *   - Los cinco print() con nombre y DNI en texto plano.
 *   - El 7000 de la mascota y el 50% de la seña, que ahora son del hotel.
 */

// Un teléfono que intenta más de 5 altas por hora está probando algo, no
// reservando. El tope del hotel es la red de contención si se filtra la clave.
const LIMITE_TELEFONO: Politica = { maxIntentos: 5, ventanaMinutos: 60 };
const LIMITE_HOTEL: Politica = { maxIntentos: 60, ventanaMinutos: 60 };

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const NuevaReservaBot = z.object({
  nombre_completo: z.string().trim().min(3).max(80),
  // En el original era obligatorio y por eso el flujo conversacional inventaba
  // uno. `clientes.dni` es nullable: si el huésped lo dictó se guarda, y si no
  // el cliente se identifica igual por celular.
  dni: z.string().trim().min(5).max(20).nullish(),
  celular: z
    .string()
    .trim()
    .min(6)
    .max(40)
    .refine((c) => c.replace(/\D/g, "").length >= 6, "Teléfono inválido"),
  patente: z.string().trim().max(20).nullish(),
  cantidad_personas: z.number().int().positive().max(30),
  // Era un entero autoincremental; ahora es el uuid que devuelve
  // POST /api/bot/disponibilidad en habitacion_seleccionada.id.
  habitacion_id: z.string().uuid(),
  fecha_ingreso: z.string().regex(FECHA, "Formato esperado AAAA-MM-DD"),
  fecha_egreso: z.string().regex(FECHA, "Formato esperado AAAA-MM-DD"),
  mascota: z.boolean().default(false),
  observaciones_mascota: z.string().trim().max(500).nullish(),
});

export const POST = rutaBot(async ({ hotelId, req, tx }) => {
  const datos = NuevaReservaBot.parse(await leerJson(req));

  await limitarEnTx(tx, `bot-reserva:hotel:${hotelId}`, LIMITE_HOTEL);
  await limitarEnTx(
    tx,
    `bot-reserva:tel:${hotelId}:${datos.celular.replace(/\D/g, "")}`,
    LIMITE_TELEFONO,
  );

  const hotel = await configHotel(tx, hotelId);

  const checkin = fechaDelBot(
    datos.fecha_ingreso,
    hotel.zonaHoraria,
    "fecha_ingreso",
  );
  const checkout = fechaDelBot(
    datos.fecha_egreso,
    hotel.zonaHoraria,
    "fecha_egreso",
  );

  if (checkout <= checkin) {
    throw new ErrorApi(
      "La fecha de egreso debe ser posterior a la fecha de ingreso",
      400,
    );
  }

  /*
   * Nada de reservar para ayer. Mismo criterio que el formulario web.
   *
   * Acá pesa más que allá: del otro lado no hay un formulario con un
   * calendario, hay alguien escribiendo una fecha por WhatsApp. "3/9" cuando ya
   * pasó el 3 de septiembre es un error de tipeo frecuente, y sin esto la
   * reserva se creaba igual y aparecía en el panel como algo que ya sucedió.
   *
   * La comparación se hace sobre la fecha ya interpretada en la zona del hotel,
   * no sobre el texto que llegó: el bot acepta varios formatos de entrada.
   */
  if (formatearYMD(checkin, hotel.zonaHoraria) < hoyEn(hotel.zonaHoraria)) {
    throw new ErrorApi(
      "Esa fecha de ingreso ya pasó. Indicá una fecha de hoy en adelante.",
      400,
    );
  }

  const creada = await crearReservaDelBot(tx, hotel, {
    habitacionId: datos.habitacion_id,
    checkin,
    checkout,
    personas: datos.cantidad_personas,
    mascota: datos.mascota,
    nombreHuesped: datos.nombre_completo,
    celular: datos.celular,
    dni: datos.dni,
    patente: datos.patente,
    observacionesMascota: datos.observaciones_mascota,
  });

  const porcentaje = Math.round(hotel.porcentajeSena * 100);

  return {
    success: true,
    mensaje: `Reserva creada exitosamente. Pendiente de seña del ${porcentaje}%.`,
    reserva_id: creada.reservaId,
    cliente: {
      id: creada.cliente.id,
      nombre: creada.cliente.nombre,
      dni: creada.cliente.dni,
      celular: creada.cliente.celular,
    },
    habitacion: {
      id: creada.habitacion.id,
      numero: creada.habitacion.numero,
      tipo: creada.habitacion.tipo,
      capacidad: creada.habitacion.capacidad,
    },
    fechas: {
      checkin: datos.fecha_ingreso,
      checkout: datos.fecha_egreso,
      noches: creada.cotizacion.noches,
    },
    precios: {
      precio_por_noche: creada.cotizacion.precioPorNoche,
      precio_base: creada.cotizacion.precioBase,
      extra_mascota: creada.cotizacion.extraMascota,
      precio_total: creada.cotizacion.precioTotal,
      // Clave con eñe: es el literal que consume el workflow de n8n.
      seña_requerida: creada.sena,
    },
    // No es reservas.estado (que queda en "activa"): es el valor que se guardó
    // en formaPago, que en este sistema hace de estado de pago.
    estado: "PENDIENTE_SEÑA",
    origen: "whatsapp",
    mascota: datos.mascota,
  };
});

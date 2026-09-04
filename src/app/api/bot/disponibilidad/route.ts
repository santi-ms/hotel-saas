import { z } from "zod";
import { rutaBot, ErrorApi } from "@/lib/api";
import { buscarDisponibilidad } from "@/lib/disponibilidad";
import { nochesEntre } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import {
  cotizar,
  elegirHabitacion,
  fechaDelBot,
  leerJson,
} from "../maquina-estados";

/*
 * Disponibilidad inteligente (era POST /api/disponibilidad-inteligente).
 *
 * Es la consulta que hace n8n antes de ofrecerle algo al huésped: devuelve UNA
 * sola habitación, la mejor, con el desglose de precios. No escribe nada.
 *
 * TENANT: rutaBot resuelve el hotel desde la clave de API del header y abre
 * withTenant, así que todo lo que se consulta adentro ya está aislado por RLS.
 * Con rutaPublica el tenant no quedaría fijado y las consultas de dominio
 * devolverían cero filas.
 *
 * LO QUE NO SE PORTA DEL ORIGINAL
 *
 *   - El filtro de solapamiento iba sobre `forma_pago IN (...)`: una reserva
 *     pagada en efectivo NO bloqueaba la habitación (sobreventa) y una reserva
 *     CANCELADA sí la bloqueaba. Acá se usa buscarDisponibilidad(), el mismo
 *     criterio que el panel y la web: bloquea todo lo que no esté cancelado.
 *     Es un cambio de resultados declarado, no un descuido.
 *   - El precio dinámico era código muerto: la consulta no traía
 *     precio_minimo/precio_maximo, así que la guarda siempre daba verdadero y
 *     el bot cotizaba el precio fijo aunque el hotel tuviera rango configurado.
 *     Acá la cotización sale de buscarDisponibilidad() ⇒ dinámico cuando el
 *     hotel tiene rango, fijo cuando no. UNA sola fuente de precio para el bot,
 *     el panel y la web: el huésped no puede ver un precio y que le cobren otro.
 *   - Los ~10 print() por request.
 *   - El 7000 del recargo por mascota, que ahora es del hotel.
 *
 * LO QUE SÍ SE MANTIENE: la asimetría del contrato. La rama negativa responde
 * 200 SIN la clave "fechas". Es feo, pero es lo que consume n8n y agregarla o
 * sacarla es un cambio que hay que avisarle al consumidor.
 */

const Consulta = z.object({
  checkin: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado AAAA-MM-DD"),
  checkout: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato esperado AAAA-MM-DD"),
  // El original aceptaba cualquier entero (incluso negativo) y el rango 1-7
  // solo vivía en el chatbot.
  personas: z.number().int().positive().max(30),
  mascota: z.boolean().default(false),
});

export const POST = rutaBot(async ({ req, hotelId, tx }) => {
  const datos = Consulta.parse(await leerJson(req));
  const hotel = await configHotel(tx, hotelId);

  const checkin = fechaDelBot(datos.checkin, hotel.zonaHoraria, "checkin");
  const checkout = fechaDelBot(datos.checkout, hotel.zonaHoraria, "checkout");

  if (checkout <= checkin) {
    throw new ErrorApi(
      "La fecha de egreso debe ser posterior a la fecha de ingreso",
      400,
    );
  }

  const { disponibles } = await buscarDisponibilidad(tx, {
    checkin,
    checkout,
    huespedes: datos.personas,
  });

  const elegida = elegirHabitacion(disponibles, datos.personas);

  if (!elegida) {
    // 200 a propósito: no hay lugar no es un error, y n8n discrimina por
    // `disponible`.
    return {
      disponible: false,
      mensaje:
        `No hay habitaciones disponibles para ${datos.personas} personas ` +
        "en las fechas solicitadas",
      habitacion_seleccionada: null,
      precios: null,
      extras: null,
    };
  }

  const noches = nochesEntre(checkin, checkout);
  const precios = cotizar(
    elegida.precio,
    noches,
    datos.mascota,
    hotel.extraMascotaPorNoche,
  );

  return {
    disponible: true,
    mensaje: `Habitación ${elegida.numero} disponible`,
    habitacion_seleccionada: {
      // uuid, ya no un entero: es el mismo id que espera POST /api/bot/reservas.
      id: elegida.id,
      numero: elegida.numero,
      tipo: elegida.tipo,
      capacidad: elegida.capacidad,
      descripcion: elegida.descripcion,
    },
    precios: {
      precio_por_noche: precios.precioPorNoche,
      noches: precios.noches,
      precio_base: precios.precioBase,
      extra_mascota: precios.extraMascota,
      precio_total: precios.precioTotal,
    },
    extras: datos.mascota
      ? {
          mascota: {
            incluida: true,
            precio_por_noche: hotel.extraMascotaPorNoche,
            total: precios.extraMascota,
          },
        }
      : null,
    fechas: { checkin: datos.checkin, checkout: datos.checkout },
  };
});

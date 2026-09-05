import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { registrarCambioReserva } from "@/lib/auditoria";
import { configHotel } from "@/lib/hotel";
import {
  cantidad,
  consultaListado,
  exigirClienteDelHotel,
  exigirHabitacionLibre,
  exigirRangoValido,
  leerBody,
  monto,
  obtenerHabitacion,
  parsearFechaHora,
  serializarReserva,
} from "./_lib/comun";

/*
 * Alta rápida de mostrador y listado general.
 *
 * En el original (hotel.py:2073 y 2242) el alta guardaba cliente_id = 0 —una
 * referencia a un cliente que no existe— para poder cargar una reserva sin
 * datos del huésped. Acá `reservas.cliente_id` es nullable justamente para eso:
 * la reserva de mostrador queda sin cliente asociado, que es la verdad, en vez
 * de apuntar a un id inventado.
 */

const NuevaReserva = z.object({
  habitacion_id: z.string().uuid(),
  nombre_huesped: z.string().trim().min(1).max(120),
  // Es el TOTAL de la estadía, no el precio por noche. El original tampoco lo
  // validaba contra el precio de la habitación y se mantiene así: el mostrador
  // negocia descuentos y tiene que poder cargarlos.
  precio: monto,
  seña: monto.default(0),
  forma_pago: z.string().trim().min(1).max(60).default("pendiente"),
  fecha_checkin: z.string().trim().min(8),
  fecha_checkout: z.string().trim().min(8),

  // Columnas nuevas: el original no tenía dónde guardarlas.
  observaciones: z.string().trim().max(1000).nullable().optional(),
  mascota: z.boolean().default(false),
  cantidad_personas: cantidad.nullable().optional(),
  // Opcional: permite enganchar la reserva de mostrador a un cliente ya
  // cargado. El original no lo permitía porque no tenía cómo.
  cliente_id: z.string().uuid().nullable().optional(),
});

const Filtros = z.object({
  estado: z.enum(["activa", "completada", "cancelada"]).nullish(),
  limite: z.coerce.number().int().positive().max(500).nullish(),
  offset: z.coerce.number().int().nonnegative().nullish(),
});

/**
 * Devuelve un ARRAY en el nivel superior, no un objeto: es lo que consume la
 * grilla principal.
 *
 * Sin filtros devuelve todo el histórico —incluidas canceladas y completadas—
 * igual que el original. `estado`, `limite` y `offset` son agregados
 * opcionales: sin ellos el contrato es idéntico, con ellos el frontend puede
 * dejar de bajarse años de reservas en cada pantalla.
 */
export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);
  const filtros = Filtros.parse({
    estado: url.searchParams.get("estado"),
    limite: url.searchParams.get("limite"),
    offset: url.searchParams.get("offset"),
  });

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  // El original no tenía ORDER BY y se apoyaba en el orden de inserción que
  // devolvía Postgres. Con UUID ese orden implícito ya no existe, así que se
  // ordena por creadoEn, que es lo mismo que veía el frontend.
  const consulta = consultaListado(tx)
    .where(filtros.estado ? eq(reservas.estado, filtros.estado) : undefined)
    .orderBy(asc(reservas.creadoEn))
    .$dynamic();

  if (filtros.limite) {
    consulta.limit(filtros.limite).offset(filtros.offset ?? 0);
  }

  const filas = await consulta;
  return filas.map((f) => serializarReserva(f, zonaHoraria));
});

export const POST = rutaProtegida(async ({ req, sesion, tx }) => {
  const datos = NuevaReserva.parse(await leerBody(req));
  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  const checkin = parsearFechaHora(
    datos.fecha_checkin,
    zonaHoraria,
    "fecha_checkin",
  );
  const checkout = parsearFechaHora(
    datos.fecha_checkout,
    zonaHoraria,
    "fecha_checkout",
  );

  exigirRangoValido(checkin, checkout);

  // El original solo buscaba la habitación para armar el mensaje de error, así
  // que aceptaba reservas contra habitaciones inexistentes.
  const habitacion = await obtenerHabitacion(tx, datos.habitacion_id);

  if (datos.cliente_id) await exigirClienteDelHotel(tx, datos.cliente_id);

  await exigirHabitacionLibre(tx, habitacion, checkin, checkout, zonaHoraria);

  const [creada] = await tx
    .insert(reservas)
    .values({
      hotelId: sesion.hotelId,
      clienteId: datos.cliente_id ?? null,
      habitacionId: habitacion.id,
      fechaCheckin: checkin,
      fechaCheckout: checkout,
      sena: datos.seña,
      totalEstadia: datos.precio,
      formaPago: datos.forma_pago,
      nombreHuesped: datos.nombre_huesped,
      // El original dejaba origen en NULL en todos los caminos salvo el bot, y
      // después no había forma de saber de dónde había salido cada reserva.
      origen: "mostrador",
      observaciones: datos.observaciones ?? null,
      mascota: datos.mascota,
      cantidadPersonas: datos.cantidad_personas ?? null,
    })
    .returning();

  await registrarCambioReserva(tx, {
    hotelId: sesion.hotelId,
    reservaId: creada.id,
    accion: "creada",
    usuarioId: sesion.usuarioId,
    origen: "panel",
  });

  // El original devolvía solo { mensaje } y el frontend tenía que releer la
  // lista entera para enterarse del id de lo que acababa de crear.
  return {
    mensaje: "Reserva registrada",
    reserva_id: creada.id,
    reserva: serializarReserva(
      {
        r: creada,
        clienteNombre: null,
        clienteCelular: null,
        habitacionNumero: habitacion.numero,
      },
      zonaHoraria,
    ),
  };
});

import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { clientes, habitaciones, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { formatearYMD } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import { diasHasta, FORMAS_PAGO_PENDIENTE } from "../_lib/comun";

/*
 * Reservas con la seña sin cobrar, con los datos de contacto para reclamarla.
 *
 * El filtro es por IGUALDAD EXACTA contra dos strings ("Seña Pendiente" y
 * "Pendiente - Reserva Web"), tal cual el original. Queda afuera el default
 * "pendiente" en minúscula que escribe POST /reservas: es raro, pero
 * normalizarlo cambiaría en silencio la lista que el hotel viene usando.
 *
 * DOS ARREGLOS SOBRE EL ORIGINAL
 *
 * 1. dias_restantes reventaba: restaba un datetime naive (el que devolvía la
 *    columna sin zona) menos uno aware, y Python tira TypeError → 500. Acá se
 *    cuenta la diferencia en días calendario en la zona del hotel.
 *
 * 2. Las fechas se formateaban con el datetime crudo de la base, que era hora
 *    argentina disfrazada. Ahora se recortan con la zona del hotel.
 */

export const GET = rutaProtegida(async ({ sesion, tx }) => {
  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  const filas = await tx
    .select({
      id: reservas.id,
      fechaCheckin: reservas.fechaCheckin,
      fechaCheckout: reservas.fechaCheckout,
      sena: reservas.sena,
      totalEstadia: reservas.totalEstadia,
      formaPago: reservas.formaPago,
      clienteNombre: clientes.nombre,
      clienteDni: clientes.dni,
      clienteCelular: clientes.celular,
      habitacionNumero: habitaciones.numero,
      habitacionTipo: habitaciones.tipo,
    })
    .from(reservas)
    .leftJoin(clientes, eq(clientes.id, reservas.clienteId))
    .leftJoin(habitaciones, eq(habitaciones.id, reservas.habitacionId))
    .where(
      and(
        inArray(reservas.formaPago, [...FORMAS_PAGO_PENDIENTE]),
        ne(reservas.estado, "cancelada"),
      ),
    )
    .orderBy(asc(reservas.fechaCheckin));

  const listado = filas.map((f) => ({
    reserva_id: f.id,
    cliente: {
      nombre: f.clienteNombre ?? "Cliente no encontrado",
      dni: f.clienteDni ?? "N/A",
      celular: f.clienteCelular ?? "N/A",
    },
    habitacion: {
      numero: f.habitacionNumero ?? "N/A",
      tipo: f.habitacionTipo ?? "N/A",
    },
    fecha_checkin: formatearYMD(f.fechaCheckin, zonaHoraria),
    fecha_checkout: formatearYMD(f.fechaCheckout, zonaHoraria),
    seña: f.sena,
    total_estadia: f.totalEstadia,
    // "estado" acá es el valor de forma_pago, NO el campo estado de la
    // reserva. Es el contrato del original.
    estado: f.formaPago,
    dias_restantes: diasHasta(f.fechaCheckin, zonaHoraria),
  }));

  return {
    total_pendientes: listado.length,
    // OJO: suma las SEÑAS, no lo adeudado. Se mantiene porque es el número que
    // el frontend viene mostrando; el saldo real va abajo, como clave nueva.
    monto_total_pendiente: listado.reduce((t, r) => t + r.seña, 0),
    monto_saldo_pendiente: listado.reduce(
      (t, r) => t + (r.total_estadia - r.seña),
      0,
    ),
    reservas: listado,
  };
});

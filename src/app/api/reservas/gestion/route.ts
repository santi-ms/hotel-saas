import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { TenantDb } from "@/db";
import { clientes, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { registrarCambioReserva } from "@/lib/auditoria";
import { configHotel } from "@/lib/hotel";
import {
  cantidad,
  exigirHabitacionLibre,
  exigirRangoValido,
  fechaCalendaria,
  leerBody,
  monto,
  obtenerHabitacion,
} from "../_lib/comun";

/*
 * Alta completa desde el sistema de gestión (era POST /reservas-gestion).
 * Es el camino principal de carga del mostrador: resuelve el cliente por
 * DNI + celular y después crea la reserva.
 *
 * DOS COSAS QUE EL ORIGINAL HACÍA MAL Y ACÁ NO
 *
 * 1. Envolvía todo en un try/except Exception. Como HTTPException hereda de
 *    Exception, sus propios errores volvían a salir como un 400 genérico con el
 *    mensaje anidado adentro ("Error al procesar reserva: 404: Habitación con
 *    ID 9 no encontrada"). El frontend nunca veía un 404 ni el texto limpio del
 *    solapamiento. Acá cada error sale con su código real.
 *
 * 2. Hacía dos commits separados (cliente y reserva) sin transacción: si fallaba
 *    la reserva quedaba el cliente creado igual. Acá todo el handler corre
 *    dentro de la transacción que abre rutaProtegida, así que o entran las dos
 *    cosas o no entra ninguna.
 */

const ReservaGestion = z.object({
  nombre_completo: z.string().trim().min(1).max(120),
  dni: z.string().trim().min(1).max(30),
  celular: z.string().trim().min(1).max(40),
  patente: z.string().trim().max(20).nullish(),
  cantidad_personas: cantidad,
  habitacion_id: z.string().uuid(),
  fecha_ingreso: z.string().trim().min(8),
  fecha_egreso: z.string().trim().min(8),
  precio_total: monto,
  seña: monto,
  forma_pago: z.string().trim().min(1).max(60),
  mascota: z.boolean().default(false),
  observaciones_mascota: z.string().trim().max(500).nullish(),
  observaciones: z.string().trim().max(1000).nullish(),
  // Se reciben para no romper al cliente viejo y se descartan: no hay columnas
  // para dos precios. Ver `pendientes`.
  precio_lista: monto.nullish(),
  precio_efectivo: monto.nullish(),
});

export const POST = rutaProtegida(async ({ req, sesion, tx }) => {
  const datos = ReservaGestion.parse(await leerBody(req));
  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  const habitacion = await obtenerHabitacion(tx, datos.habitacion_id);

  // El sistema de gestión manda dd/mm/aaaa, distinto del YYYY-MM-DD del resto
  // del sistema. Los dos entran.
  const checkin = fechaCalendaria(
    datos.fecha_ingreso,
    zonaHoraria,
    "fecha_ingreso",
  );
  const checkout = fechaCalendaria(
    datos.fecha_egreso,
    zonaHoraria,
    "fecha_egreso",
  );

  exigirRangoValido(checkin, checkout);
  await exigirHabitacionLibre(tx, habitacion, checkin, checkout, zonaHoraria);

  const clienteId = await resolverCliente(tx, sesion.hotelId, datos);

  /*
   * Las observaciones ahora SE GUARDAN. El original armaba exactamente este
   * texto (hotel.py:2201-2208) y después no lo escribía en ningún lado: al día
   * siguiente nadie sabía que había un perro en la habitación.
   */
  const notas: string[] = [];
  if (datos.mascota) notas.push("🐾 Viaja con mascota pequeña");
  if (datos.observaciones_mascota) {
    notas.push(`Detalles mascota: ${datos.observaciones_mascota}`);
  }
  if (datos.observaciones) notas.push(datos.observaciones);

  const [creada] = await tx
    .insert(reservas)
    .values({
      hotelId: sesion.hotelId,
      clienteId,
      habitacionId: habitacion.id,
      fechaCheckin: checkin,
      fechaCheckout: checkout,
      sena: datos.seña,
      // Tal cual lo manda el mostrador: no se recalcula contra el precio de la
      // habitación ni contra las noches, igual que el original.
      totalEstadia: datos.precio_total,
      formaPago: datos.forma_pago,
      nombreHuesped: datos.nombre_completo,
      origen: "gestion",
      observaciones: notas.length > 0 ? notas.join(" | ") : null,
      mascota: datos.mascota,
      cantidadPersonas: datos.cantidad_personas,
    })
    .returning({ id: reservas.id });

  await registrarCambioReserva(tx, {
    hotelId: sesion.hotelId,
    reservaId: creada.id,
    accion: "creada",
    usuarioId: sesion.usuarioId,
    origen: "panel",
  });

  const mascotaMsg = datos.mascota ? " (con mascota)" : "";

  return {
    mensaje: `Reserva registrada desde sistema de gestión${mascotaMsg}`,
    reserva_id: creada.id,
    cliente_id: clienteId,
    mascota: datos.mascota,
    precio_total: datos.precio_total,
  };
});

/* ─────────── CLIENTE ─────────── */

/**
 * Resolución de cliente, en el mismo orden que el original (hotel.py:2154):
 *
 *   1. Busca por DNI + celular exactos.
 *   2. Si el nombre coincide, lo reutiliza tal cual.
 *   3. Si no coincide, reutiliza la fila y le pisa el nombre (y la patente,
 *      solo si vino una).
 *   4. Si no hay ninguno, crea uno nuevo — aunque ya exista otro con el mismo
 *      DNI y distinto celular. Eso NO es un descuido: el índice único del
 *      esquema es (hotel_id, dni, celular) justamente para permitirlo, porque
 *      el DNI se tipea mal seguido y un unique por DNI rechazaría altas que hoy
 *      funcionan.
 *
 * Único arreglo: en el paso 3 el original no actualizaba la patente cuando el
 * nombre SÍ coincidía, así que un auto nuevo del mismo huésped nunca se
 * registraba. Acá se actualiza en los dos casos.
 */
async function resolverCliente(
  tx: TenantDb,
  hotelId: string,
  datos: {
    dni: string;
    celular: string;
    nombre_completo: string;
    patente?: string | null;
  },
): Promise<string> {
  const [existente] = await tx
    .select({ id: clientes.id, nombre: clientes.nombre })
    .from(clientes)
    .where(and(eq(clientes.dni, datos.dni), eq(clientes.celular, datos.celular)))
    .limit(1);

  if (existente) {
    const mismoNombre =
      existente.nombre.trim().toLowerCase() ===
      datos.nombre_completo.trim().toLowerCase();

    const cambios: { nombre?: string; patente?: string } = {};
    if (!mismoNombre) cambios.nombre = datos.nombre_completo;
    if (datos.patente) cambios.patente = datos.patente;

    if (Object.keys(cambios).length > 0) {
      await tx.update(clientes).set(cambios).where(eq(clientes.id, existente.id));
    }

    return existente.id;
  }

  const [creado] = await tx
    .insert(clientes)
    .values({
      hotelId,
      nombre: datos.nombre_completo,
      dni: datos.dni,
      celular: datos.celular,
      patente: datos.patente ?? null,
      origen: "manual",
    })
    .returning({ id: clientes.id });

  return creado.id;
}

import { eq } from "drizzle-orm";
import { z } from "zod";
import { reservas } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { CAMPOS_AUDITADOS, registrarCambioReserva } from "@/lib/auditoria";
import { configHotel } from "@/lib/hotel";
import {
  cantidad,
  exigirClienteDelHotel,
  exigirHabitacionLibre,
  exigirRangoValido,
  leerBody,
  monto,
  obtenerHabitacion,
  obtenerReserva,
  parsearFechaHora,
} from "../_lib/comun";

/*
 * Edición y cancelación de una reserva.
 *
 * Del original (hotel.py:2339 y 2447) se dejaron afuera dos cosas:
 *
 *   - El bloque de "verificación" post-commit (flush + expire_all + relectura +
 *     dos HTTP 500 distintos si el valor releído no coincidía). Era el resto de
 *     una sesión de depuración de la caché de SQLAlchemy; adentro de una
 *     transacción normal esos 500 son inalcanzables.
 *
 *   - El chequeo de rol hecho a mano DESPUÉS de buscar la reserva. Con ese
 *     orden, un empleado distinguía por el código de respuesta (404 vs 403) qué
 *     ids de reserva existían. Acá el rol lo verifica rutaProtegida antes de
 *     tocar la base.
 */

const Cambios = z.object({
  habitacion_id: z.string().uuid().nullish(),
  nombre_huesped: z.string().trim().min(1).max(120).nullish(),
  precio: monto.nullish(),
  seña: monto.nullish(),
  forma_pago: z.string().trim().min(1).max(60).nullish(),
  fecha_checkin: z.string().trim().min(8).nullish(),
  fecha_checkout: z.string().trim().min(8).nullish(),

  // Campos que el original no dejaba editar. `estado` es el que más falta
  // hacía: una reserva cancelada por error no se podía reactivar por API.
  estado: z.enum(["activa", "completada", "cancelada"]).nullish(),
  cliente_id: z.string().uuid().nullable().optional(),
  observaciones: z.string().trim().max(1000).nullable().optional(),
  mascota: z.boolean().nullish(),
  cantidad_personas: cantidad.nullable().optional(),
});

const Id = z.object({ id: z.string().uuid() });

export const PUT = rutaProtegida<{ id: string }>(
  async ({ req, sesion, tx, params }) => {
    const { id } = Id.parse(params);
    const datos = Cambios.parse(await leerBody(req));
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    const reserva = await obtenerReserva(tx, id);

    // Valores finales: lo que vino, y si no vino, lo que ya tenía la reserva.
    const habitacionIdFinal = datos.habitacion_id ?? reserva.habitacionId;
    const checkinFinal = datos.fecha_checkin
      ? parsearFechaHora(datos.fecha_checkin, zonaHoraria, "fecha_checkin")
      : reserva.fechaCheckin;
    const checkoutFinal = datos.fecha_checkout
      ? parsearFechaHora(datos.fecha_checkout, zonaHoraria, "fecha_checkout")
      : reserva.fechaCheckout;
    const estadoFinal = datos.estado ?? reserva.estado;

    // El rango se valida SOLO si el body trae alguna fecha. PATCH /checkout
    // deja fecha_checkout == fecha_checkin cuando el huésped entra y sale el
    // mismo día —rango vacío, que es justamente lo que libera la habitación—;
    // validar siempre haría que esa reserva ya no se pueda editar ni para
    // corregirle el nombre, porque el 422 saltaría con un body que ni siquiera
    // toca las fechas.
    if (datos.fecha_checkin != null || datos.fecha_checkout != null) {
      exigirRangoValido(checkinFinal, checkoutFinal);
    }

    // El original verificaba la existencia de la habitación DESPUÉS del
    // solapamiento y devolvía 400. Va antes y con 404, que es lo que es.
    const habitacion = await obtenerHabitacion(tx, habitacionIdFinal);

    if (datos.cliente_id) await exigirClienteDelHotel(tx, datos.cliente_id);

    // Una reserva cancelada no ocupa la habitación, así que tampoco tiene
    // sentido validarle el solapamiento. Un rango vacío tampoco ocupa nada: la
    // restricción reservas_sin_solapamiento compara tstzrange y un rango vacío
    // no se solapa con ninguno, así que chequearlo acá devolvería un 409 que la
    // base no devuelve.
    if (estadoFinal !== "cancelada" && checkoutFinal > checkinFinal) {
      await exigirHabitacionLibre(
        tx,
        habitacion,
        checkinFinal,
        checkoutFinal,
        zonaHoraria,
        reserva.id, // sin esto la reserva choca contra sí misma
      );
    }

    const cambios: Partial<typeof reservas.$inferInsert> = {};

    // null y ausente significan "no tocar", igual que el `is not None` del
    // original.
    if (datos.habitacion_id != null) cambios.habitacionId = habitacionIdFinal;
    if (datos.nombre_huesped != null) cambios.nombreHuesped = datos.nombre_huesped;
    if (datos.precio != null) cambios.totalEstadia = datos.precio;
    if (datos.seña != null) cambios.sena = datos.seña;
    if (datos.forma_pago != null) cambios.formaPago = datos.forma_pago;
    if (datos.fecha_checkin != null) cambios.fechaCheckin = checkinFinal;
    if (datos.fecha_checkout != null) cambios.fechaCheckout = checkoutFinal;
    if (datos.estado != null) cambios.estado = datos.estado;
    if (datos.mascota != null) cambios.mascota = datos.mascota;

    // En las columnas nuevas un null explícito SÍ significa "borrá el dato":
    // no hay contrato viejo que respetar y hace falta poder limpiarlas.
    if (datos.cliente_id !== undefined) cambios.clienteId = datos.cliente_id;
    if (datos.observaciones !== undefined) {
      cambios.observaciones = datos.observaciones;
    }
    if (datos.cantidad_personas !== undefined) {
      cambios.cantidadPersonas = datos.cantidad_personas;
    }

    if (Object.keys(cambios).length > 0) {
      await tx.update(reservas).set(cambios).where(eq(reservas.id, reserva.id));

      /*
       * `reserva` es la fila TAL CUAL estaba: la lectura que ya se hizo arriba
       * para validar, sin una segunda consulta. Y `cambios` es exactamente lo
       * que se acaba de escribir, así que el diff no puede desincronizarse del
       * UPDATE — si mañana alguien agrega un campo editable, entra solo.
       *
       * El helper compara y descarta lo que no cambió: guardar la pantalla de
       * edición sin tocar nada no deja fila.
       */
      await registrarCambioReserva(tx, {
        hotelId: sesion.hotelId,
        reservaId: reserva.id,
        // Editar y cancelar por acá son la misma operación para el sistema,
        // pero no para quien lee el historial: si este PUT deja la reserva
        // cancelada, eso es lo que se registra.
        accion:
          cambios.estado === "cancelada" && reserva.estado !== "cancelada"
            ? "cancelada"
            : "editada",
        usuarioId: sesion.usuarioId,
        origen: "panel",
        antes: reserva,
        despues: cambios,
        /*
         * Este UPDATE puede tocar columnas que no se auditan (hoy `clienteId`).
         * Cuando eso pasa el diff da vacío y, sin esta marca, la edición no
         * dejaría NINGUNA fila: el historial contestaría "no se tocó" sobre una
         * reserva que sí se tocó. Se calcula contra CAMPOS_AUDITADOS y no con
         * una lista a mano para que un campo editable nuevo quede cubierto solo.
         *
         * Cuando el body solo trae campos auditados y ninguno cambió, esto es
         * false y se mantiene la regla de siempre: guardar la pantalla de
         * edición sin tocar nada no deja fila.
         */
        registrarSinCambios: !Object.keys(cambios).every((campo) =>
          (CAMPOS_AUDITADOS as readonly string[]).includes(campo),
        ),
      });
    }

    // El body vacío es válido y el original igual respondía OK: se mantiene.
    return {
      mensaje: "Reserva actualizada correctamente",
      habitacion_id: habitacion.id,
      habitacion_numero: habitacion.numero,
    };
  },
);

/**
 * Cancela. A pesar del verbo es una baja lógica: la fila queda, con
 * estado = "cancelada", para no perder el historial.
 *
 * Idempotente: cancelar dos veces responde lo mismo. Al quedar cancelada, la
 * reserva deja de bloquear la habitación en todas las consultas de
 * solapamiento —incluida la restricción de exclusión de la base— pero sigue
 * apareciendo en GET /reservas.
 */
export const DELETE = rutaProtegida<{ id: string }>(
  async ({ sesion, tx, params }) => {
    const { id } = Id.parse(params);

    /*
     * Se lee la reserva ANTES de tocarla. Es una consulta que antes no estaba, y
     * es la que hace que esta ruta deje de ser incontestable: un UPDATE ...
     * RETURNING devuelve la fila NUEVA, o sea "cancelada", que es justo el dato
     * que ya se sabe. Para poder decir de qué estado venía hay que haberlo leído.
     *
     * obtenerReserva ya tira el 404, así que el comportamiento no cambia: id
     * inexistente (o de otro hotel, que RLS convierte en inexistente) ⇒ 404.
     */
    const reserva = await obtenerReserva(tx, id);

    const [cancelada] = await tx
      .update(reservas)
      .set({ estado: "cancelada" })
      .where(eq(reservas.id, reserva.id))
      .returning({ id: reservas.id });

    if (!cancelada) throw new ErrorApi("Reserva no encontrada", 404);

    // Cancelar dos veces sigue respondiendo lo mismo (es idempotente a
    // propósito), pero la segunda no deja fila: el diff da vacío.
    await registrarCambioReserva(tx, {
      hotelId: sesion.hotelId,
      reservaId: reserva.id,
      accion: "cancelada",
      usuarioId: sesion.usuarioId,
      origen: "panel",
      antes: reserva,
      despues: { estado: "cancelada" },
    });

    return { mensaje: "Reserva cancelada correctamente", estado: "cancelada" };
  },
  { soloDueño: true },
);

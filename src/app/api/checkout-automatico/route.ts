import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { barrerHotel } from "./_lib";

/*
 * POST /api/checkout-automatico — disparo manual del barrido, para este hotel.
 *
 * El barrido de verdad lo hace el cron (GET /api/cron/checkout, ver
 * vercel.json). Esto queda porque es el endpoint que el sistema viejo exponía y
 * porque sirve para no esperar a mañana cuando recepción quiere liberar las
 * habitaciones ahora. Corre exactamente la misma función que el cron, así que
 * los dos caminos no pueden divergir.
 *
 * SOLO DUEÑO. En el original alcanzaba con estar logueado: cualquier empleado
 * podía disparar una mutación masiva sobre todas las reservas del hotel.
 *
 * El body se ignora, igual que en el original: no hay nada que parametrizar.
 * La hora de corte sale de hoteles.horaCheckout, no de un 10 hardcodeado.
 */

export const POST = rutaProtegida(
  async ({ sesion, tx }) => {
    const hotel = await configHotel(tx, sesion.hotelId);

    // Mismo barrido que el cron, pero acá SÍ hay alguien: queda su nombre en el
    // historial de cada reserva cerrada. Es una mutación masiva disparada a
    // mano; que se sepa quién apretó el botón es el punto.
    const resumen = await barrerHotel(tx, hotel, {
      origen: "panel",
      usuarioId: sesion.usuarioId,
    });

    return {
      success: true,
      mensaje: "Check-out automático ejecutado correctamente",
      ...resumen,
    };
  },
  { soloDueño: true },
);

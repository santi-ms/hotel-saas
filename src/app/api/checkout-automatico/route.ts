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
    const resumen = await barrerHotel(tx, hotel);

    return {
      success: true,
      mensaje: "Check-out automático ejecutado correctamente",
      ...resumen,
    };
  },
  { soloDueño: true },
);

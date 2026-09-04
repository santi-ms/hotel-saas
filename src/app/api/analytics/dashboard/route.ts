import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { partesEn } from "@/lib/fechas";
import { resumenMensual } from "../_comun";

/*
 * GET /api/analytics/dashboard — tarjetas del mes en curso.
 *
 * Ingresos, gastos, beneficio neto, conteos y tasa de ocupación del mes que
 * corre, del día 1 hasta el final de hoy en la zona horaria del hotel.
 *
 * Toda la cuenta vive en resumenMensual() (analytics/_comun.ts), que es la que
 * usa GET /analytics/reporte-mensual: son literalmente los mismos campos y no
 * pueden divergir. Ahí están documentados los tres criterios de plata del
 * dominio (devengado al check-in, pedidos solo PAGADO, ventanas a medianoche).
 */
export const GET = rutaProtegida(
  async ({ sesion, tx }) => {
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

    // "Mes en curso" es el mes del hotel, no el del servidor. El original tenía
    // America/Argentina/Buenos_Aires fijo en el código.
    const hoy = partesEn(new Date(), zonaHoraria);

    return resumenMensual(tx, zonaHoraria, hoy.año, hoy.mes);
  },
  { soloDueño: true },
);

import { sql } from "drizzle-orm";
import { reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  fechaHoraLocal,
  instanteCorte,
  pendientesDeBarrido,
  SCHEDULE_CRON,
  TOPE_POR_CORRIDA,
} from "../_lib";

/*
 * GET /api/checkout-automatico/estado — panel del sistema de checkout.
 *
 * Es el /status-checkout del original. Solo lectura.
 *
 * LOS TRES CONTADORES ESTABAN MAL ETIQUETADOS Y ACÁ SE ARREGLARON:
 *
 *   - `reservas_activas` no miraba el estado: contaba TODAS las reservas de la
 *     historia, canceladas incluidas, y solo descartaba dos strings dentro de
 *     forma_pago. Ahora son las que están en estado "activa".
 *
 *   - `checkouts_pendientes_hoy` usaba como límite el final del día (23:59:59)
 *     mientras que el barrido cortaba a las 10:00, así que el número NUNCA
 *     coincidía con lo que el barrido iba a procesar, que es justo para lo que
 *     sirve. Ahora es exactamente la misma condición que usa el barrido, la
 *     misma función: si dice 7, el próximo barrido cierra 7.
 *
 *   - `total_checkouts_automaticos` contaba el sentinela dentro de forma_pago.
 *     Ahora sale de la columna checkoutAutomatico. Sigue siendo el total
 *     histórico, sin cota de fecha, como en el original.
 *
 * El bloque `sistema_checkout` era texto fijo con emoji que decía "Manual (sin
 * scheduler automático)" y "Argentina (UTC-3)". Ahora refleja la realidad: el
 * cron está activo, con su expresión, la hora de corte del hotel y su zona.
 *
 * Un solo escaneo de reservas para los contadores agregados, en vez de los tres
 * `len(select(...).all())` del original, que traían todas las filas a memoria
 * nada más que para contarlas.
 */

// El instante del último barrido de este hotel. Va como agregado filtrado para
// no sumar una consulta más: sale del mismo escaneo que los contadores.
const ultimoBarrido = sql<
  Date | null
>`max(${reservas.checkoutRealizadoEn}) filter (where ${reservas.checkoutAutomatico})`;

export const GET = rutaProtegida(async ({ sesion, tx }) => {
  const hotel = await configHotel(tx, sesion.hotelId);
  const { zonaHoraria, horaCheckout } = hotel;

  const corte = instanteCorte(zonaHoraria, horaCheckout);

  const [totales] = await tx
    .select({
      activas: sql<number>`count(*) filter (where ${reservas.estado} = 'activa')::int`,
      automaticos: sql<number>`count(*) filter (where ${reservas.checkoutAutomatico})::int`,
      ultimaCorrida: ultimoBarrido,
    })
    .from(reservas);

  const [{ pendientes }] = await tx
    .select({ pendientes: sql<number>`count(*)::int` })
    .from(reservas)
    .where(pendientesDeBarrido(corte));

  return {
    success: true,
    sistema_checkout: {
      estado: "✅ Automático (Cron de Vercel)",
      modo: "Cron diario, más ejecución manual del dueño",
      schedule: SCHEDULE_CRON,
      hora_corte_local: `${String(horaCheckout).padStart(2, "0")}:00`,
      // El corte que se aplicaría si el barrido corriera ahora. Sirve para
      // entender checkouts_pendientes_hoy sin tener que hacer la cuenta.
      corte_vigente: fechaHoraLocal(corte, zonaHoraria),
      timezone: zonaHoraria,
      ultima_corrida: totales.ultimaCorrida
        ? fechaHoraLocal(new Date(totales.ultimaCorrida), zonaHoraria)
        : null,
      tope_por_corrida: TOPE_POR_CORRIDA,
    },
    estadisticas: {
      reservas_activas: totales.activas,
      checkouts_pendientes_hoy: pendientes,
      total_checkouts_automaticos: totales.automaticos,
    },
    instrucciones: {
      ejecutar_manualmente: "POST /api/checkout-automatico",
      ver_proximos: "GET /api/checkout-automatico/proximos",
      ver_historial: "GET /api/checkout-automatico/historial",
    },
  };
});

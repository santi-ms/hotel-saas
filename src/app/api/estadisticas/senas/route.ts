import { ne, sql } from "drizzle-orm";
import { reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";

/*
 * Contadores y montos por estado de seña, sobre todo el histórico no cancelado.
 *
 * LA CLASIFICACIÓN ES POR SUBCADENA Y EL ORDEN ES LOAD-BEARING. El original
 * (hotel.py:2880) hacía forma_pago.lower() y una cadena if/elif:
 *
 *     1º "pendiente"            → cuenta pendiente, suma la SEÑA
 *     2º "recibida"             → cuenta recibida,  suma la SEÑA
 *     3º "pagado" o "completo"  → cuenta pagado,    suma el TOTAL DE LA ESTADÍA
 *     4º cualquier otra cosa    → otros_estados, sin sumar plata
 *
 * Gana el primer match, así que las condiciones de acá replican esa
 * exclusividad con los `not like` explícitos. Normalizar el criterio o
 * reordenarlo cambiaría en silencio los números que el hotel viene mirando.
 *
 * DOS COSAS QUE HAY QUE SABER ANTES DE USAR ESTE REPORTE, y que NO se
 * "arreglan" acá porque el frontend muestra estos números tal cual:
 *
 *   - `monto_recibido` MEZCLA UNIDADES: para "Seña Recibida" suma la seña y
 *     para "Pagado Completo" suma el total de la estadía. Los dos sumandos no
 *     son comparables entre sí.
 *   - "Pendiente - Reserva Web" y el default "pendiente" de POST /reservas caen
 *     en senas_pendientes aunque muchas veces tengan seña 0, así que el
 *     contador sube sin que suba el monto.
 *
 * Lo que sí cambia: el original traía TODAS las reservas y contaba en Python.
 * Acá es una sola consulta agregada.
 */

const texto = sql`lower(${reservas.formaPago})`;

const esPendiente = sql`${texto} like '%pendiente%'`;

const esRecibida = sql`${texto} not like '%pendiente%' and ${texto} like '%recibida%'`;

const esPagadoCompleto = sql`${texto} not like '%pendiente%'
  and ${texto} not like '%recibida%'
  and (${texto} like '%pagado%' or ${texto} like '%completo%')`;

export const GET = rutaProtegida(async ({ tx }) => {
  const [fila] = await tx
    .select({
      totalReservas: sql<number>`count(*)::int`,
      senasPendientes: sql<number>`(count(*) filter (where ${esPendiente}))::int`,
      senasRecibidas: sql<number>`(count(*) filter (where ${esRecibida}))::int`,
      pagadoCompleto: sql<number>`(count(*) filter (where ${esPagadoCompleto}))::int`,
      montoPendiente: sql<number>`coalesce(sum(${reservas.sena}) filter (where ${esPendiente}), 0)::double precision`,
      montoRecibido: sql<number>`(
        coalesce(sum(${reservas.sena}) filter (where ${esRecibida}), 0)
        + coalesce(sum(${reservas.totalEstadia}) filter (where ${esPagadoCompleto}), 0)
      )::double precision`,
    })
    .from(reservas)
    // Incluye las completadas: es histórico, no ocupación de hoy.
    .where(ne(reservas.estado, "cancelada"));

  // Cada reserva cae en exactamente una rama, así que el resto es "otros".
  const otros =
    fila.totalReservas -
    fila.senasPendientes -
    fila.senasRecibidas -
    fila.pagadoCompleto;

  return {
    total_reservas: fila.totalReservas,
    senas_pendientes: fila.senasPendientes,
    senas_recibidas: fila.senasRecibidas,
    pagado_completo: fila.pagadoCompleto,
    otros_estados: otros,
    monto_pendiente: fila.montoPendiente,
    monto_recibido: fila.montoRecibido,
  };
});

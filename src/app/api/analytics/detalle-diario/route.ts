import { and, gte, lt, ne } from "drizzle-orm";
import { pedidos, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { formatearYMD } from "@/lib/fechas";
import {
  BolsaFormasPago,
  PEDIDO_COBRADO,
  leerFechaYMD,
  listaDeDias,
  rangoEntreFechas,
  type MontoPorForma,
} from "../_comun";

/*
 * GET /api/analytics/detalle-diario?fecha_inicio=YYYY-MM-DD&fecha_fin=YYYY-MM-DD
 *
 * Día por día de un rango: plata y cantidad de reservas que entran ese día,
 * habitaciones que hacen check-in, formas de pago de reservas y de pedidos, y
 * un resumen del período. El día `fecha_fin` está incluido.
 *
 * OJO CON DOS NOMBRES QUE VIENEN DEL ORIGINAL Y EL FRONTEND YA CONSUME:
 *
 *   - `resumen.total_reservas` acá es una CANTIDAD. En GET /api/resumen-dia el
 *     campo con el mismo nombre es PLATA. Misma palabra, dos significados.
 *   - `habitaciones_ocupadas` NO son las habitaciones ocupadas ese día: son las
 *     que hacen CHECK-IN ese día. Un huésped de 5 noches aparece solo el día
 *     que entra, así que en un hotel lleno de estadías largas este número da
 *     casi cero. Se mantiene el nombre porque el frontend lo usa y se agrega
 *     `habitaciones_con_checkin`, que dice la verdad. Para ocupación real está
 *     GET /api/ocupacion-estadisticas, que sí calcula solapamiento.
 *
 * CAMBIOS RESPECTO DEL ORIGINAL:
 *   - Las reservas se agrupan por día en la zona del hotel, igual que los
 *     pedidos. El original normalizaba la fecha de los pedidos (restándole 3 h
 *     de más) y la de las reservas no, así que los dos lados del mismo día se
 *     agrupaban con criterios distintos.
 *   - `habitaciones_ids` sale ordenado. En el original era un set de Python:
 *     el orden cambiaba entre requests y la UI bailaba.
 *   - El filtro de pedidos PAGADO va en la consulta, no en memoria.
 *   - Los errores internos ya no salen como 500 con el texto de la excepción
 *     pegado: solo la validación de entrada responde 400/422, el resto lo
 *     maneja manejarError() de src/lib/api.ts.
 *
 * Lo que NO cambia: la estadía completa se imputa al día del check-in, sin
 * prorratear y sin mirar si se cobró. Ver analytics/_comun.ts.
 */

type DiaReservas = {
  monto_total: number;
  cantidad: number;
  habitaciones_ocupadas: number;
  habitaciones_con_checkin: number;
  habitaciones_ids: string[];
  formas_pago: MontoPorForma[];
};

type Acumulador = {
  montoReservas: number;
  cantidadReservas: number;
  habitaciones: Set<string>;
  formasReservas: BolsaFormasPago;
  montoPedidos: number;
  cantidadPedidos: number;
  formasPedidos: BolsaFormasPago;
};

function acumuladorVacio(): Acumulador {
  return {
    montoReservas: 0,
    cantidadReservas: 0,
    habitaciones: new Set<string>(),
    formasReservas: new BolsaFormasPago(),
    montoPedidos: 0,
    cantidadPedidos: 0,
    formasPedidos: new BolsaFormasPago(),
  };
}

export const GET = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const url = new URL(req.url);
    const fechaInicio = leerFechaYMD(url, "fecha_inicio");
    const fechaFin = leerFechaYMD(url, "fecha_fin");

    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
    const { desde, hasta, dias } = rangoEntreFechas(zonaHoraria, fechaInicio, fechaFin);

    const filasReservas = await tx
      .select({
        fecha: reservas.fechaCheckin,
        monto: reservas.totalEstadia,
        formaPago: reservas.formaPago,
        habitacionId: reservas.habitacionId,
      })
      .from(reservas)
      .where(
        and(
          gte(reservas.fechaCheckin, desde),
          lt(reservas.fechaCheckin, hasta),
          ne(reservas.estado, "cancelada"),
        ),
      );

    const filasPedidos = await tx
      .select({
        fecha: pedidos.fecha,
        monto: pedidos.monto,
        formaPago: pedidos.formaPago,
      })
      .from(pedidos)
      .where(and(gte(pedidos.fecha, desde), lt(pedidos.fecha, hasta), PEDIDO_COBRADO));

    const porDia = new Map<string, Acumulador>();
    const claves = listaDeDias(zonaHoraria, fechaInicio, dias);
    for (const clave of claves) porDia.set(clave, acumuladorVacio());

    for (const r of filasReservas) {
      const acc = porDia.get(formatearYMD(r.fecha, zonaHoraria));
      if (!acc) continue;
      acc.montoReservas += r.monto;
      acc.cantidadReservas += 1;
      acc.habitaciones.add(r.habitacionId);
      acc.formasReservas.sumar(r.formaPago, r.monto);
    }

    for (const p of filasPedidos) {
      const acc = porDia.get(formatearYMD(p.fecha, zonaHoraria));
      if (!acc) continue;
      acc.montoPedidos += p.monto;
      acc.cantidadPedidos += 1;
      acc.formasPedidos.sumar(p.formaPago, p.monto);
    }

    let totalReservas = 0;
    let totalPedidos = 0;
    let ingresosReservas = 0;
    let ingresosPedidos = 0;

    const listaDias = claves.map((fecha) => {
      const acc = porDia.get(fecha)!;

      totalReservas += acc.cantidadReservas;
      totalPedidos += acc.cantidadPedidos;
      ingresosReservas += acc.montoReservas;
      ingresosPedidos += acc.montoPedidos;

      const habitacionesIds = [...acc.habitaciones].sort();

      const bloqueReservas: DiaReservas = {
        monto_total: acc.montoReservas,
        cantidad: acc.cantidadReservas,
        habitaciones_ocupadas: habitacionesIds.length,
        habitaciones_con_checkin: habitacionesIds.length,
        habitaciones_ids: habitacionesIds,
        formas_pago: acc.formasReservas.lista(),
      };

      return {
        fecha,
        reservas: bloqueReservas,
        pedidos: {
          monto_total: acc.montoPedidos,
          cantidad: acc.cantidadPedidos,
          formas_pago: acc.formasPedidos.lista(),
        },
        total_dia: acc.montoReservas + acc.montoPedidos,
      };
    });

    return {
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
      dias: listaDias,
      resumen: {
        // CANTIDADES, no plata. Ver la advertencia de arriba.
        total_reservas: totalReservas,
        total_pedidos: totalPedidos,
        total_ingresos_reservas: ingresosReservas,
        total_ingresos_pedidos: ingresosPedidos,
        total_ingresos: ingresosReservas + ingresosPedidos,
      },
    };
  },
  { soloDueño: true },
);

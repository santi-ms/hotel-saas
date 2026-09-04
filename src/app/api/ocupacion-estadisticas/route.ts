import { and, asc, gt, lt, ne } from "drizzle-orm";
import { habitaciones, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  diasCompletos,
  leerFechaYMD,
  mayor,
  menor,
  rangoEntreFechas,
  redondear2,
} from "../analytics/_comun";

/*
 * GET /api/ocupacion-estadisticas?fecha_inicio=YYYY-MM-DD&fecha_fin=YYYY-MM-DD
 *
 * Ocupación e ingresos POR HABITACIÓN para un rango arbitrario. Es el único
 * endpoint del dominio que REPARTE la plata de una reserva entre las noches del
 * período en vez de imputarla entera al día del check-in.
 *
 * OJO CON LA RUTA: es /ocupacion-estadisticas de primer nivel, no cuelga de
 * /analytics. Así le pega el frontend.
 *
 * QUÉ SUMA `ingresos`: reservas.total_estadia (el precio COMPLETO de la
 * estadía, NO la seña, cobrado o no) dividido por las noches totales de la
 * reserva y multiplicado por las noches que caen dentro del rango. Es el
 * criterio del original y no se toca.
 *
 * CORRECCIONES RESPECTO DEL ORIGINAL:
 *   - El día `fecha_fin` ahora ESTÁ INCLUIDO. El original armaba el fin como la
 *     medianoche de ese día, así que el dueño pedía "del 1 al 30" y el 30 no
 *     entraba; `dias` se corrigió en consecuencia (antes salía uno menos, y de
 *     eso dependen todos los porcentajes).
 *   - Los check-in/checkout no se corren 3 h: el original los pasaba por
 *     normalizar_fecha_argentina(), que interpretaba como UTC un timestamp que
 *     en realidad era hora local, y eso podía mover en 1 los días prorrateados
 *     de las reservas del borde del rango. Acá las columnas son timestamptz.
 *   - Un error interno ya no sale como 400 con el texto de la excepción pegado:
 *     solo la validación de entrada responde 400/422.
 *
 * SOBRE LAS DOS TASAS DE `resumen` — no son la misma cosa:
 *   - `tasa_ocupacion` es la del original: % de habitaciones que tuvieron AL
 *     MENOS UNA reserva tocando el rango. Con una sola noche vendida en cada
 *     habitación da 100%. Se mantiene tal cual porque el frontend la muestra.
 *   - `tasa_ocupacion_ponderada` es la de verdad: noches ocupadas sobre noches
 *     disponibles, la misma fórmula que ya se calcula por habitación. Es un
 *     campo AGREGADO; migrar la pantalla a este número es una tanda coordinada
 *     con el frontend, no un cambio suelto acá.
 */

type Acumulador = {
  numero: number;
  tipo: string;
  capacidad: number;
  precio: number | null;
  diasOcupados: number;
  totalReservas: number;
  ingresos: number;
};

type HabitacionSalida = {
  numero: number;
  capacidad: number;
  precio: number | null;
  dias_ocupados: number;
  dias_disponibles: number;
  tasa_ocupacion: number;
  total_reservas: number;
  ingresos: number;
};

export const GET = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const url = new URL(req.url);
    const fechaInicio = leerFechaYMD(url, "fecha_inicio");
    const fechaFin = leerFechaYMD(url, "fecha_fin");

    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
    const { desde, hasta, dias } = rangoEntreFechas(zonaHoraria, fechaInicio, fechaFin);

    const filas = await tx
      .select()
      .from(habitaciones)
      .orderBy(asc(habitaciones.numero));

    // Solapamiento estricto contra el rango: la reserva entra antes de que el
    // período termine y sale después de que empiece.
    const reservasRango = await tx
      .select({
        habitacionId: reservas.habitacionId,
        checkin: reservas.fechaCheckin,
        checkout: reservas.fechaCheckout,
        totalEstadia: reservas.totalEstadia,
      })
      .from(reservas)
      .where(
        and(
          lt(reservas.fechaCheckin, hasta),
          gt(reservas.fechaCheckout, desde),
          ne(reservas.estado, "cancelada"),
        ),
      );

    // Se inicializa una entrada por CADA habitación, tenga reservas o no: las
    // vacías tienen que salir igual, en cero.
    const porHabitacion = new Map<string, Acumulador>();
    for (const h of filas) {
      porHabitacion.set(h.id, {
        numero: h.numero,
        tipo: h.tipo,
        capacidad: h.capacidad,
        precio: h.precio,
        diasOcupados: 0,
        totalReservas: 0,
        ingresos: 0,
      });
    }

    const ocupadas = new Set<string>();

    for (const r of reservasRango) {
      // Cuenta para la ocupación general aunque después aporte 0 noches: es lo
      // que hace `tasa_ocupacion` del resumen, que mide "habitaciones tocadas".
      ocupadas.add(r.habitacionId);

      const acc = porHabitacion.get(r.habitacionId);
      if (!acc) continue;

      const inicioEfectivo = mayor(r.checkin, desde);
      const finEfectivo = menor(r.checkout, hasta);
      const diasReserva = diasCompletos(inicioEfectivo, finEfectivo);

      // Un solapamiento de menos de 24 h aporta 0 noches y 0 plata, pero ya
      // sumó a `habitaciones_ocupadas`. Es el comportamiento del original.
      if (diasReserva <= 0) continue;

      acc.diasOcupados += diasReserva;
      // No es "reservas de la habitación": es "reservas que aportaron al menos
      // una noche completa a esta habitación dentro del rango".
      acc.totalReservas += 1;

      const nochesTotales = diasCompletos(r.checkin, r.checkout);
      if (nochesTotales > 0) {
        acc.ingresos += (r.totalEstadia / nochesTotales) * diasReserva;
      }
    }

    const porTipo: Record<
      string,
      { total_habitaciones: number; capacidad_total: number; habitaciones: HabitacionSalida[] }
    > = {};

    let diasOcupadosTotales = 0;

    // Se recorre `filas` (ordenadas por número) y no el Map, para que el orden
    // de salida sea estable entre requests.
    for (const h of filas) {
      const acc = porHabitacion.get(h.id)!;
      diasOcupadosTotales += acc.diasOcupados;

      const grupo = (porTipo[acc.tipo] ??= {
        total_habitaciones: 0,
        capacidad_total: 0,
        habitaciones: [],
      });

      grupo.total_habitaciones += 1;
      grupo.capacidad_total += acc.capacidad;
      grupo.habitaciones.push({
        numero: acc.numero,
        capacidad: acc.capacidad,
        precio: acc.precio,
        dias_ocupados: acc.diasOcupados,
        // El mismo número para todas: son los días del rango, no descuenta nada.
        dias_disponibles: dias,
        tasa_ocupacion: dias > 0 ? redondear2((acc.diasOcupados / dias) * 100) : 0,
        total_reservas: acc.totalReservas,
        ingresos: redondear2(acc.ingresos),
      });
    }

    const totalHabitaciones = filas.length;
    const nochesDisponibles = totalHabitaciones * dias;

    return {
      periodo: { inicio: fechaInicio, fin: fechaFin, dias },
      resumen: {
        total_habitaciones: totalHabitaciones,
        habitaciones_ocupadas: ocupadas.size,
        habitaciones_libres: totalHabitaciones - ocupadas.size,
        tasa_ocupacion:
          totalHabitaciones > 0
            ? redondear2((ocupadas.size / totalHabitaciones) * 100)
            : 0,
        tasa_ocupacion_ponderada:
          nochesDisponibles > 0
            ? redondear2((diasOcupadosTotales / nochesDisponibles) * 100)
            : 0,
      },
      por_tipo: porTipo,
      reservas_activas: reservasRango.length,
    };
  },
  { soloDueño: true },
);

import { and, eq, lt, gt, ne, sql } from "drizzle-orm";
import type { TenantDb } from "@/db";
import { habitaciones, reservas, type Habitacion } from "@/db/schema";

/*
 * Precio dinámico por ocupación.
 *
 * Portado de calcular_precio_dinamico() en hotel.py:838. La fórmula es
 * idéntica; lo que cambia es cuántas veces se consulta la base.
 *
 * El original llamaba a esta función adentro del loop de habitaciones, y cada
 * llamada volvía a traer TODAS las habitaciones y TODAS las reservas del hotel.
 * Con 20 habitaciones eran 40 consultas para responder una búsqueda. Contra
 * Postgres local en Railway se notaba poco; en serverless contra Neon, con
 * latencia de red en cada viaje, se nota mucho.
 *
 * Acá la ocupación se calcula UNA vez para el rango de fechas y después se
 * aplica a cada habitación. Mismo número, dos consultas en total.
 */

/**
 * Tasa de disponibilidad del hotel entero para un rango: 1 = todo libre,
 * 0 = todo ocupado.
 *
 * Ojo: es sobre TODAS las habitaciones, no solo las del tipo buscado. Es
 * intencional y viene del original — la idea es que el precio suba cuando el
 * hotel está lleno en general, no cuando se llena una categoría.
 */
export async function calcularTasaDisponibilidad(
  tx: TenantDb,
  checkin: Date,
  checkout: Date,
): Promise<number> {
  const [{ total }] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(habitaciones);

  if (total === 0) return 1;

  // Habitaciones distintas con al menos una reserva que se solape.
  // El solapamiento es checkin < checkout_pedido AND checkout > checkin_pedido:
  // dos intervalos se cruzan si cada uno empieza antes de que el otro termine.
  const [{ ocupadas }] = await tx
    .select({
      ocupadas: sql<number>`count(distinct ${reservas.habitacionId})::int`,
    })
    .from(reservas)
    .where(
      and(
        lt(reservas.fechaCheckin, checkout),
        gt(reservas.fechaCheckout, checkin),
        ne(reservas.estado, "cancelada"),
      ),
    );

  const disponibles = total - ocupadas;
  return Math.max(0, Math.min(1, disponibles / total));
}

/**
 * Precio de una habitación dada la tasa de disponibilidad del hotel.
 *
 * Sin rango configurado (precioMinimo/precioMaximo), devuelve el precio fijo.
 * Con rango: menos disponibilidad ⇒ precio más cerca del máximo.
 *
 *     precio = min + (max - min) × (1 - disponibilidad)
 */
export function calcularPrecioDinamico(
  habitacion: Pick<Habitacion, "precio" | "precioMinimo" | "precioMaximo">,
  tasaDisponibilidad: number,
): number {
  const { precio, precioMinimo, precioMaximo } = habitacion;

  // El original usaba `if not habitacion.precio_minimo`, que en Python también
  // es verdadero cuando el valor es 0. Se mantiene ese comportamiento: un
  // mínimo de 0 significa "sin rango configurado", no "gratis".
  if (!precioMinimo || !precioMaximo) {
    return precio ?? 0;
  }

  const dinamico =
    precioMinimo + (precioMaximo - precioMinimo) * (1 - tasaDisponibilidad);

  // Redondeado a entero para que el vuelto en efectivo sea manejable.
  return Math.round(dinamico);
}

/**
 * Precio de una habitación puntual. Conveniencia para cuando se necesita una
 * sola: si vas a calcular varias, usá calcularTasaDisponibilidad una vez y
 * después calcularPrecioDinamico por habitación.
 */
export async function precioDeHabitacion(
  tx: TenantDb,
  habitacionId: string,
  checkin: Date,
  checkout: Date,
): Promise<number> {
  const [habitacion] = await tx
    .select()
    .from(habitaciones)
    .where(eq(habitaciones.id, habitacionId))
    .limit(1);

  if (!habitacion) return 0;

  const tasa = await calcularTasaDisponibilidad(tx, checkin, checkout);
  return calcularPrecioDinamico(habitacion, tasa);
}

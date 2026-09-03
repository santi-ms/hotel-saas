import { and, gte, eq, lt, gt, ne } from "drizzle-orm";
import type { TenantDb } from "@/db";
import { habitaciones, reservas } from "@/db/schema";
import { calcularPrecioDinamico, calcularTasaDisponibilidad } from "./precios";

/*
 * Búsqueda de disponibilidad.
 *
 * Portado de verificar_disponibilidad() en hotel.py:2677.
 *
 * El original recorría las habitaciones y por cada una lanzaba un SELECT de
 * reservas solapadas, más el cálculo de precio que a su vez hacía dos consultas
 * más. Acá se traen las habitaciones y el conjunto de ocupadas en una pasada.
 *
 * También se eliminaron los ~15 print() de debug que el original dejaba en cada
 * request: en Vercel cada uno es una línea de log facturable y ninguno aporta
 * nada en producción.
 */

export type HabitacionDisponible = {
  id: string;
  numero: number;
  tipo: string;
  capacidad: number;
  precio: number;
  precioFijo: number | null;
  precioMinimo: number | null;
  precioMaximo: number | null;
  descripcion: string | null;
};

export type ResultadoDisponibilidad = {
  disponibles: HabitacionDisponible[];
  porTipo: Record<string, HabitacionDisponible[]>;
  total: number;
};

export async function buscarDisponibilidad(
  tx: TenantDb,
  opciones: {
    checkin: Date;
    checkout: Date;
    huespedes: number;
    tipoPreferido?: string | null;
  },
): Promise<ResultadoDisponibilidad> {
  const { checkin, checkout, huespedes, tipoPreferido } = opciones;

  // Filtro de capacidad en la base, no en memoria. El original traía todas las
  // habitaciones y filtraba en Python — y como `capacidad` era nullable, un
  // NULL rompía la comparación.
  const candidatas = await tx
    .select()
    .from(habitaciones)
    .where(
      tipoPreferido
        ? and(
            gte(habitaciones.capacidad, huespedes),
            eq(habitaciones.tipo, tipoPreferido),
          )
        : gte(habitaciones.capacidad, huespedes),
    );

  if (candidatas.length === 0) {
    return { disponibles: [], porTipo: {}, total: 0 };
  }

  // Todas las habitaciones ocupadas en el rango, de una sola consulta.
  const solapadas = await tx
    .select({ habitacionId: reservas.habitacionId })
    .from(reservas)
    .where(
      and(
        lt(reservas.fechaCheckin, checkout),
        gt(reservas.fechaCheckout, checkin),
        ne(reservas.estado, "cancelada"),
      ),
    );

  const ocupadas = new Set(solapadas.map((r) => r.habitacionId));
  const tasa = await calcularTasaDisponibilidad(tx, checkin, checkout);

  const disponibles: HabitacionDisponible[] = candidatas
    .filter((h) => !ocupadas.has(h.id))
    .map((h) => ({
      id: h.id,
      numero: h.numero,
      tipo: h.tipo,
      capacidad: h.capacidad,
      precio: calcularPrecioDinamico(h, tasa),
      precioFijo: h.precio,
      precioMinimo: h.precioMinimo,
      precioMaximo: h.precioMaximo,
      descripcion: h.descripcion,
    }))
    .sort((a, b) => a.numero - b.numero);

  const porTipo: Record<string, HabitacionDisponible[]> = {};
  for (const h of disponibles) {
    (porTipo[h.tipo] ??= []).push(h);
  }

  return { disponibles, porTipo, total: disponibles.length };
}

/**
 * ¿Está libre esta habitación en este rango?
 *
 * `excluirReservaId` sirve al editar una reserva: sin eso, la reserva que estás
 * modificando se solapa consigo misma y el sistema te dice que está ocupada.
 */
export async function habitacionEstaLibre(
  tx: TenantDb,
  habitacionId: string,
  checkin: Date,
  checkout: Date,
  excluirReservaId?: string,
): Promise<boolean> {
  const condiciones = [
    eq(reservas.habitacionId, habitacionId),
    lt(reservas.fechaCheckin, checkout),
    gt(reservas.fechaCheckout, checkin),
    ne(reservas.estado, "cancelada"),
  ];

  if (excluirReservaId) {
    condiciones.push(ne(reservas.id, excluirReservaId));
  }

  const solapadas = await tx
    .select({ id: reservas.id })
    .from(reservas)
    .where(and(...condiciones))
    .limit(1);

  return solapadas.length === 0;
}

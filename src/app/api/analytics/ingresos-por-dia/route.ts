import { and, gte, lt, ne } from "drizzle-orm";
import { z } from "zod";
import { pedidos, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { formatearYMD, rangoUltimosDias } from "@/lib/fechas";
import { PEDIDO_COBRADO, listaDeDias } from "../_comun";

/*
 * GET /api/analytics/ingresos-por-dia?dias=30 — serie para el gráfico.
 *
 * Devuelve un ARRAY plano (sin envoltorio) en orden cronológico, con un punto
 * por día y los días sin movimiento en cero. Es la forma que el frontend ya
 * consume.
 *
 * TRES COSAS QUE CAMBIAN RESPECTO DEL ORIGINAL, las tres a propósito:
 *
 *   - VENTANA. El original arrancaba en "la hora actual de hace N días", así
 *     que el primer punto era medio día y se dibujaba como un día entero:
 *     siempre subestimado. Acá rangoUltimosDias() da [medianoche de hace N-1
 *     días, medianoche de mañana) en la zona del hotel, o sea N días completos.
 *   - CANTIDAD DE PUNTOS. El original devolvía dias+1 (`while fecha <= fin`):
 *     pedir 30 daba 31 barras. Acá devuelve exactamente `dias`.
 *   - PEDIDOS. Solo los PAGADO. El original sumaba también PENDIENTE y
 *     CANCELADO, y por eso este gráfico nunca cerraba contra el de
 *     /analytics/detalle-diario, que sí filtraba.
 *
 * Lo que NO cambia: la estadía completa se imputa al día del check-in, sin
 * prorratear entre noches y sin mirar si se cobró. Ver analytics/_comun.ts.
 */

// El original tenía `dias: int = Query(30)` sin validar: dias=100000 armaba
// 100001 objetos en memoria y en la respuesta, y un negativo devolvía [].
const Consulta = z.object({
  dias: z.coerce.number().int().min(1).max(365).default(30),
});

type Punto = { fecha: string; reservas: number; pedidos: number; total: number };

export const GET = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const params = new URL(req.url).searchParams;
    const { dias } = Consulta.parse({ dias: params.get("dias") ?? undefined });

    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
    const { desde, hasta } = rangoUltimosDias(zonaHoraria, dias);

    const filasReservas = await tx
      .select({
        fecha: reservas.fechaCheckin,
        monto: reservas.totalEstadia,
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
      .select({ fecha: pedidos.fecha, monto: pedidos.monto })
      .from(pedidos)
      .where(and(gte(pedidos.fecha, desde), lt(pedidos.fecha, hasta), PEDIDO_COBRADO));

    // El acumulador se arma con todos los días del rango ya creados, así que un
    // día sin movimiento sale en cero en vez de faltar.
    const porDia = new Map<string, Punto>();
    for (const fecha of listaDeDias(zonaHoraria, formatearYMD(desde, zonaHoraria), dias)) {
      porDia.set(fecha, { fecha, reservas: 0, pedidos: 0, total: 0 });
    }

    // El agrupado usa la zona del hotel. El original hacía strftime sobre la
    // fecha cruda de la base (naive, reloj de pared) y para los pedidos encima
    // le restaba 3 h de más, así que los de 00:00-02:59 caían en el día
    // anterior. Con timestamptz eso ya no hace falta y no se replica.
    for (const r of filasReservas) {
      const punto = porDia.get(formatearYMD(r.fecha, zonaHoraria));
      if (!punto) continue;
      punto.reservas += r.monto;
      punto.total += r.monto;
    }

    for (const p of filasPedidos) {
      const punto = porDia.get(formatearYMD(p.fecha, zonaHoraria));
      if (!punto) continue;
      punto.pedidos += p.monto;
      punto.total += p.monto;
    }

    return [...porDia.values()];
  },
  { soloDueño: true },
);

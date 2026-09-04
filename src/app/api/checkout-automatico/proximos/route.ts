import { and, asc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { clientes, habitaciones, reservas } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { formatearYMD, instanteLocal, parsearYMD, rangoDelDia } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";
import { diasHastaLocal } from "../_lib";

/*
 * GET /api/checkout-automatico/proximos?dias=3 — qué habitaciones se liberan.
 *
 * Lo mira recepción para saber qué se desocupa. Solo lectura.
 *
 * LA VENTANA SON dias+1 DÍAS Y ESO NO ES UN ERROR DE ACÁ. El original tomaba
 * desde la medianoche de hoy hasta el final del día hoy+dias, los dos extremos
 * inclusive: con el default 3 devuelve HOY más los tres siguientes, o sea
 * cuatro días. Se replica tal cual porque es lo que la pantalla viene
 * mostrando, y se agregan `desde` y `hasta` a la respuesta para que el rango
 * quede explícito en vez de haber que deducirlo.
 *
 * QUÉ SÍ CAMBIA
 *   - Filtra estado = "activa". El original excluía solo las canceladas, así
 *     que una reserva ya cerrada seguía figurando como "próxima a liberarse".
 *   - Se cayó el filtro por los sentinelas de forma_pago: una reserva futura
 *     con forma_pago = "Cancelado" desaparecía del listado aunque estuviera
 *     activa, y una con forma_pago NULL también (semántica del NOT IN).
 *   - Orden con desempate por número de habitación. El original ordenaba solo
 *     por la fecha ya formateada, así que dos salidas del mismo día se
 *     alternaban entre recargas.
 *   - Un solo JOIN en vez de dos consultas por reserva.
 */

// El original era `dias: int = Query(3)` sin validar: un negativo devolvía
// lista vacía y un número enorme barría toda la agenda futura.
const Consulta = z.object({
  dias: z.coerce.number().int().min(0).max(90).default(3),
});

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const params = new URL(req.url).searchParams;
  const { dias } = Consulta.parse({ dias: params.get("dias") ?? undefined });

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);

  const hoy = rangoDelDia(zonaHoraria);
  const { año, mes, dia } = parsearYMD(hoy.fecha);
  // Comienzo del día siguiente al último: equivale al 23:59:59.999999 del
  // original pero sin dejar afuera la última fracción de segundo.
  const hasta = instanteLocal(zonaHoraria, año, mes, dia + dias + 1);

  const filas = await tx
    .select({
      id: reservas.id,
      fechaCheckout: reservas.fechaCheckout,
      sena: reservas.sena,
      totalEstadia: reservas.totalEstadia,
      formaPago: reservas.formaPago,
      nombreHuesped: reservas.nombreHuesped,
      habitacionNumero: habitaciones.numero,
      habitacionTipo: habitaciones.tipo,
      clienteNombre: clientes.nombre,
    })
    .from(reservas)
    .leftJoin(habitaciones, eq(habitaciones.id, reservas.habitacionId))
    .leftJoin(clientes, eq(clientes.id, reservas.clienteId))
    .where(
      and(
        gte(reservas.fechaCheckout, hoy.desde),
        lt(reservas.fechaCheckout, hasta),
        eq(reservas.estado, "activa"),
      ),
    )
    .orderBy(asc(reservas.fechaCheckout), asc(habitaciones.numero));

  const listado = filas.map((f) => {
    const diasRestantes = diasHastaLocal(f.fechaCheckout, zonaHoraria);

    return {
      reserva_id: f.id,
      fecha_checkout: formatearYMD(f.fechaCheckout, zonaHoraria),
      dias_restantes: diasRestantes,
      habitacion_numero: f.habitacionNumero ?? "N/A",
      habitacion_tipo: f.habitacionTipo ?? "N/A",
      cliente_nombre: f.clienteNombre ?? f.nombreHuesped,
      // El total de la estadía, no la seña. Acá el original sí usaba el total.
      precio_total: f.totalEstadia,
      // Clave con Ñ igual que en el resto del sistema (ver reservas/_lib): la
      // columna se llama `sena` pero el frontend lee "seña".
      seña: f.sena,
      forma_pago: f.formaPago,
      es_hoy: diasRestantes === 0,
      // Urgente incluye a las de hoy: es <= 1, no == 1.
      es_urgente: diasRestantes <= 1,
    };
  });

  return {
    success: true,
    total_proximos_checkouts: listado.length,
    checkouts_hoy: listado.filter((r) => r.es_hoy).length,
    checkouts_mañana: listado.filter((r) => r.dias_restantes === 1).length,
    periodo: `Próximos ${dias} días`,
    // Agregados: el `periodo` de arriba dice 3 y la ventana cubre 4 días
    // (hoy incluido). Con esto el frontend puede mostrar el rango real.
    desde: hoy.fecha,
    hasta: formatearYMD(new Date(hasta.getTime() - 1), zonaHoraria),
    proximos_checkouts: listado,
  };
});

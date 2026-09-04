import { z } from "zod";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import { partesEn } from "@/lib/fechas";
import { resumenMensual } from "../_comun";

/*
 * GET /api/analytics/reporte-mensual?mes=N&anio=YYYY
 *
 * ENDPOINT NUEVO: en el backend original NO EXISTÍA. El frontend lo venía
 * llamando desde el botón "Exportar" del dashboard y recibía un 404, así que el
 * botón estaba muerto desde siempre. Devuelve exactamente los mismos campos que
 * GET /analytics/dashboard —misma función, resumenMensual()— pero para el mes
 * que se pida en vez del mes en curso.
 *
 * El frontend manda el parámetro literalmente como `año`, con eñe. Se aceptan
 * las tres grafías para no depender de cómo lo codifique el cliente. Ausente o
 * vacío se toma como "el mes en curso", así que llamarlo pelado devuelve lo
 * mismo que el dashboard; un valor presente pero fuera de rango (mes=13,
 * anio=1800) es 422 y no un silencioso "te di otro mes".
 */

const Consulta = z.object({
  mes: z.coerce.number().int().min(1).max(12),
  anio: z.coerce.number().int().min(2000).max(2100),
});

/** Primer valor no vacío entre varios nombres del mismo parámetro. */
function primerValor(params: URLSearchParams, ...nombres: string[]): string | undefined {
  for (const nombre of nombres) {
    const valor = params.get(nombre)?.trim();
    if (valor) return valor;
  }
  return undefined;
}

export const GET = rutaProtegida(
  async ({ req, sesion, tx }) => {
    const params = new URL(req.url).searchParams;
    const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
    const hoy = partesEn(new Date(), zonaHoraria);

    // "ano" cubre el caso de un cliente que mande la eñe mal codificada; sin
    // eso el reporte se le iría en silencio al mes actual.
    const consulta = Consulta.parse({
      mes: primerValor(params, "mes") ?? hoy.mes,
      anio: primerValor(params, "anio", "año", "ano") ?? hoy.año,
    });

    return resumenMensual(tx, zonaHoraria, consulta.anio, consulta.mes);
  },
  { soloDueño: true },
);

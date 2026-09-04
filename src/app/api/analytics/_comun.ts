import { and, eq, gt, gte, lt, ne, sql } from "drizzle-orm";
import type { TenantDb } from "@/db";
import { gastos, habitaciones, pedidos, reservas } from "@/db/schema";
import { ErrorApi } from "@/lib/api";
import {
  formatearYMD,
  instanteLocal,
  parsearYMD,
  partesEn,
  rangoDelDia,
  rangoDelMes,
} from "@/lib/fechas";

/*
 * Piezas compartidas del dominio analytics.
 *
 * ACÁ SE CUENTA LA PLATA. Tres criterios valen para todo el dominio y hay que
 * conocerlos antes de tocar un número:
 *
 * 1. DEVENGADO AL CHECK-IN, NO COBRADO. Todos los ingresos de reservas suman
 *    `reservas.total_estadia` COMPLETO imputado al día del check-in, aunque solo
 *    se haya cobrado la seña y aunque la reserva se pague el mes que viene. Es
 *    exactamente lo que hacía el sistema original y NO se cambia: para medir
 *    caja real haría falta una tabla de pagos que hoy no existe, y cualquier
 *    ajuste movería todos los números históricos del dueño de un día para otro.
 *    La única excepción es /ocupacion-estadisticas, que prorratea entre noches
 *    porque el original lo hacía así (y ahí también suma el total, no la seña).
 *
 * 2. PEDIDOS: SOLO LOS PAGADOS. El original sumaba los pedidos PENDIENTE y
 *    CANCELADO como si fueran plata cobrada en cuatro de los seis endpoints, y
 *    solo /analytics/detalle-diario filtraba PAGADO — por eso dos pantallas del
 *    mismo día nunca cerraban entre sí. Acá el criterio es uno solo y es
 *    PAGADO. CONSECUENCIA A AVISARLE AL DUEÑO: los ingresos por pedidos bajan
 *    respecto del sistema viejo; no es plata perdida, es plata que nunca entró.
 *
 * 3. LAS VENTANAS VAN ALINEADAS A MEDIANOCHE de la zona horaria del hotel
 *    (`hoteles.zona_horaria`), con los helpers de src/lib/fechas.ts. El
 *    original cortaba en la hora actual y tenía America/Argentina/Buenos_Aires
 *    fijo, más un normalizar_fecha_argentina() que le restaba 3 h de más porque
 *    las columnas eran naive. Acá las columnas son timestamptz: ese ajuste NO
 *    se replica. Algunos totales históricos se corren un día respecto del viejo.
 */

const MS_DIA = 86_400_000;

/** Tope de días de un rango pedido. El original no tenía ninguno. */
export const MAX_DIAS_RANGO = 366;

/** Único criterio de "plata que entró" para pedidos en todo el dominio. */
export const PEDIDO_COBRADO = eq(pedidos.estado, "PAGADO");

const FORMATO_YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

export function redondear2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Días COMPLETOS entre dos instantes, truncando: reproduce el `.days` de un
 * timedelta de Python, que es lo que usaba el original para prorratear. Un
 * solapamiento de menos de 24 h da 0.
 */
export function diasCompletos(desde: Date, hasta: Date): number {
  const ms = hasta.getTime() - desde.getTime();
  return ms <= 0 ? 0 : Math.floor(ms / MS_DIA);
}

/**
 * Días calendario entre dos medianoches locales. Se redondea en vez de truncar
 * porque con horario de verano un día puede durar 23 o 25 horas (Argentina no
 * tiene, pero Chile y Brasil sí y la zona sale de la config del hotel).
 */
export function diasCalendario(desde: Date, hasta: Date): number {
  return Math.max(0, Math.round((hasta.getTime() - desde.getTime()) / MS_DIA));
}

export function menor(a: Date, b: Date): Date {
  return a < b ? a : b;
}

export function mayor(a: Date, b: Date): Date {
  return a > b ? a : b;
}

/**
 * ¿(año, mes, día) es un día que existe en el calendario?
 *
 * Hace falta porque instanteLocal() DESBORDA EN SILENCIO: pedir "2026-02-31"
 * no falla, devuelve el 3 de marzo, y el reporte sale con cara de correcto pero
 * con la plata de otro día. El strptime del original rechazaba esa fecha y acá
 * también tiene que rechazarse.
 */
function esFechaReal(año: number, mes: number, dia: number): boolean {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;

  const d = new Date(Date.UTC(año, mes - 1, dia));
  return (
    d.getUTCFullYear() === año &&
    d.getUTCMonth() === mes - 1 &&
    d.getUTCDate() === dia
  );
}

/**
 * Query param de fecha obligatorio en formato YYYY-MM-DD.
 *
 * Se distinguen los dos errores como en el original: 422 si el parámetro no
 * está (era `Query(...)` de FastAPI) y 400 si está pero no parsea. Lo que NO se
 * replica es el `except:` pelado que devolvía "Formato de fecha inválido" ante
 * cualquier problema interno; acá solo la validación de entrada da 400.
 */
export function leerFechaYMD(url: URL, nombre: string): string {
  const valor = url.searchParams.get(nombre);
  if (!valor) throw new ErrorApi(`Falta el parámetro ${nombre}`, 422);

  const m = FORMATO_YMD.exec(valor);

  if (!m || !esFechaReal(Number(m[1]), Number(m[2]), Number(m[3]))) {
    throw new ErrorApi(`Formato de fecha inválido en ${nombre}`, 400);
  }

  return valor;
}

/**
 * Rango [desde, hasta) que cubre desde `inicio` hasta `fin` INCLUSIVE, en días
 * calendario de la zona del hotel.
 *
 * CORRECCIÓN RESPECTO DEL ORIGINAL: /ocupacion-estadisticas armaba `fin` como
 * la medianoche del día fecha_fin, así que ese día quedaba afuera — el dueño
 * pedía "del 1 al 30" y no veía el 30 — y encima `dias` salía uno menos.
 * /analytics/detalle-diario, en cambio, sí lo incluía (23:59:59). Acá los dos
 * usan el mismo criterio: el día fecha_fin entra, y `dias` lo cuenta.
 */
export function rangoEntreFechas(
  zonaHoraria: string,
  inicio: string,
  fin: string,
): { desde: Date; hasta: Date; dias: number } {
  // Las dos fechas ya vinieron validadas por leerFechaYMD(), así que acá
  // instanteLocal() no puede desbordar a otro mes.
  const a = rangoDelDia(zonaHoraria, inicio);
  const b = rangoDelDia(zonaHoraria, fin);

  if (b.hasta <= a.desde) {
    throw new ErrorApi(
      "fecha_fin no puede ser anterior a fecha_inicio",
      400,
    );
  }

  const dias = diasCalendario(a.desde, b.hasta);

  // El original armaba un objeto por día sin ningún tope: un rango de diez años
  // generaba miles de objetos en memoria y en la respuesta.
  if (dias > MAX_DIAS_RANGO) {
    throw new ErrorApi(
      `El rango no puede superar ${MAX_DIAS_RANGO} días`,
      400,
    );
  }

  return { desde: a.desde, hasta: b.hasta, dias };
}

/** Las N claves "YYYY-MM-DD" consecutivas que arrancan en `inicio`. */
export function listaDeDias(
  zonaHoraria: string,
  inicio: string,
  dias: number,
): string[] {
  const { año, mes, dia } = parsearYMD(inicio);
  const claves: string[] = [];

  for (let i = 0; i < dias; i++) {
    // Se avanza por día calendario, no sumando 24 h, para que un cambio de
    // horario de verano no se coma ni duplique un día.
    claves.push(formatearYMD(instanteLocal(zonaHoraria, año, mes, dia + i), zonaHoraria));
  }

  return claves;
}

/* ─────────── FORMAS DE PAGO ─────────── */

/**
 * Clave de agrupación y etiqueta visible de una forma de pago.
 *
 * CORRECCIÓN RESPECTO DEL ORIGINAL: la clave no se normalizaba, así que
 * "Efectivo", "efectivo" y " EFECTIVO " salían como tres filas distintas del
 * mismo gráfico. Acá se agrupa por trim + minúsculas.
 *
 * PERO LA ETIQUETA SE DEVUELVE TAL CUAL VINO (solo trim). Lo que se normaliza
 * es la CLAVE de agrupación, no el texto que sale en el JSON: `forma_pago` es
 * un campo que el frontend ya consume y muy posiblemente compara contra
 * literales para elegir ícono o color. Devolver "Mercado pago" donde el sistema
 * viejo devolvía "MERCADO PAGO" rompe esas comparaciones en silencio, y no es
 * lo que se buscaba arreglar. Con dos grafías de la misma forma de pago gana la
 * primera fila que se procesa; en el original esas dos grafías eran directamente
 * dos filas separadas, así que sigue siendo estrictamente mejor.
 *
 * El `|| ` en vez de `??` es deliberado: el original hacía
 * `forma_pago or 'No especificado'` y en Python la cadena vacía es falsy, así
 * que "" también tiene que caer en el fallback. Con `??` pasaría como si fuera
 * una forma de pago real.
 */
export function formaDePago(valor: string | null): {
  clave: string;
  etiqueta: string;
} {
  const texto = (valor || "").trim();
  if (!texto) return { clave: "no especificado", etiqueta: "No especificado" };

  return { clave: texto.toLowerCase(), etiqueta: texto };
}

export type MontoPorForma = { forma_pago: string; monto: number };

/** Acumulador de plata por forma de pago, con orden de salida estable. */
export class BolsaFormasPago {
  private readonly bolsa = new Map<string, { etiqueta: string; monto: number }>();

  sumar(formaPago: string | null, monto: number): void {
    const { clave, etiqueta } = formaDePago(formaPago);
    const actual = this.bolsa.get(clave);
    if (actual) actual.monto += monto;
    else this.bolsa.set(clave, { etiqueta, monto });
  }

  /** Ordenado por monto descendente. El desempate por nombre es para que la UI
   *  no baile entre requests: el original dependía del orden del diccionario. */
  lista(): MontoPorForma[] {
    return [...this.bolsa.values()]
      .map((v) => ({ forma_pago: v.etiqueta, monto: v.monto }))
      .sort((a, b) => b.monto - a.monto || a.forma_pago.localeCompare(b.forma_pago));
  }
}

/* ─────────── MES ─────────── */

/**
 * Ventana [desde, hasta) de un mes calendario, recortada al final del día de
 * HOY: un mes pasado da el mes entero, el mes en curso llega hasta el final de
 * hoy y un mes futuro da una ventana vacía (0 días, todo en cero).
 *
 * CAMBIO RESPECTO DEL ORIGINAL: aquello cerraba en la HORA actual, así que una
 * reserva cargada para hoy a las 18:00 no aparecía en el dashboard hasta las
 * 18:00. Acá el corte es a medianoche de la zona del hotel.
 *
 * La usan GET /analytics/dashboard, GET /analytics/reporte-mensual y
 * GET /analytics/formas-pago: son el mismo período y no pueden divergir.
 */
export function ventanaMes(
  zonaHoraria: string,
  anio: number,
  mes: number,
): { desde: Date; hasta: Date; dias: number } {
  const { desde, hasta: finMes } = rangoDelMes(zonaHoraria, anio, mes);
  const hasta = mayor(desde, menor(finMes, rangoDelDia(zonaHoraria).hasta));

  return { desde, hasta, dias: diasCalendario(desde, hasta) };
}

/* ─────────── RESUMEN MENSUAL ─────────── */

export type ResumenMensual = {
  periodo: string;
  anio: number;
  mes: number;
  dias: number;
  total_reservas: number;
  total_pedidos: number;
  total_gastos_count: number;
  ingresos_reservas: number;
  ingresos_pedidos: number;
  total_ingresos: number;
  total_gastos_monto: number;
  beneficio_neto: number;
  tasa_ocupacion: number;
  habitaciones_disponibles: number;
  total_habitaciones: number;
};

/** "Septiembre 2026" en la zona del hotel. El original salía en inglés porque
 *  dependía del locale del proceso (`strftime('%B %Y')` en un Docker pelado). */
export function etiquetaPeriodo(desde: Date, zonaHoraria: string): string {
  const mes = new Intl.DateTimeFormat("es-AR", {
    month: "long",
    timeZone: zonaHoraria,
  }).format(desde);

  const { año } = partesEn(desde, zonaHoraria);
  return `${mes.charAt(0).toUpperCase()}${mes.slice(1)} ${año}`;
}

/**
 * Las tarjetas del dashboard para un mes calendario.
 *
 * La comparten GET /analytics/dashboard (mes en curso) y
 * GET /analytics/reporte-mensual (cualquier mes), que devuelven exactamente los
 * mismos campos.
 *
 * VENTANA: la de ventanaMes(), o sea [día 1 del mes, fin del día de hoy)
 * recortada al mes.
 */
export async function resumenMensual(
  tx: TenantDb,
  zonaHoraria: string,
  anio: number,
  mes: number,
): Promise<ResumenMensual> {
  const { desde, hasta, dias } = ventanaMes(zonaHoraria, anio, mes);

  const [agReservas] = await tx
    .select({
      cantidad: sql<number>`count(*)::int`,
      monto: sql<number>`coalesce(sum(${reservas.totalEstadia}), 0)::double precision`,
    })
    .from(reservas)
    // La estadía ENTERA se imputa al mes del check-in, sin prorratear entre
    // meses: una reserva que entra el 28/09 por 10 noches suma todo a
    // septiembre. Es el criterio del original y se mantiene a propósito.
    .where(
      and(
        gte(reservas.fechaCheckin, desde),
        lt(reservas.fechaCheckin, hasta),
        ne(reservas.estado, "cancelada"),
      ),
    );

  const [agPedidos] = await tx
    .select({
      cantidad: sql<number>`count(*)::int`,
      monto: sql<number>`coalesce(sum(${pedidos.monto}), 0)::double precision`,
    })
    .from(pedidos)
    .where(and(gte(pedidos.fecha, desde), lt(pedidos.fecha, hasta), PEDIDO_COBRADO));

  const [agGastos] = await tx
    .select({
      cantidad: sql<number>`count(*)::int`,
      monto: sql<number>`coalesce(sum(${gastos.monto}), 0)::double precision`,
    })
    .from(gastos)
    .where(and(gte(gastos.fecha, desde), lt(gastos.fecha, hasta)));

  const [{ totalHabitaciones }] = await tx
    .select({ totalHabitaciones: sql<number>`count(*)::int` })
    .from(habitaciones);

  /*
   * TASA DE OCUPACIÓN — CORRECCIÓN RESPECTO DEL ORIGINAL.
   *
   * El original sumaba las noches TOTALES de las reservas que EMPEZABAN este
   * mes (sin recortar al mes ni a hoy) y las dividía por
   * habitaciones × días transcurridos. Numerador y denominador de universos
   * distintos: con reservas largas o a fin de mes pasaba cómodamente de 100%,
   * que es un número que no significa nada.
   *
   * Acá se recorta cada reserva a la ventana del período, igual que hace
   * /ocupacion-estadisticas, así que la tasa nunca puede pasar de 100.
   */
  let diasOcupados = 0;

  // Con ventana vacía (mes futuro) el solapamiento daría 0 igual, pero la
  // consulta se trae todas las reservas que cruzan ese instante para nada.
  if (dias > 0) {
    const solapadas = await tx
      .select({
        checkin: reservas.fechaCheckin,
        checkout: reservas.fechaCheckout,
      })
      .from(reservas)
      .where(
        and(
          lt(reservas.fechaCheckin, hasta),
          gt(reservas.fechaCheckout, desde),
          ne(reservas.estado, "cancelada"),
        ),
      );

    for (const r of solapadas) {
      diasOcupados += diasCompletos(mayor(r.checkin, desde), menor(r.checkout, hasta));
    }
  }

  const ocupacionPosible = totalHabitaciones * dias;
  const tasaOcupacion =
    ocupacionPosible > 0 ? redondear2((diasOcupados / ocupacionPosible) * 100) : 0;

  const totalIngresos = agReservas.monto + agPedidos.monto;

  return {
    periodo: etiquetaPeriodo(desde, zonaHoraria),
    // El original devolvía solo la cadena. Estos dos campos son agregados para
    // que el frontend pueda formatear el período por su cuenta.
    anio,
    mes,
    dias,
    total_reservas: agReservas.cantidad,
    total_pedidos: agPedidos.cantidad,
    total_gastos_count: agGastos.cantidad,
    ingresos_reservas: agReservas.monto,
    ingresos_pedidos: agPedidos.monto,
    total_ingresos: totalIngresos,
    total_gastos_monto: agGastos.monto,
    beneficio_neto: totalIngresos - agGastos.monto,
    tasa_ocupacion: tasaOcupacion,
    // `habitaciones_disponibles` NO son las libres: es el total de habitaciones
    // del hotel. El nombre está mal desde el original y el frontend ya lo
    // consume así, por eso se mantiene y se agrega el nombre correcto al lado.
    // Renombrar es una tanda coordinada con el frontend, no un cambio suelto.
    habitaciones_disponibles: totalHabitaciones,
    total_habitaciones: totalHabitaciones,
  };
}

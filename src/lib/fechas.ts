/*
 * Fechas por zona horaria del hotel.
 *
 * El original tenía America/Argentina/Buenos_Aires fijo en el código y una
 * función obtener_fecha_argentina() que se usaba en todos lados. Acá la zona
 * horaria sale de `hoteles.zona_horaria`, así que todas estas funciones la
 * reciben como parámetro.
 *
 * Todo lo que va a la base son instantes UTC (timestamp with time zone). La
 * zona horaria del hotel solo interviene en dos momentos: al interpretar una
 * fecha que escribe el usuario ("el 15/03" quiere decir el 15/03 EN SU HOTEL)
 * y al recortar "el día de hoy" para las consultas de pedidos/gastos/reservas.
 *
 * Sin librerías: Intl.DateTimeFormat alcanza y no suma peso al bundle.
 */

const FORMATO_YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const FORMATO_DMY = /^(\d{2})\/(\d{2})\/(\d{4})$/;

type Partes = {
  año: number;
  mes: number; // 1-12
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
};

const cacheFormateadores = new Map<string, Intl.DateTimeFormat>();

function formateador(zonaHoraria: string): Intl.DateTimeFormat {
  let f = cacheFormateadores.get(zonaHoraria);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zonaHoraria,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    cacheFormateadores.set(zonaHoraria, f);
  }
  return f;
}

/** Descompone un instante en sus partes locales para la zona dada. */
export function partesEn(instante: Date, zonaHoraria: string): Partes {
  const p: Record<string, string> = {};
  for (const parte of formateador(zonaHoraria).formatToParts(instante)) {
    p[parte.type] = parte.value;
  }
  return {
    año: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour),
    minuto: Number(p.minute),
    segundo: Number(p.second),
  };
}

/** Desfase de la zona respecto de UTC en ese instante, en milisegundos. */
function desfaseMs(instante: Date, zonaHoraria: string): number {
  const l = partesEn(instante, zonaHoraria);
  const comoUtc = Date.UTC(l.año, l.mes - 1, l.dia, l.hora, l.minuto, l.segundo);
  return comoUtc - instante.getTime();
}

/**
 * Instante UTC que corresponde a una hora local en la zona dada.
 * `mes` es 1-12.
 */
export function instanteLocal(
  zonaHoraria: string,
  año: number,
  mes: number,
  dia: number,
  hora = 0,
  minuto = 0,
  segundo = 0,
): Date {
  // Primera aproximación tratando la hora local como si fuera UTC, después se
  // corrige por el desfase real en ese momento. Dos pasadas resuelven los
  // cambios de horario de verano; Argentina no tiene, pero Chile y Brasil sí.
  const aprox = Date.UTC(año, mes - 1, dia, hora, minuto, segundo);
  let resultado = aprox - desfaseMs(new Date(aprox), zonaHoraria);
  resultado = aprox - desfaseMs(new Date(resultado), zonaHoraria);
  return new Date(resultado);
}

/** Fecha de hoy en la zona dada, como "YYYY-MM-DD". */
export function hoyEn(zonaHoraria: string, ahora: Date = new Date()): string {
  const p = partesEn(ahora, zonaHoraria);
  return `${p.año}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}

/**
 * Rango [desde, hasta) que cubre un día calendario completo en la zona dada.
 * Sirve para "pedidos de hoy", "gastos del día", "reservas que entran hoy".
 *
 * Acepta "YYYY-MM-DD". Si no se pasa fecha, usa hoy.
 */
export function rangoDelDia(
  zonaHoraria: string,
  fecha?: string,
): { desde: Date; hasta: Date; fecha: string } {
  const ymd = fecha ?? hoyEn(zonaHoraria);
  const { año, mes, dia } = parsearYMD(ymd);
  const desde = instanteLocal(zonaHoraria, año, mes, dia);
  const hasta = instanteLocal(zonaHoraria, año, mes, dia + 1);
  return { desde, hasta, fecha: ymd };
}

/**
 * Rango [desde, hasta) para un mes calendario en la zona dada.
 */
export function rangoDelMes(
  zonaHoraria: string,
  año: number,
  mes: number,
): { desde: Date; hasta: Date } {
  return {
    desde: instanteLocal(zonaHoraria, año, mes, 1),
    hasta: instanteLocal(zonaHoraria, año, mes + 1, 1),
  };
}

/**
 * Rango de N días hacia atrás terminando hoy (inclusive), en la zona dada.
 * Para analytics: "últimos 30 días".
 */
export function rangoUltimosDias(
  zonaHoraria: string,
  dias: number,
  ahora: Date = new Date(),
): { desde: Date; hasta: Date } {
  const hoy = partesEn(ahora, zonaHoraria);
  return {
    desde: instanteLocal(zonaHoraria, hoy.año, hoy.mes, hoy.dia - (dias - 1)),
    hasta: instanteLocal(zonaHoraria, hoy.año, hoy.mes, hoy.dia + 1),
  };
}

/** "YYYY-MM-DD" → partes. Lanza si el formato no es ese. */
export function parsearYMD(texto: string): {
  año: number;
  mes: number;
  dia: number;
} {
  const m = FORMATO_YMD.exec(texto);
  if (!m) throw new Error(`Fecha inválida, se esperaba YYYY-MM-DD: "${texto}"`);
  return { año: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]) };
}

/**
 * Acepta "YYYY-MM-DD" o "DD/MM/YYYY" (el formato que usaba el sistema de
 * gestión original en /reservas-gestion) y devuelve el instante que
 * corresponde a la medianoche local de ese día.
 */
export function fechaLocalAInstante(texto: string, zonaHoraria: string): Date {
  let año: number, mes: number, dia: number;

  const ymd = FORMATO_YMD.exec(texto);
  const dmy = FORMATO_DMY.exec(texto);

  if (ymd) {
    [año, mes, dia] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  } else if (dmy) {
    [dia, mes, año] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  } else {
    throw new Error(
      `Fecha inválida, se esperaba YYYY-MM-DD o DD/MM/YYYY: "${texto}"`,
    );
  }

  return instanteLocal(zonaHoraria, año, mes, dia);
}

/** Instante → "YYYY-MM-DD" en la zona dada. */
export function formatearYMD(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  return `${p.año}-${String(p.mes).padStart(2, "0")}-${String(p.dia).padStart(2, "0")}`;
}

/** Noches entre dos instantes, redondeando hacia arriba. Mínimo 1. */
export function nochesEntre(checkin: Date, checkout: Date): number {
  const ms = checkout.getTime() - checkin.getTime();
  return Math.max(1, Math.ceil(ms / 86_400_000));
}

import { and, asc, eq, inArray, lte } from "drizzle-orm";
import type { TenantDb } from "@/db";
import { clientes, habitaciones, reservas } from "@/db/schema";
import {
  registrarCambiosReservas,
  type OrigenReserva,
} from "@/lib/auditoria";
import { formatearYMD, instanteLocal, partesEn } from "@/lib/fechas";

/*
 * Piezas compartidas del dominio checkout-automático.
 *
 * QUÉ ES ESTE DOMINIO Y QUÉ CAMBIÓ
 *
 * En el original "automático" era solo el nombre: no había scheduler, thread ni
 * tarea de fondo (lo dice el propio código: "Manual (sin scheduler automático)").
 * Alguien tenía que llamar al endpoint a mano. Acá el barrido es un Cron de
 * Vercel (GET /api/cron/checkout, ver vercel.json) y además queda el disparo
 * manual del dueño en POST /api/checkout-automatico.
 *
 * CÓMO SE MARCA UNA RESERVA BARRIDA — el cambio más importante del port.
 *
 * El original escribía el string "Checkout Automático" DENTRO de forma_pago y
 * pisaba fecha_checkout con "hoy 10:00". Las dos cosas destruían dato de
 * negocio: forma_pago es el medio de pago que usan los reportes de caja, y
 * fecha_checkout es la salida real que usan ocupación y analytics. Una reserva
 * de hace tres meses pasaba a figurar como que salía hoy.
 *
 * Acá el barrido escribe SOLO tres campos que existen para esto:
 *   - estado = "completada"    → además es el flag de idempotencia
 *   - checkoutAutomatico = true
 *   - checkoutRealizadoEn = instante del barrido
 * y no toca ni formaPago ni fechaCheckout.
 *
 * NO HACE FALTA MOVER fechaCheckout PARA LIBERAR LA HABITACIÓN. Las consultas
 * de solapamiento (disponibilidad, habitacionEstaLibre y la restricción
 * reservas_sin_solapamiento) excluyen "cancelada" pero no "completada": lo que
 * hace que la reserva deje de bloquear es que su fechaCheckout ya quedó en el
 * pasado, que es exactamente la condición para entrar al barrido. Por eso el
 * PATCH manual sí adelanta la fecha (puede correrse antes de la salida) y este
 * barrido no.
 */

/**
 * Tope de reservas que barre una corrida POR HOTEL.
 *
 * El original no tenía cota inferior de fecha ni límite de filas: la primera
 * corrida contra una base migrada barría todo el histórico de una. Acá el cron
 * corre todos los días y encima itera todos los hoteles, así que una función
 * serverless con un backlog grande se queda sin tiempo y deja el barrido a
 * medias. Con tope, un backlog se drena en varias corridas y cada una termina.
 */
export const TOPE_POR_CORRIDA = 500;

/** La expresión que está configurada en vercel.json. Si cambia una, cambian las dos. */
export const SCHEDULE_CRON = "0 14 * * *";

/**
 * Último instante de corte que YA PASÓ para este hotel.
 *
 * El original combinaba "hoy" + 10 horas con un offset -03:00 fijo, corriera
 * cuando corriera. Dos problemas en el destino: la hora sale de
 * hoteles.horaCheckout (el SaaS vende a hoteles con políticas distintas) y el
 * cron dispara a una hora UTC única para hoteles en cualquier zona.
 *
 * Por eso, si en la hora local del hotel todavía no llegó el corte de hoy, se
 * usa el de ayer. Así el barrido nunca cierra una reserva cuya hora de salida
 * no llegó, sin importar a qué hora UTC se dispare el cron. Para un hotel al
 * oeste de la zona del cron eso significa que la salida de hoy se cierra en la
 * corrida de mañana; se acorta agregando más entradas al cron, no cambiando
 * esta regla.
 */
export function instanteCorte(
  zonaHoraria: string,
  horaCheckout: number,
  ahora: Date = new Date(),
): Date {
  const hora = Math.min(Math.max(Math.trunc(horaCheckout), 0), 23);
  const { año, mes, dia } = partesEn(ahora, zonaHoraria);

  const hoy = instanteLocal(zonaHoraria, año, mes, dia, hora);
  if (hoy <= ahora) return hoy;

  return instanteLocal(zonaHoraria, año, mes, dia - 1, hora);
}

/**
 * Las reservas que le tocan al barrido.
 *
 * Tres correcciones sobre el original, todas del mismo tamaño:
 *   - estado = "activa" en vez de "estado != cancelada": el original
 *     reprocesaba reservas ya cerradas a mano y les destruía la forma de pago.
 *     Con esta condición correr el barrido dos veces es inofensivo de verdad,
 *     no por casualidad.
 *   - se cayó el filtro por los sentinelas de forma_pago ("Checkout Automático",
 *     "checkout_manual", "Cancelado"): acá la cancelación vive en `estado` y el
 *     marcador de barrido en `checkoutAutomatico`. De paso desaparece la
 *     semántica SQL del NOT IN, que dejaba afuera cualquier fila con forma_pago
 *     NULL.
 *   - el corte es un instante de la zona del hotel, no un -03:00 fijo.
 */
export function pendientesDeBarrido(corte: Date) {
  return and(eq(reservas.estado, "activa"), lte(reservas.fechaCheckout, corte));
}

/** Instante → "YYYY-MM-DD HH:MM" en la zona del hotel. */
export function fechaHoraLocal(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");
  return `${p.año}-${dd(p.mes)}-${dd(p.dia)} ${dd(p.hora)}:${dd(p.minuto)}`;
}

/**
 * Días calendario entre hoy y una fecha, contados en la zona del hotel.
 *
 * El original restaba dos `date` de Python. Acá no se puede restar en UTC y
 * dividir por 24 h: con horario de verano un día dura 23 o 25 horas (Argentina
 * no tiene, pero Chile y Brasil sí, y la zona sale de la config del hotel).
 */
export function diasHastaLocal(
  instante: Date,
  zonaHoraria: string,
  ahora: Date = new Date(),
): number {
  const hoy = partesEn(ahora, zonaHoraria);
  const objetivo = partesEn(instante, zonaHoraria);

  const a = instanteLocal(zonaHoraria, hoy.año, hoy.mes, hoy.dia);
  const b = instanteLocal(zonaHoraria, objetivo.año, objetivo.mes, objetivo.dia);

  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/* ─────────── BARRIDO ─────────── */

export type HabitacionLiberada = {
  reserva_id: string;
  habitacion_numero: number | string;
  habitacion_tipo: string;
  cliente_nombre: string | null;
  fecha_checkout_original: string;
  precio_total: number;
};

export type ResumenBarrido = {
  fecha_ejecucion: string;
  hora_ejecucion: string;
  hora_corte: string;
  total_habitaciones_liberadas: number;
  habitaciones_liberadas: HabitacionLiberada[];
  reservas_procesadas: string[];
  estado: "completado" | "sin_checkouts_pendientes";
  /** Se llegó al tope: quedan reservas para la próxima corrida. */
  truncado: boolean;
};

/**
 * Quién disparó el barrido. El cron no tiene usuario; el disparo manual sí.
 *
 * Es un parámetro obligatorio y va ANTES del opcional `ahora` a propósito: así
 * un tercer camino que llame a esta función no compila hasta decir de dónde
 * viene. Un checkout masivo sin origen en la auditoría no se puede explicar
 * después.
 */
export type QuienBarre = {
  origen: OrigenReserva;
  usuarioId: string | null;
};

/**
 * Cierra las reservas vencidas de UN hotel. `tx` ya tiene el tenant fijado.
 *
 * Dos consultas en total, no dos por reserva: el original hacía un db.get() de
 * habitación y otro de cliente adentro del loop.
 */
export async function barrerHotel(
  tx: TenantDb,
  hotel: { id: string; zonaHoraria: string; horaCheckout: number },
  quien: QuienBarre,
  ahora: Date = new Date(),
): Promise<ResumenBarrido> {
  const { zonaHoraria } = hotel;
  const corte = instanteCorte(zonaHoraria, hotel.horaCheckout, ahora);

  const encabezado = {
    fecha_ejecucion: formatearYMD(ahora, zonaHoraria),
    hora_ejecucion: horaLocal(ahora, zonaHoraria),
    hora_corte: fechaHoraLocal(corte, zonaHoraria),
  };

  const candidatas = await tx
    .select({
      id: reservas.id,
      fechaCheckout: reservas.fechaCheckout,
      totalEstadia: reservas.totalEstadia,
      nombreHuesped: reservas.nombreHuesped,
      habitacionNumero: habitaciones.numero,
      habitacionTipo: habitaciones.tipo,
      clienteNombre: clientes.nombre,
    })
    .from(reservas)
    .leftJoin(habitaciones, eq(habitaciones.id, reservas.habitacionId))
    .leftJoin(clientes, eq(clientes.id, reservas.clienteId))
    .where(pendientesDeBarrido(corte))
    // Las más viejas primero: si hay backlog y entra el tope, se drena en orden.
    .orderBy(asc(reservas.fechaCheckout))
    .limit(TOPE_POR_CORRIDA);

  if (candidatas.length === 0) {
    return {
      ...encabezado,
      total_habitaciones_liberadas: 0,
      habitaciones_liberadas: [],
      reservas_procesadas: [],
      estado: "sin_checkouts_pendientes",
      truncado: false,
    };
  }

  // La condición se repite en el UPDATE a propósito: si entre el SELECT y el
  // UPDATE otra corrida (o el checkout manual) cerró una reserva, Postgres
  // reevalúa el WHERE sobre la versión nueva de la fila y la saltea. Lo que se
  // informa es lo que efectivamente se escribió, no lo que se había leído.
  const actualizadas = await tx
    .update(reservas)
    .set({
      estado: "completada",
      checkoutAutomatico: true,
      checkoutRealizadoEn: ahora,
    })
    .where(
      and(
        inArray(
          reservas.id,
          candidatas.map((c) => c.id),
        ),
        pendientesDeBarrido(corte),
      ),
    )
    .returning({ id: reservas.id });

  const barridas = new Set(actualizadas.map((a) => a.id));

  /*
   * Una fila de auditoría por reserva cerrada, en un solo INSERT.
   *
   * El "antes" se puede afirmar sin releer nada: `pendientesDeBarrido` exige
   * estado = "activa" y esa misma condición se repite en el WHERE del UPDATE,
   * así que Postgres la reevaluó sobre la versión vigente de cada fila. Todo lo
   * que está en `barridas` estaba en "activa" un instante antes.
   *
   * El barrido NO toca fecha_checkout (ver el comentario de cabecera), así que
   * el único campo auditable que se movió es el estado.
   */
  if (barridas.size > 0) {
    await registrarCambiosReservas(
      tx,
      [...barridas].map((reservaId) => ({
        hotelId: hotel.id,
        reservaId,
        accion: "checkout" as const,
        usuarioId: quien.usuarioId,
        origen: quien.origen,
        antes: { estado: "activa" as const },
        despues: { estado: "completada" as const },
      })),
    );
  }

  const liberadas: HabitacionLiberada[] = candidatas
    .filter((c) => barridas.has(c.id))
    .map((c) => ({
      reserva_id: c.id,
      // "N/A" cuando la habitación no existe: el tipo del campo cambia según el
      // caso, pero es el contrato que devolvía el original.
      habitacion_numero: c.habitacionNumero ?? "N/A",
      habitacion_tipo: c.habitacionTipo ?? "N/A",
      cliente_nombre: c.clienteNombre ?? c.nombreHuesped,
      // La fecha REAL de salida. En el original este campo mentía siempre:
      // se leía después de haber pisado la columna, así que devolvía la fecha
      // de hoy. Acá la columna ni se toca.
      fecha_checkout_original: formatearYMD(c.fechaCheckout, zonaHoraria),
      precio_total: c.totalEstadia,
    }));

  return {
    ...encabezado,
    total_habitaciones_liberadas: liberadas.length,
    habitaciones_liberadas: liberadas,
    reservas_procesadas: liberadas.map((l) => l.reserva_id),
    estado: liberadas.length > 0 ? "completado" : "sin_checkouts_pendientes",
    truncado: candidatas.length === TOPE_POR_CORRIDA,
  };
}

/** Instante → "HH:MM:SS" en la zona del hotel. */
function horaLocal(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");
  return `${dd(p.hora)}:${dd(p.minuto)}:${dd(p.segundo)}`;
}

import { randomBytes } from "node:crypto";
import { and, eq, gt, lt, ne } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { TenantDb } from "@/db";
import {
  clientes,
  habitaciones,
  reservas,
  type Reserva,
} from "@/db/schema";
import { ErrorApi } from "@/lib/api";
import { habitacionEstaLibre } from "@/lib/disponibilidad";
import {
  fechaLocalAInstante,
  formatearYMD,
  instanteLocal,
  partesEn,
} from "@/lib/fechas";

/*
 * Piezas compartidas del dominio reservas.
 *
 * Vive dentro de la carpeta del dominio y con guion bajo adelante: Next excluye
 * del ruteo cualquier carpeta que empiece con "_", así que `_lib` no publica
 * ningún endpoint.
 *
 * Acá está lo que el original repetía copiado en cuatro lugares distintos: la
 * consulta de solapamiento, el armado del mensaje de conflicto y la
 * serialización de la reserva para el frontend.
 */

/* ─────────── CONTRATO DE NOMBRES CON EL FRONTEND ─────────── */

/*
 * El frontend viejo manda y espera snake_case, y la clave del depósito es
 * "seña" CON Ñ (la columna acá se llama `sena`). Renombrarla no rompería nada
 * de forma visible: simplemente dejarían de mostrarse los montos. Así que las
 * claves canónicas de entrada y salida son las del original, y además se
 * aceptan los equivalentes camelCase para que el frontend nuevo pueda mandar
 * lo que le resulte natural.
 */
const ALIAS: Record<string, string> = {
  habitacionId: "habitacion_id",
  clienteId: "cliente_id",
  nombreHuesped: "nombre_huesped",
  formaPago: "forma_pago",
  fechaCheckin: "fecha_checkin",
  fechaCheckout: "fecha_checkout",
  totalEstadia: "total_estadia",
  cantidadPersonas: "cantidad_personas",
  sena: "seña",
  montoSena: "montoSeña",
  nombreCompleto: "nombre_completo",
  fechaIngreso: "fecha_ingreso",
  fechaEgreso: "fecha_egreso",
  precioTotal: "precio_total",
  precioLista: "precio_lista",
  precioEfectivo: "precio_efectivo",
  observacionesMascota: "observaciones_mascota",
};

/** Copia los alias camelCase sobre la clave canónica cuando esta no vino. */
export function conAlias(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new ErrorApi("Se esperaba un objeto JSON en el body", 422);
  }

  const origen = body as Record<string, unknown>;
  const salida: Record<string, unknown> = { ...origen };

  for (const [camel, snake] of Object.entries(ALIAS)) {
    if (salida[snake] === undefined && origen[camel] !== undefined) {
      salida[snake] = origen[camel];
    }
  }

  return salida;
}

/** Lee el body JSON y le aplica los alias. Body roto ⇒ 422, no 500. */
export async function leerBody(
  req: NextRequest,
): Promise<Record<string, unknown>> {
  let crudo: unknown;
  try {
    crudo = await req.json();
  } catch {
    throw new ErrorApi("Body JSON inválido", 422);
  }
  return conAlias(crudo);
}

/* ─────────── NÚMEROS QUE VIENEN COMO TEXTO ─────────── */

/*
 * El frontend viejo manda varios montos como cadena, porque salen derecho de un
 * <input>. Pydantic los convertía solo; Zod es estricto y los rechazaría, y un
 * 422 en el alta de una reserva es el endpoint entero caído. Se convierten acá,
 * pero una cadena vacía o que no sea número sigue siendo 422 — que un precio se
 * guarde en 0 porque el campo vino vacío es peor que el error.
 */
export const monto = z
  .union([z.number(), z.string().trim().min(1)])
  .transform((v) => (typeof v === "number" ? v : Number(v.replace(",", "."))))
  .refine((n) => Number.isFinite(n) && n >= 0, "Monto inválido");

export const cantidad = z
  .union([z.number(), z.string().trim().min(1)])
  .transform((v) => (typeof v === "number" ? v : Number(v)))
  .refine(
    (n) => Number.isInteger(n) && n > 0 && n <= 30,
    "Cantidad de personas inválida",
  );

/* ─────────── FECHAS ─────────── */

const SOLO_FECHA = /^(?:\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})$/;
const SIN_ZONA =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/;

/**
 * Interpreta una fecha que escribió el usuario.
 *
 * El original hacía strptime + tzinfo=-03:00 fijo. Acá la zona sale del hotel:
 *   - "2025-01-15" o "15/01/2025" ⇒ medianoche local del hotel
 *   - "2025-01-15T14:00[:00]"     ⇒ esa hora local del hotel (era naive y la
 *                                    base guardaba hora argentina sin offset)
 *   - con Z u offset explícito    ⇒ instante absoluto, tal cual vino
 */
export function parsearFechaHora(
  texto: string,
  zonaHoraria: string,
  campo: string,
): Date {
  const limpio = texto.trim();

  if (SOLO_FECHA.test(limpio)) return fechaCalendaria(limpio, zonaHoraria, campo);

  const m = SIN_ZONA.exec(limpio);
  if (m) {
    return instanteLocal(
      zonaHoraria,
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      m[6] ? Number(m[6]) : 0,
    );
  }

  const conZona = new Date(limpio);
  if (Number.isNaN(conZona.getTime())) {
    throw new ErrorApi(`Formato de fecha inválido en ${campo}: "${texto}"`, 400);
  }
  return conZona;
}

/**
 * Fecha calendaria ("YYYY-MM-DD" o "DD/MM/YYYY") ⇒ medianoche local del hotel.
 *
 * Valida además que el día EXISTA: instanteLocal() desborda en silencio, así
 * que un "31/02/2025" devolvería el 3 de marzo sin avisar. El strptime del
 * original lo rechazaba y acá también.
 */
export function fechaCalendaria(
  texto: string,
  zonaHoraria: string,
  campo: string,
): Date {
  const limpio = texto.trim();

  if (!SOLO_FECHA.test(limpio)) {
    throw new ErrorApi(
      `Formato de fecha inválido en ${campo}: se espera aaaa-mm-dd o dd/mm/aaaa`,
      400,
    );
  }

  const instante = fechaLocalAInstante(limpio, zonaHoraria);

  const esperado = limpio.includes("/")
    ? `${limpio.slice(6, 10)}-${limpio.slice(3, 5)}-${limpio.slice(0, 2)}`
    : limpio;

  if (formatearYMD(instante, zonaHoraria) !== esperado) {
    throw new ErrorApi(`La fecha ${campo} no existe: "${texto}"`, 400);
  }

  return instante;
}

/**
 * Instante ⇒ "YYYY-MM-DDTHH:mm:ss" en la zona del hotel, sin offset.
 *
 * Es EXACTAMENTE el formato que veía el frontend: la columna del original era
 * TIMESTAMP WITHOUT TIME ZONE con hora argentina adentro, así que FastAPI la
 * serializaba sin offset. Devolver un toISOString() en UTC parece más prolijo
 * pero le corre el día a cualquier pantalla que haga fecha.split("T")[0] en un
 * hotel con offset positivo.
 */
export function fechaLocalISO(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");
  return `${p.año}-${dd(p.mes)}-${dd(p.dia)}T${dd(p.hora)}:${dd(p.minuto)}:${dd(p.segundo)}`;
}

/** Días calendario entre hoy y una fecha, contados en la zona del hotel. */
export function diasHasta(
  instante: Date,
  zonaHoraria: string,
  ahora: Date = new Date(),
): number {
  const hoy = partesEn(ahora, zonaHoraria);
  const objetivo = partesEn(instante, zonaHoraria);

  const a = instanteLocal(zonaHoraria, hoy.año, hoy.mes, hoy.dia);
  const b = instanteLocal(
    zonaHoraria,
    objetivo.año,
    objetivo.mes,
    objetivo.dia,
  );

  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/* ─────────── SOLAPAMIENTO ─────────── */

export type Solapada = {
  id: string;
  nombreHuesped: string | null;
  fechaCheckin: Date;
  fechaCheckout: Date;
};

/** Reservas que pisan el rango pedido. Solo para armar el mensaje de error. */
export async function buscarSolapadas(
  tx: TenantDb,
  habitacionId: string,
  checkin: Date,
  checkout: Date,
  excluirReservaId?: string,
): Promise<Solapada[]> {
  const condiciones = [
    eq(reservas.habitacionId, habitacionId),
    lt(reservas.fechaCheckin, checkout),
    gt(reservas.fechaCheckout, checkin),
    ne(reservas.estado, "cancelada"),
  ];

  if (excluirReservaId) condiciones.push(ne(reservas.id, excluirReservaId));

  return tx
    .select({
      id: reservas.id,
      nombreHuesped: reservas.nombreHuesped,
      fechaCheckin: reservas.fechaCheckin,
      fechaCheckout: reservas.fechaCheckout,
    })
    .from(reservas)
    .where(and(...condiciones));
}

/**
 * El texto de conflicto que el frontend muestra tal cual.
 *
 * Cambio obligado: el original decía "Reserva #12". Con UUID se usan los
 * primeros 8 caracteres — el id completo hace ilegible el mensaje y lo que
 * identifica la reserva para el que atiende son el huésped y las fechas.
 */
export function mensajeConflicto(
  numeroHabitacion: number,
  solapadas: Solapada[],
  zonaHoraria: string,
): string {
  const detalle = solapadas
    .map(
      (r) =>
        `Reserva #${r.id.slice(0, 8)} (${r.nombreHuesped || "Sin nombre"}) ` +
        `del ${formatearYMD(r.fechaCheckin, zonaHoraria)} ` +
        `al ${formatearYMD(r.fechaCheckout, zonaHoraria)}`,
    )
    .join("; ");

  return (
    `❌ La habitación #${numeroHabitacion} ya está ocupada en esas fechas. ` +
    `Conflictos: ${detalle}`
  );
}

/**
 * Corta con 409 si la habitación no está libre en el rango.
 *
 * La consulta de disponibilidad y el INSERT corren dentro de la misma
 * transacción (la abre rutaProtegida vía withTenant), y abajo está la
 * restricción de exclusión `reservas_sin_solapamiento`, que traduce sola a 409.
 * Este chequeo existe para dar el mensaje con los conflictos concretos, no para
 * garantizar la exclusión: eso lo garantiza Postgres.
 */
export async function exigirHabitacionLibre(
  tx: TenantDb,
  habitacion: { id: string; numero: number },
  checkin: Date,
  checkout: Date,
  zonaHoraria: string,
  excluirReservaId?: string,
): Promise<void> {
  const libre = await habitacionEstaLibre(
    tx,
    habitacion.id,
    checkin,
    checkout,
    excluirReservaId,
  );
  if (libre) return;

  const solapadas = await buscarSolapadas(
    tx,
    habitacion.id,
    checkin,
    checkout,
    excluirReservaId,
  );

  // 409 y no el 400 del original: la restricción de la base devuelve 409 para
  // exactamente la misma situación, y dos códigos distintos para el mismo
  // conflicto es peor que apartarse del original en uno.
  throw new ErrorApi(
    mensajeConflicto(habitacion.numero, solapadas, zonaHoraria),
    409,
  );
}

/** El checkout tiene que ser posterior al checkin. El original no lo validaba. */
export function exigirRangoValido(checkin: Date, checkout: Date): void {
  if (checkout <= checkin) {
    throw new ErrorApi(
      "La fecha de salida tiene que ser posterior a la de entrada",
      422,
    );
  }
}

/* ─────────── LECTURAS PUNTUALES ─────────── */

export async function obtenerHabitacion(tx: TenantDb, habitacionId: string) {
  const [habitacion] = await tx
    .select()
    .from(habitaciones)
    .where(eq(habitaciones.id, habitacionId))
    .limit(1);

  // El original devolvía 404 acá pero su propio try/except lo re-envolvía en un
  // 400 con el mensaje anidado. Sale con el código real.
  if (!habitacion) {
    throw new ErrorApi(`Habitación con ID ${habitacionId} no encontrada`, 404);
  }
  return habitacion;
}

export async function obtenerReserva(
  tx: TenantDb,
  reservaId: string,
): Promise<Reserva> {
  const [reserva] = await tx
    .select()
    .from(reservas)
    .where(eq(reservas.id, reservaId))
    .limit(1);

  if (!reserva) throw new ErrorApi("Reserva no encontrada", 404);
  return reserva;
}

/** RLS filtra por hotel, así que esto también valida que el cliente sea nuestro. */
export async function exigirClienteDelHotel(
  tx: TenantDb,
  clienteId: string,
): Promise<void> {
  const [cliente] = await tx
    .select({ id: clientes.id })
    .from(clientes)
    .where(eq(clientes.id, clienteId))
    .limit(1);

  if (!cliente) throw new ErrorApi("Cliente no encontrado", 404);
}

/* ─────────── LISTADOS ─────────── */

export type FilaListado = {
  r: Reserva;
  clienteNombre: string | null;
  clienteCelular: string | null;
  habitacionNumero: number | null;
};

/**
 * Base de los dos listados (GET /reservas y GET /reservas/dia).
 *
 * El original hacía dos db.get() por fila para traer cliente y habitación: con
 * 300 reservas eran 601 consultas. Acá es un solo JOIN.
 */
export function consultaListado(tx: TenantDb) {
  return tx
    .select({
      r: reservas,
      clienteNombre: clientes.nombre,
      clienteCelular: clientes.celular,
      habitacionNumero: habitaciones.numero,
    })
    .from(reservas)
    .leftJoin(clientes, eq(clientes.id, reservas.clienteId))
    .leftJoin(habitaciones, eq(habitaciones.id, reservas.habitacionId));
}

/**
 * La forma EXACTA que espera la grilla del frontend.
 *
 * Dos contratos que parecen errores y no lo son:
 *   - la clave del depósito es "seña", con ñ;
 *   - cliente_nombre / cliente_celular / habitacion_numero se OMITEN cuando no
 *     hay cliente o habitación. No van en null: el frontend chequea con
 *     `'cliente_nombre' in r`.
 *
 * Las claves de las columnas nuevas (observaciones, mascota, cantidad_personas,
 * codigo_confirmacion, checkout_*) se agregan al final: sumar claves no rompe a
 * nadie y son datos que el huésped escribió y el original tiraba.
 */
export function serializarReserva(
  fila: FilaListado,
  zonaHoraria: string,
): Record<string, unknown> {
  const { r } = fila;

  const salida: Record<string, unknown> = {
    id: r.id,
    cliente_id: r.clienteId,
    habitacion_id: r.habitacionId,
    fecha_checkin: fechaLocalISO(r.fechaCheckin, zonaHoraria),
    fecha_checkout: fechaLocalISO(r.fechaCheckout, zonaHoraria),
    seña: r.sena,
    total_estadia: r.totalEstadia,
    forma_pago: r.formaPago,
    nombre_huesped: r.nombreHuesped,
    origen: r.origen,
    estado: r.estado,
    observaciones: r.observaciones,
    mascota: r.mascota,
    cantidad_personas: r.cantidadPersonas,
    codigo_confirmacion: r.codigoConfirmacion,
    checkout_automatico: r.checkoutAutomatico,
    checkout_realizado_en: r.checkoutRealizadoEn
      ? fechaLocalISO(r.checkoutRealizadoEn, zonaHoraria)
      : null,
    creado_en: fechaLocalISO(r.creadoEn, zonaHoraria),
  };

  if (fila.clienteNombre !== null) {
    salida.cliente_celular = fila.clienteCelular;
    salida.cliente_nombre = fila.clienteNombre;
  }

  if (fila.habitacionNumero !== null) {
    salida.habitacion_numero = fila.habitacionNumero;
  }

  return salida;
}

/* ─────────── ESTADO DE SEÑA ─────────── */

/*
 * `forma_pago` cumple dos funciones incompatibles en el original: medio de pago
 * ("efectivo", "transferencia") y estado de la seña ("Seña Pendiente", "Pagado
 * Completo"...). PATCH /pago y PATCH /actualizar-sena escriben en el mismo
 * campo y se pisan. Separarlo requiere una columna `estado_pago` que el esquema
 * todavía no tiene, así que se porta el campo único tal cual — con la deuda
 * anotada, no escondida.
 */
export const ESTADOS_SENA = [
  "Seña Recibida",
  "Seña Pendiente",
  "Pagado Completo",
  "Cancelado",
] as const;

export type EstadoSena = (typeof ESTADOS_SENA)[number];

/** Los dos valores exactos que /senas-pendientes considera "no cobrada". */
export const FORMAS_PAGO_PENDIENTE = [
  "Seña Pendiente",
  "Pendiente - Reserva Web",
] as const;

/* ─────────── CÓDIGO DE CONFIRMACIÓN ─────────── */

// Sin 0/O/1/I: el huésped lo dicta por teléfono.
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * El original devolvía "CS00000123", derivado del id entero. Con UUID no se
 * puede derivar y es el número que el huésped tiene en pantalla, así que se
 * persiste en `reservas.codigo_confirmacion`.
 *
 * 8 caracteres sobre 32 símbolos ⇒ 2^40 combinaciones. Si dos cayeran iguales,
 * el índice único (hotel_id, codigo_confirmacion) lo rechaza y sale un 409.
 */
export function generarCodigoConfirmacion(): string {
  let codigo = "";
  // 256 es múltiplo de 32, así que el módulo no sesga el sorteo.
  for (const byte of randomBytes(8)) codigo += ALFABETO[byte % 32];
  return `CS${codigo}`;
}

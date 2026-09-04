import { z } from "zod";
import { clientes } from "@/db/schema";
import { partesEn } from "@/lib/fechas";

/*
 * Piezas compartidas por las dos rutas del dominio clientes.
 *
 * Vive acá adentro y no en src/lib porque ningún otro dominio la usa: el
 * upsert de clientes que necesitan la web y el bot es otra cosa (no exige DNI
 * y fija otro origen), así que meterlo en un helper común terminaría en un
 * "if canal" que no le sirve a nadie.
 */

/**
 * Columnas que se le devuelven al frontend.
 *
 * `hotelId` no sale nunca: el cliente ya sabe en qué hotel está y repetirlo en
 * cada fila solo invita a que alguien lo mande de vuelta en un body.
 *
 * `email`, `origen` y `creadoEn` no existían en el original. Son campos
 * agregados: el panel viejo ignora las claves que no conoce, y `origen` es lo
 * que por fin permite distinguir al cliente cargado a mano del que creó la
 * reserva web o el bot (antes solo se notaba por el DNI inventado "WEB-…").
 */
export const columnasCliente = {
  id: clientes.id,
  nombre: clientes.nombre,
  dni: clientes.dni,
  celular: clientes.celular,
  patente: clientes.patente,
  email: clientes.email,
  origen: clientes.origen,
  creadoEn: clientes.creadoEn,
};

/**
 * Fila lista para el frontend: `creadoEn` en la zona horaria del hotel.
 *
 * La columna es `timestamp with time zone` y guarda un instante UTC. Si se
 * serializa sola, NextResponse.json() la manda como toISOString() —
 * "2025-03-15T02:40:00.000Z"— y en un hotel con offset negativo eso es el día
 * SIGUIENTE al que el recepcionista cargó el cliente: un alta del 14 a las
 * 23:40 en Buenos Aires se muestra como 15/03. Cualquier pantalla que agrupe
 * altas por día, o que haga el `fecha.split("T")[0]` de siempre, queda corrida.
 *
 * Se usa el mismo formato local sin offset que el resto de la API
 * (serializarReserva en el dominio reservas): "YYYY-MM-DDTHH:mm:ss".
 */
export function serializarCliente<T extends { creadoEn: Date }>(
  fila: T,
  zonaHoraria: string,
) {
  const p = partesEn(fila.creadoEn, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");

  return {
    ...fila,
    creadoEn:
      `${p.año}-${dd(p.mes)}-${dd(p.dia)}` +
      `T${dd(p.hora)}:${dd(p.minuto)}:${dd(p.segundo)}`,
  };
}

/*
 * Normalización de entrada.
 *
 * El original guardaba literalmente lo que le llegaba: " 12345678" y
 * "12345678" convivían como DNIs distintos, y el formulario manda "" (no null)
 * para los campos vacíos, así que la columna `patente` quedaba con una mezcla
 * de "" y NULL que ningún filtro agarra entero. Acá "" y "   " son siempre null.
 */
function limpiar(valor: string | null | undefined): string | null {
  const texto = (valor ?? "").trim();
  return texto === "" ? null : texto;
}

const FORMATO_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Texto obligatorio de verdad: recorta y rechaza "" y "     ".
 *
 * El original validaba nombre/dni/celular solo en el navegador, así que
 * cualquier cliente HTTP que no fuera la SPA podía dejar la tabla llena de
 * filas en blanco.
 */
const obligatorio = (max: number, mensaje: string) =>
  z
    .string()
    .trim()
    .min(1, mensaje)
    .max(max, `No puede tener más de ${max} caracteres`);

export const nombreCliente = obligatorio(120, "El nombre es obligatorio");
export const celularCliente = obligatorio(30, "El celular es obligatorio");

/*
 * No se replica el regex del frontend (DNI de 7-8 dígitos) a propósito: en el
 * mostrador entran pasaportes y documentos extranjeros que no son 7-8 dígitos,
 * y endurecerlo acá dejaría al panel sin poder cargarlos. La validación de
 * formato sigue viviendo en el formulario, que es donde ayuda al que tipea.
 */
export const dniObligatorio = obligatorio(20, "El DNI es obligatorio");

/**
 * DNI en la edición: hay que mandarlo, pero puede ser null.
 *
 * Es la vía de escape para los clientes que creó la web o el bot, que ahora
 * guardan dni = null: sin esto, corregirle el celular a uno de esos obligaría
 * a inventarle un documento.
 */
export const dniEditable = z
  .string("Mandá el DNI, o null si el cliente no tiene documento cargado")
  .max(20, "No puede tener más de 20 caracteres")
  .nullable()
  .transform(limpiar);

const MAX_PATENTE = "No puede tener más de 15 caracteres";

/** Patente en el alta: puede faltar, venir null o venir "". */
export const patenteOpcional = z
  .string()
  .max(15, MAX_PATENTE)
  .nullish()
  .transform((v) => limpiar(v)?.toUpperCase() ?? null);

/**
 * Patente en la edición: hay que mandarla sí o sí (null si no tiene).
 *
 * El PUT es reemplazo total y en el original omitir el campo borraba la
 * patente guardada sin avisar. Exigirla explícita convierte ese borrado
 * silencioso en un 422 que se entiende.
 */
export const patenteExplicita = z
  .string("Mandá la patente, o null si el cliente no tiene")
  .max(15, MAX_PATENTE)
  .nullable()
  .transform((v) => limpiar(v)?.toUpperCase() ?? null);

const emailBase = z.string().max(120, "No puede tener más de 120 caracteres");

export const emailOpcional = emailBase
  .nullish()
  .transform((v) => limpiar(v)?.toLowerCase() ?? null)
  .refine((v) => v === null || FORMATO_EMAIL.test(v), "Email inválido");

/**
 * Email en la edición: distingue "no vino" (se deja como está) de null (se
 * borra).
 *
 * Va contra la semántica de reemplazo total del PUT, y es a propósito: el
 * panel viejo no manda este campo, así que tratarlo como reemplazo haría que
 * cada edición desde el mostrador borre el email que cargó la reserva web.
 */
export const emailEditable = emailBase
  .nullable()
  .optional()
  .transform((v) =>
    v === undefined ? undefined : (limpiar(v)?.toLowerCase() ?? null),
  )
  .refine((v) => v == null || FORMATO_EMAIL.test(v), "Email inválido");

/**
 * Los ids son uuid, no enteros. Un id mal formado corta en la validación en vez
 * de llegar a Postgres y volver como 500.
 */
export const idCliente = z.string().uuid("Identificador de cliente inválido");

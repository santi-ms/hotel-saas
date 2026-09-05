import { and, eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { z } from "zod";
import type { TenantDb } from "@/db";
import { usuarios, type Actividad } from "@/db/schema";
import { ErrorApi } from "@/lib/api";
import { instanteLocal, partesEn } from "@/lib/fechas";

/*
 * Piezas compartidas por las dos rutas del dominio actividades.
 *
 * Vive dentro de la carpeta del dominio y con guion bajo adelante: Next excluye
 * del ruteo cualquier carpeta o archivo que empiece con "_", así que esto no
 * publica ningún endpoint.
 *
 * Acá está lo que el original repetía copiado entre el POST y el PUT: el parseo
 * de la fecha de vencimiento y el armado del objeto que ve el frontend.
 */

/* ─────────── CONTRATO DE NOMBRES CON EL FRONTEND ─────────── */

/*
 * El panel viejo manda y espera snake_case (GestionarActividades.jsx), así que
 * las claves canónicas de entrada y de salida son las del original. Se aceptan
 * además los equivalentes camelCase para que el frontend nuevo pueda mandar lo
 * que le resulta natural, igual que en el dominio reservas.
 */
const ALIAS: Record<string, string> = {
  fechaVencimiento: "fecha_vencimiento",
  asignadoA: "asignado_a",
};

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

  if (crudo === null || typeof crudo !== "object" || Array.isArray(crudo)) {
    throw new ErrorApi("Se esperaba un objeto JSON en el body", 422);
  }

  const origen = crudo as Record<string, unknown>;
  const salida: Record<string, unknown> = { ...origen };

  for (const [camel, snake] of Object.entries(ALIAS)) {
    if (salida[snake] === undefined && origen[camel] !== undefined) {
      salida[snake] = origen[camel];
    }
  }

  return salida;
}

/* ─────────── VALIDACIÓN ─────────── */

export const ESTADOS = ["pendiente", "en_progreso", "completada"] as const;
export const PRIORIDADES = ["baja", "media", "alta"] as const;

/*
 * El original guardaba estado y prioridad como texto libre: "urgentisima" o
 * "ALTA" entraban sin chistar. En destino son pgEnum, así que un valor fuera
 * del conjunto sería un 500 de Postgres. Se valida antes de escribir.
 */
export const estadoActividad = z.enum(
  ESTADOS,
  "Estado inválido. Usá pendiente, en_progreso o completada",
);

export const prioridadActividad = z.enum(
  PRIORIDADES,
  "Prioridad inválida. Usá baja, media o alta",
);

/*
 * El original aceptaba titulo = "" y titulo = "   " porque el chequeo de
 * no-vacío vivía solo en el navegador: cualquier cliente HTTP que no fuera la
 * SPA podía llenar la tabla de tareas sin nombre. Acá el título es obligatorio
 * de verdad.
 */
export const tituloActividad = z
  .string()
  .trim()
  .min(1, "El título es obligatorio")
  .max(200, "No puede tener más de 200 caracteres");

const descripcionTexto = z
  .string()
  .max(2000, "No puede tener más de 2000 caracteres");

/** "" y "   " se guardan como null: el original dejaba la columna mezclada. */
function limpiar(valor: string | null | undefined): string | null {
  const texto = (valor ?? "").trim();
  return texto === "" ? null : texto;
}

/** Descripción del alta: puede faltar, venir null o venir "". Todo ⇒ null. */
export const descripcionOpcional = descripcionTexto
  .nullish()
  .transform(limpiar);

/**
 * Descripción de la edición: distingue "no vino" (no se toca) de null/"" (se
 * borra). Ver la nota sobre la semántica del PUT en [id]/route.ts.
 */
export const descripcionEditable = descripcionTexto
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : limpiar(v)));

/*
 * Los ids son uuid, no enteros. Sin esta validación un id mal formado llega
 * crudo a Postgres y vuelve como 500 en vez de 422.
 *
 * El toLowerCase() no es decorativo: Postgres devuelve los uuid en minúscula y
 * cualquier comparación en memoria contra el id de la URL fallaría.
 */
export const idActividad = z
  .string()
  .trim()
  .toLowerCase()
  .uuid("Identificador de actividad inválido");

const idUsuario = z
  .string()
  .trim()
  .toLowerCase()
  .uuid("Identificador de usuario inválido");

/** Asignado del alta: puede faltar, venir null o venir "". Todo ⇒ null. */
export const asignadoOpcional = z
  .union([idUsuario, z.literal("")])
  .nullish()
  .transform((v) => (v ? v : null));

/** Asignado de la edición: ausente no toca nada, null/"" desasigna. */
export const asignadoEditable = z
  .union([idUsuario, z.literal("")])
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? v : null));

/** Texto crudo de la fecha de vencimiento; el parseo necesita la zona horaria. */
export const vencimientoCrudo = z
  .string()
  .max(40, "Fecha de vencimiento inválida");

/* ─────────── FECHA DE VENCIMIENTO ─────────── */

const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const SIN_ZONA =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?$/;

/*
 * Lo mismo que SIN_ZONA pero terminado en Z o en un offset explícito: ahí sí
 * el texto ya es un instante absoluto y la zona del hotel no interviene.
 *
 * El ancla no es cosmética. Sin ella, el `new Date(texto)` del final acepta
 * TODO lo que V8 sepa parsear, con dos consecuencias silenciosas:
 *   - "05/09/2026" — el formato DD/MM/YYYY que este mismo repo acepta en
 *     fechaLocalAInstante() — se lee al estilo estadounidense y se guarda como
 *     9 de MAYO. El original devolvía 400 y nunca guardaba nada.
 *   - una cadena sin zona ("2026-9-5", "Sep 5, 2026 09:30") la interpreta en la
 *     hora del SERVIDOR (UTC en Vercel), no en la del hotel: el mismo body
 *     guarda instantes distintos en dev y en producción, y con -03:00 vuelve
 *     serializado como el día ANTERIOR.
 */
const CON_ZONA =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

const MENSAJE_FECHA =
  "Formato de fecha de vencimiento inválido. Usá AAAA-MM-DD o " +
  "AAAA-MM-DD HH:MM";

/**
 * Interpreta la fecha de vencimiento que escribió el usuario.
 *
 * CORRECCIÓN DEL BUG MÁS VISIBLE DEL DOMINIO: el original solo aceptaba
 * "AAAA-MM-DD HH:MM" (con espacio) y "AAAA-MM-DD", mientras el formulario usa
 * <input type="datetime-local">, cuyo value es "AAAA-MM-DDTHH:MM" con T
 * literal. Resultado: TODA alta o edición con vencimiento cargada desde la
 * pantalla devolvía 400. Acá se acepta la T, los segundos opcionales y también
 * un instante absoluto con Z u offset.
 *
 * La zona sale del hotel, no de un -03:00 fijo: "el 5 a las 09:00" quiere decir
 * las 09:00 EN SU HOTEL. El original hacía .replace(tzinfo=ARGENTINA_TZ), que
 * es la misma idea pero con el país escrito en el código.
 */
export function parsearVencimiento(texto: string, zonaHoraria: string): Date {
  const limpio = texto.trim();

  const soloFecha = SOLO_FECHA.exec(limpio);
  const sinZona = soloFecha ? null : SIN_ZONA.exec(limpio);
  const m = soloFecha ?? sinZona;

  if (m) {
    const año = Number(m[1]);
    const mes = Number(m[2]);
    const dia = Number(m[3]);
    const hora = sinZona ? Number(m[4]) : 0;
    const minuto = sinZona ? Number(m[5]) : 0;
    const segundo = sinZona && m[6] ? Number(m[6]) : 0;

    if (hora > 23 || minuto > 59 || segundo > 59) {
      throw new ErrorApi(MENSAJE_FECHA, 400);
    }

    const instante = instanteLocal(
      zonaHoraria,
      año,
      mes,
      dia,
      hora,
      minuto,
      segundo,
    );

    // instanteLocal desborda en silencio: "2026-02-31" devolvería el 3 de
    // marzo. El strptime del original lo rechazaba y acá también.
    const p = partesEn(instante, zonaHoraria);
    if (p.año !== año || p.mes !== mes || p.dia !== dia) {
      throw new ErrorApi(MENSAJE_FECHA, 400);
    }

    return instante;
  }

  // Con Z u offset explícito ya es un instante absoluto y se toma tal cual.
  // Cualquier otra cosa es 400, igual que en el original: es preferible que el
  // usuario vea el error a guardarle una fecha que no escribió.
  if (!CON_ZONA.test(limpio)) throw new ErrorApi(MENSAJE_FECHA, 400);

  // El espacio se acepta arriba por comodidad, pero Date() solo garantiza el
  // formato ISO con T.
  const conZona = new Date(limpio.replace(" ", "T"));
  if (Number.isNaN(conZona.getTime())) throw new ErrorApi(MENSAJE_FECHA, 400);
  return conZona;
}

/**
 * Resuelve el valor a escribir en fechaVencimiento a partir de lo que vino.
 *
 * undefined ⇒ no tocar. null o "" ⇒ limpiar la fecha (el "" era el sentinel de
 * borrado del PUT original, se mantiene). Cualquier otra cosa se parsea.
 */
export function resolverVencimiento(
  valor: string | null | undefined,
  zonaHoraria: string,
): Date | null | undefined {
  if (valor === undefined) return undefined;
  if (valor === null || valor.trim() === "") return null;
  return parsearVencimiento(valor, zonaHoraria);
}

/* ─────────── USUARIO ASIGNADO ─────────── */

/**
 * Corta si el usuario asignado no existe o no es de este hotel.
 *
 * El original no validaba nada y en destino asignadoA es FK real, así que un
 * uuid inventado sería un 23503 traducido a un 409 confuso.
 *
 * OJO: `usuarios` NO está bajo RLS (ver drizzle/siempre/aislamiento.sql), así que el AND
 * por hotelId es obligatorio y explícito. Sin él se le podría asignar una tarea
 * a un usuario de OTRO hotel mandando su uuid — cross-tenant por la ventana.
 */
export async function exigirUsuarioDelHotel(
  tx: TenantDb,
  hotelId: string,
  usuarioId: string,
): Promise<void> {
  const [usuario] = await tx
    .select({ id: usuarios.id })
    .from(usuarios)
    .where(and(eq(usuarios.id, usuarioId), eq(usuarios.hotelId, hotelId)))
    .limit(1);

  if (!usuario) throw new ErrorApi("El usuario asignado no existe", 404);
}

/* ─────────── SALIDA ─────────── */

/**
 * Instante ⇒ "AAAA-MM-DDTHH:mm:ss" en la zona del hotel, sin offset.
 *
 * Es EXACTAMENTE el formato que veía el frontend: la columna del original era
 * TIMESTAMP WITHOUT TIME ZONE con hora argentina adentro, así que FastAPI la
 * serializaba sin offset y el navegador la leía como hora local. Devolver el
 * toISOString() en UTC parece más prolijo pero le corre el día a cualquier
 * pantalla que haga fecha.split("T")[0].
 */
function fechaLocalISO(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");
  return `${p.año}-${dd(p.mes)}-${dd(p.dia)}T${dd(p.hora)}:${dd(p.minuto)}:${dd(p.segundo)}`;
}

/**
 * Los 9 campos que espera el frontend, con esos nombres y en ese orden.
 *
 * `hotelId` no sale nunca: el cliente ya sabe en qué hotel está y repetirlo en
 * cada fila solo invita a que alguien lo mande de vuelta en un body.
 */
export function serializarActividad(
  a: Actividad,
  zonaHoraria: string,
): Record<string, unknown> {
  return {
    id: a.id,
    titulo: a.titulo,
    descripcion: a.descripcion,
    estado: a.estado,
    prioridad: a.prioridad,
    fecha_creacion: fechaLocalISO(a.fechaCreacion, zonaHoraria),
    fecha_vencimiento: a.fechaVencimiento
      ? fechaLocalISO(a.fechaVencimiento, zonaHoraria)
      : null,
    creado_por: a.creadoPor,
    asignado_a: a.asignadoA,
  };
}

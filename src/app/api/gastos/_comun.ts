import { and, desc, eq, gte, lt } from "drizzle-orm";
import { z } from "zod";
import type { TenantDb } from "@/db";
import { gastos, habitaciones, type Gasto } from "@/db/schema";
import { rutaProtegida, ErrorApi } from "@/lib/api";
import { formatearYMD, partesEn, rangoDelDia } from "@/lib/fechas";
import { configHotel } from "@/lib/hotel";

/*
 * Piezas compartidas del dominio gastos.
 *
 * Next excluye del ruteo cualquier archivo o carpeta que empiece con "_", así
 * que esto no publica ningún endpoint.
 *
 * Acá vive lo que el original repetía copiado palabra por palabra entre POST y
 * PUT (hotel.py:1462-1468 y 1558-1564) y la serialización de los 5 campos que
 * el frontend espera, idéntica en los cuatro endpoints que devuelven gastos.
 *
 * CONTRATO DE NOMBRES: RegistrarGasto.jsx es el mismo que hablaba con la API
 * vieja y no se toca, así que la entrada y la salida siguen en snake_case
 * (habitacion_id). No es descuido, es el contrato real. Misma decisión que en
 * el dominio pedidos.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lee el body JSON. Un body vacío o roto hace que req.json() tire SyntaxError,
 * que manejarError() no reconoce y termina en un 500 "Error interno" más un
 * console.error por request. FastAPI contestaba 422, así que se traduce acá.
 */
export async function leerBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ErrorApi("Body JSON inválido", 422);
  }
}

/* ─────────── ENTRADA ─────────── */

/*
 * Monto: número o cadena numérica, porque pydantic coercionaba "1500" a float y
 * algún cliente puede seguir mandando el valor del <input> como texto.
 *
 * NO se traduce la coma decimal a punto: "1,500" es 1500 para un inglés y 1,5
 * para nosotros, y adivinar mal el separador guarda un gasto con tres órdenes
 * de magnitud de diferencia sin que nadie se entere. El original tampoco lo
 * aceptaba (float("1,5") explota), así que una coma sigue siendo 422.
 *
 * NaN e Infinity mueren acá (bug corregido): el original comparaba `monto <= 0`
 * y NaN <= 0 es False, así que un monto "NaN" se persistía y envenenaba todas
 * las sumas de /resumen-dia y del dashboard para siempre.
 */
const montoEntrada = z
  .union([z.number(), z.string().trim().min(1)], "El monto es obligatorio")
  .transform((v) => (typeof v === "number" ? v : Number(v)))
  .refine((n) => Number.isFinite(n), "Monto inválido");

const descripcionEntrada = z
  .string("La descripción del gasto es obligatoria")
  .max(500, "La descripción no puede tener más de 500 caracteres");

/*
 * `habitacion_id` de entrada. OJO: no es necesariamente un uuid.
 *
 * El formulario viejo tiene un input libre rotulado "Habitación" donde el
 * recepcionista tipea el NÚMERO de habitación (RegistrarGasto.jsx:194-201), que
 * en la base vieja coincidía con el id de fila. Acá el id es un uuid, así que se
 * aceptan las dos formas —número o uuid— y se resuelven al uuid real en
 * resolverHabitacion(). null, "" y 0 significan "gasto general".
 */
const habitacionEntrada = z.union([z.number(), z.string()]);

export const GastoEntrada = z.object({
  descripcion: descripcionEntrada,
  monto: montoEntrada,
  habitacion_id: habitacionEntrada.nullish(),
});

/*
 * El PUT del original es reemplazo total y `habitacion_id` tenía default None:
 * un cliente que mandaba solo {descripcion, monto} DESIMPUTABA el gasto de su
 * habitación sin avisar. Se conserva la semántica de reemplazo total, pero el
 * campo pasa a ser obligatorio-y-nullable: omitirlo es 422 en vez de un borrado
 * silencioso. El frontend actual siempre manda los tres campos, así que no lo
 * afecta. Mismo criterio que `patenteExplicita` en el dominio clientes.
 */
export const GastoEdicion = z.object({
  descripcion: descripcionEntrada,
  monto: montoEntrada,
  habitacion_id: z.union(
    [z.number(), z.string(), z.null()],
    "Mandá habitacion_id con el número de habitación, o null si el gasto es general",
  ),
});

/**
 * Los ids son uuid. Donde FastAPI devolvía 422 por un gasto_id no entero, acá
 * el 422 sale de este schema — y sobre todo el valor no llega a Postgres, que
 * respondería con un error de sintaxis de uuid convertido en 500.
 */
export const idDeGasto = z
  .string()
  .trim()
  .toLowerCase()
  .uuid("Identificador de gasto inválido");

/* ─────────── VALIDACIONES DE NEGOCIO ─────────── */

/*
 * Los dos textos de abajo son parte del contrato: el frontend los muestra tal
 * cual al usuario (RegistrarGasto.jsx:120). No se tocan ni se "mejoran".
 *
 * Van como ErrorApi y no como refine de Zod para conservar el 400 del original:
 * un campo ausente o de tipo raro sigue siendo 422 (lo corta Zod), pero una
 * descripción en blanco o un monto en cero son 400 con este mensaje exacto.
 */

/** Devuelve la descripción ya trimmeada, que es la que se guarda. */
export function exigirDescripcion(valor: string): string {
  const limpia = valor.trim();
  if (!limpia) {
    throw new ErrorApi("La descripción del gasto es obligatoria", 400);
  }
  return limpia;
}

export function exigirMonto(valor: number): number {
  if (valor <= 0) throw new ErrorApi("El monto debe ser mayor a 0", 400);
  return valor;
}

/**
 * Traduce lo que vino en `habitacion_id` al uuid real de `habitaciones`.
 *
 * Dos cambios obligados respecto del original:
 *   - Ahora hay FK real. Un id inexistente ya no se guarda: sin este chequeo
 *     Postgres tiraría una violación de FK que sale como 409 genérico.
 *   - El original tenía dos parseos que se tragaban "abc", los negativos y los
 *     decimales (3.9 se guardaba como habitación 3) y los convertían a null EN
 *     SILENCIO: un typo dejaba el gasto como general y nadie se enteraba. Acá
 *     eso corta con un error visible.
 *
 * La consulta sale del `tx` del tenant, así que RLS ya la acota a este hotel:
 * no se puede imputar un gasto a la habitación de otro hotel.
 */
export async function resolverHabitacion(
  tx: TenantDb,
  valor: number | string | null | undefined,
): Promise<{ id: string; numero: number } | null> {
  if (valor === null || valor === undefined) return null;

  // "" y 0 son "gasto general": es lo que manda el formulario cuando el campo
  // queda vacío, y lo que el validator del original normalizaba a None.
  const texto = typeof valor === "number" ? String(valor) : valor.trim();
  if (texto === "" || Number(texto) === 0) return null;

  if (UUID_RE.test(texto)) {
    const [habitacion] = await tx
      .select({ id: habitaciones.id, numero: habitaciones.numero })
      .from(habitaciones)
      .where(eq(habitaciones.id, texto))
      .limit(1);

    if (!habitacion) throw new ErrorApi("No existe esa habitación", 400);
    return habitacion;
  }

  const numero = Number(texto);
  if (!Number.isInteger(numero) || numero < 0) {
    throw new ErrorApi(`Habitación inválida: "${texto}"`, 422);
  }

  const [habitacion] = await tx
    .select({ id: habitaciones.id, numero: habitaciones.numero })
    .from(habitaciones)
    .where(eq(habitaciones.numero, numero))
    .limit(1);

  if (!habitacion) {
    throw new ErrorApi(`No existe la habitación número ${numero}`, 400);
  }
  return habitacion;
}

/* ─────────── FECHAS ─────────── */

const FORMATO_FECHA = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

/**
 * Normaliza "YYYY-M-D" a "YYYY-MM-DD", o devuelve null si no es una fecha.
 *
 * El strptime del original aceptaba "2026-9-3" sin ceros a la izquierda y
 * parsearYMD() no, así que se rellenan acá: un cliente que venía mandando la
 * fecha sin padding tiene que seguir funcionando igual.
 */
function normalizarFecha(texto: string): string | null {
  const m = FORMATO_FECHA.exec(texto.trim());
  if (!m) return null;

  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;

  return `${m[1]}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Query param de fecha calendaria, ya normalizado a YYYY-MM-DD. */
export const fechaYMD = z
  .string()
  .refine((v) => normalizarFecha(v) !== null, "Formato de fecha inválido")
  .transform((v) => normalizarFecha(v) ?? v);

/**
 * Rango [desde, hasta) de un día calendario en la zona horaria DEL HOTEL, no en
 * el -03:00 fijo que el original tenía hardcodeado.
 *
 * Valida además que el día exista: instanteLocal() desborda en silencio, así que
 * "2026-02-31" devolvería los gastos del 3 de marzo con cara de respuesta
 * correcta. El strptime del original sí rechazaba esa fecha. Mismo guard que
 * /pedidos-dia y /reservas/dia.
 */
export function rangoDelDiaExacto(
  zonaHoraria: string,
  fecha: string,
): { desde: Date; hasta: Date } {
  const rango = rangoDelDia(zonaHoraria, fecha);
  if (formatearYMD(rango.desde, zonaHoraria) !== fecha) {
    throw new ErrorApi("Formato de fecha inválido", 400);
  }
  return rango;
}

/**
 * Instante ⇒ "YYYY-MM-DDTHH:mm:ss" en la zona horaria del hotel, sin offset.
 *
 * Es el formato que ya devuelven reservas, clientes y actividades, y el que veía
 * el frontend: la columna del original era TIMESTAMP WITHOUT TIME ZONE con hora
 * argentina adentro. Devolver toISOString() en UTC le corre el día a cualquier
 * pantalla que haga fecha.split("T")[0].
 *
 * NO se porta normalizar_fecha_argentina(): era la fuente del bug de las -3 h
 * (asumía UTC sobre una columna que ya tenía hora de pared local y restaba el
 * offset de más), por el que un gasto de las 01:00 se mostraba a las 22:00 del
 * día anterior. Acá la columna es timestamptz y guarda el instante real.
 */
function fechaLocalISO(instante: Date, zonaHoraria: string): string {
  const p = partesEn(instante, zonaHoraria);
  const dd = (n: number) => String(n).padStart(2, "0");
  return `${p.año}-${dd(p.mes)}-${dd(p.dia)}T${dd(p.hora)}:${dd(p.minuto)}:${dd(p.segundo)}`;
}

/* ─────────── SALIDA ─────────── */

export type FilaGasto = { g: Gasto; habitacionNumero: number | null };

/**
 * Los 5 campos exactos que devuelven los cuatro endpoints que sirven gastos.
 *
 * `habitacion_id` viaja como NÚMERO de habitación, no como uuid. Suena a error
 * y es deliberado: es lo que el frontend imprime ("Habitación {habitacion_id}",
 * RegistrarGasto.jsx:372) y lo que reenvía al editar. De paso arregla el bug de
 * origen — antes imprimía el id de fila creyendo que era el número, así que en
 * cuanto id != numero el dato mostrado era falso. Misma convención que pedidos.
 */
export function serializarGasto(fila: FilaGasto, zonaHoraria: string) {
  const { g } = fila;
  return {
    id: g.id,
    habitacion_id: fila.habitacionNumero,
    descripcion: g.descripcion,
    monto: g.monto,
    fecha: fechaLocalISO(g.fecha, zonaHoraria),
  };
}

/**
 * Base de los dos listados (GET /gastos y GET /gastos/dia).
 *
 * El leftJoin es lo que permite devolver el número de habitación sin hacer un
 * SELECT por fila. No lleva WHERE de hotel: lo pone RLS (ver la plantilla en
 * src/app/api/habitaciones/route.ts).
 */
export function consultaListado(tx: TenantDb) {
  return tx
    .select({ g: gastos, habitacionNumero: habitaciones.numero })
    .from(gastos)
    .leftJoin(habitaciones, eq(habitaciones.id, gastos.habitacionId));
}

/* ─────────── GASTOS DE UN DÍA ─────────── */

/*
 * El handler vive acá y no en dia/route.ts porque lo publican dos rutas: la
 * nueva /gastos/dia y el alias /gastos-dia, que es la URL que el frontend viejo
 * tiene escrita a mano (RegistrarGasto.jsx:55). Ver src/app/api/gastos-dia.
 *
 * Es el endpoint caliente del dominio: la pantalla lo llama al montar y después
 * de cada alta, edición y baja.
 */
export const gastosDelDia = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);
  const crudo = url.searchParams.get("fecha");

  // El original exigía el query param con Query(...) —422 si falta— y recién
  // después validaba el formato con strptime —400—. Se conservan los dos
  // códigos y el texto exacto, que el frontend muestra.
  if (crudo === null) throw new ErrorApi("Falta el parámetro fecha", 422);

  const fecha = normalizarFecha(crudo);
  if (!fecha) throw new ErrorApi("Formato de fecha inválido", 400);

  const hotel = await configHotel(tx, sesion.hotelId);
  // Rango semiabierto [dia, dia+1), igual que el original: el límite superior es
  // exclusivo, así que un gasto de la medianoche no se cuenta dos veces.
  const { desde, hasta } = rangoDelDiaExacto(hotel.zonaHoraria, fecha);

  const filas = await consultaListado(tx)
    .where(and(gte(gastos.fecha, desde), lt(gastos.fecha, hasta)))
    // El original no tenía ORDER BY, así que el orden dependía del orden físico
    // de las filas y cambiaba solo con cada edición. Se fija uno determinista.
    .orderBy(desc(gastos.fecha), desc(gastos.id));

  // Array pelado, sin envolver ni paginar: el frontend hace el total y el
  // promedio del día con un reduce sobre esta lista.
  return filas.map((f) => serializarGasto(f, hotel.zonaHoraria));
});

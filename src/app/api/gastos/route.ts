import { and, desc, gte, lt, type SQL } from "drizzle-orm";
import { z } from "zod";
import { gastos } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  GastoEntrada,
  consultaListado,
  exigirDescripcion,
  exigirMonto,
  fechaYMD,
  leerBody,
  rangoDelDiaExacto,
  resolverHabitacion,
  serializarGasto,
} from "./_comun";

/*
 * POST /gastos — registra un gasto operativo, general o imputado a una
 * habitación.
 *
 * Sin rol de dueño, igual que el original: el que carga el gasto es el mismo
 * que atiende el mostrador. Tampoco toca ninguna otra tabla — el gasto aparece
 * después sumado en los reportes del día y del mes, nada más.
 */
export const POST = rutaProtegida(async ({ req, sesion, tx }) => {
  const datos = GastoEntrada.parse(await leerBody(req));

  // El orden importa: el original validaba descripción y monto antes de nada,
  // así que un gasto con descripción vacía Y habitación inexistente contesta
  // por la descripción.
  const descripcion = exigirDescripcion(datos.descripcion);
  const monto = exigirMonto(datos.monto);
  const habitacion = await resolverHabitacion(tx, datos.habitacion_id);

  const hotel = await configHotel(tx, sesion.hotelId);

  const [creado] = await tx
    .insert(gastos)
    .values({
      hotelId: sesion.hotelId,
      habitacionId: habitacion?.id ?? null,
      descripcion,
      monto,
      // `fecha` la pone el servidor (default now() de la columna). El cliente
      // no la manda y no la puede mandar: el schema descarta las claves que no
      // declara, así que un `fecha` en el body se ignora.
    })
    .returning();

  return {
    mensaje: "Gasto registrado correctamente",
    gasto: serializarGasto(
      { g: creado, habitacionNumero: habitacion?.numero ?? null },
      hotel.zonaHoraria,
    ),
  };
});

/*
 * GET /gastos — histórico de gastos del hotel.
 *
 * Sin parámetros devuelve todo, como el original (ningún frontend lo consume:
 * la pantalla usa /gastos-dia y los paneles usan los reportes). Lo que se
 * agrega es opcional y no rompe a nadie: rango de fechas y paginado, para que
 * un hotel con años de operación no tenga que bajarse la tabla entera en cada
 * request serverless.
 */
const FiltroListado = z.object({
  desde: fechaYMD.optional(),
  hasta: fechaYMD.optional(),
  limite: z.coerce.number().int().positive().max(500).optional(),
  desplazamiento: z.coerce.number().int().nonnegative().optional(),
});

// Tope duro cuando no se pide `limite`. No es paginado: es la red que evita que
// una tabla que creció sin control se lleve puesta la función serverless.
const TOPE_SIN_LIMITE = 100_000;

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);

  const filtros = FiltroListado.parse({
    desde: url.searchParams.get("desde") ?? undefined,
    hasta: url.searchParams.get("hasta") ?? undefined,
    limite: url.searchParams.get("limite") ?? undefined,
    desplazamiento: url.searchParams.get("desplazamiento") ?? undefined,
  });

  const hotel = await configHotel(tx, sesion.hotelId);

  // Los dos extremos se interpretan como días calendario del hotel y son
  // INCLUSIVOS: ?desde=2026-09-01&hasta=2026-09-30 trae septiembre entero.
  const condiciones: SQL[] = [];
  if (filtros.desde) {
    condiciones.push(
      gte(
        gastos.fecha,
        rangoDelDiaExacto(hotel.zonaHoraria, filtros.desde).desde,
      ),
    );
  }
  if (filtros.hasta) {
    condiciones.push(
      lt(gastos.fecha, rangoDelDiaExacto(hotel.zonaHoraria, filtros.hasta).hasta),
    );
  }

  const filas = await consultaListado(tx)
    .where(condiciones.length > 0 ? and(...condiciones) : undefined)
    // El original no tenía ORDER BY: el orden salía del orden físico de las
    // filas y se desordenaba solo, porque un UPDATE mueve la fila al final.
    .orderBy(desc(gastos.fecha), desc(gastos.id))
    .limit(filtros.limite ?? TOPE_SIN_LIMITE)
    .offset(filtros.desplazamiento ?? 0);

  // Array pelado, sin envolver: es el contrato del original.
  return filas.map((f) => serializarGasto(f, hotel.zonaHoraria));
});

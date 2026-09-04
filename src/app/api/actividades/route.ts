import { and, desc, eq, type SQL } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { actividades } from "@/db/schema";
import { rutaProtegida } from "@/lib/api";
import { configHotel } from "@/lib/hotel";
import {
  asignadoOpcional,
  descripcionOpcional,
  estadoActividad,
  exigirUsuarioDelHotel,
  leerBody,
  prioridadActividad,
  resolverVencimiento,
  serializarActividad,
  tituloActividad,
  vencimientoCrudo,
} from "./_comun";

/*
 * Alta y listado de tareas internas (pantalla "Gestionar Actividades").
 *
 * Como en la plantilla de habitaciones, acá no hay ningún
 * where(eq(actividades.hotelId, …)): `tx` sale de withTenant() y RLS filtra
 * solo. El hotelId aparece solo en el INSERT, que es donde hay que ponerlo.
 *
 * Los dos endpoints quedan abiertos a empleados, igual que el original: la
 * tarea es de la casa, no del que la cargó. Ver la nota sobre autorización en
 * [id]/route.ts.
 */

const NuevaActividad = z.object({
  titulo: tituloActividad,
  descripcion: descripcionOpcional,
  // Sin default explícito la columna ya pone "media"; el default acá es para
  // que un body sin prioridad no dependa de la base.
  prioridad: prioridadActividad.default("media"),
  fecha_vencimiento: vencimientoCrudo.nullish(),
  asignado_a: asignadoOpcional,
});

/*
 * Todo opcional: sin query params el endpoint devuelve exactamente lo que
 * devolvía antes. La búsqueda por texto del panel viejo es 100% en memoria y
 * sigue funcionando igual.
 *
 * A diferencia del original, un estado o una prioridad fuera del conjunto
 * válido son 422 y no una lista vacía: "no hay tareas" y "escribiste mal el
 * filtro" son cosas distintas y se leían igual.
 */
const Consulta = z.object({
  estado: estadoActividad.nullish(),
  prioridad: prioridadActividad.nullish(),
  limite: z.coerce.number().int().positive().max(1000).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});

export const GET = rutaProtegida(async ({ req, sesion, tx }) => {
  const url = new URL(req.url);

  // `|| null` y no `?? null`: ?estado= (vacío) no filtra, igual que el
  // original, donde el `if estado:` de Python trataba "" como ausente.
  const texto = (clave: string) => url.searchParams.get(clave) || null;

  const datos = Consulta.parse({
    estado: texto("estado"),
    prioridad: texto("prioridad"),
    // searchParams.get devuelve null cuando falta y z.coerce.number() lo
    // convertiría en 0; con undefined el campo queda realmente ausente.
    limite: texto("limite") ?? undefined,
    offset: texto("offset") ?? undefined,
  });

  const filtros: (SQL | undefined)[] = [];
  if (datos.estado) filtros.push(eq(actividades.estado, datos.estado));
  if (datos.prioridad) {
    filtros.push(eq(actividades.prioridad, datos.prioridad));
  }

  let consulta = tx
    .select()
    .from(actividades)
    .where(and(...filtros))
    // El id como segundo criterio no es adorno: fechaCreacion es defaultNow()
    // y dos tareas creadas en el mismo instante alternaban de posición entre
    // requests, así que la lista "saltaba" en la pantalla.
    .orderBy(desc(actividades.fechaCreacion), desc(actividades.id))
    .$dynamic();

  // El original hacía SELECT sin LIMIT sobre la tabla entera. Se agregan
  // limite/offset opcionales: sin ellos el comportamiento es idéntico, con
  // ellos un hotel con años de tareas deja de arrastrar todo en cada request.
  if (datos.limite !== undefined) consulta = consulta.limit(datos.limite);
  if (datos.offset !== undefined) consulta = consulta.offset(datos.offset);

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
  const filas = await consulta;

  // Array pelado, sin envoltorio ni { total }: el frontend hace
  // setActividades(res.data) directo sobre la respuesta.
  return filas.map((a) => serializarActividad(a, zonaHoraria));
});

export const POST = rutaProtegida(async ({ req, sesion, tx }) => {
  const datos = NuevaActividad.parse(await leerBody(req));

  const { zonaHoraria } = await configHotel(tx, sesion.hotelId);
  const fechaVencimiento =
    resolverVencimiento(datos.fecha_vencimiento, zonaHoraria) ?? null;

  if (datos.asignado_a) {
    await exigirUsuarioDelHotel(tx, sesion.hotelId, datos.asignado_a);
  }

  const [creada] = await tx
    .insert(actividades)
    .values({
      // Ni el id ni el hotel ni el autor salen del body: el original resolvía
      // el autor buscando el usuario por el email del token (y con .first(),
      // que con emails repetidos atribuía mal la tarea). Acá el uuid ya viene
      // firmado adentro de la sesión, así que esa consulta extra —y su 404
      // "Usuario no encontrado"— desaparecen.
      hotelId: sesion.hotelId,
      creadoPor: sesion.usuarioId,
      titulo: datos.titulo,
      descripcion: datos.descripcion,
      prioridad: datos.prioridad,
      fechaVencimiento,
      asignadoA: datos.asignado_a,
      // `estado` no se acepta del body y no se pasa: arranca en "pendiente"
      // por default de la columna, igual que el original.
    })
    .returning();

  // 201 y no el 200 del original: es un alta y devuelve el recurso creado.
  return NextResponse.json(
    {
      mensaje: "Actividad creada correctamente",
      actividad: serializarActividad(creada, zonaHoraria),
    },
    { status: 201 },
  );
});
